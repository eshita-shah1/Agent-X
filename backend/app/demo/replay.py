"""The replay: a controllable clock, and a worker that releases candles and runs the agent as that clock advances.

Every five simulated minutes, two minutes after a bar ends (the cadence of the real ingestion and agent tasks), one
tick releases the finished bar of every share and runs `app.agent.cycle.run_all`, unchanged. The clock cannot pass a
tick until its work is done, so results do not depend on the speed or on how fast the machine is.

    READY --start--> RUNNING --pause--> PAUSED --resume--> RUNNING --(15:32)--> FINISHED
    RUNNING | PAUSED --stop--> STOPPED          any --reset--> READY (a fresh copy of the prepared database)

Pausing freezes market time, so prices do not go stale meanwhile. Stopping also stops the agent; like the application's
own stop, it sells nothing.
"""

from __future__ import annotations

import logging
import threading
import time
from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text

from app.agent import lifecycle
from app.agent.cycle import run_all
from app.core.config import Settings
from app.db.enums import AgentStatus
from app.db.models import AgentInstance
from app.db.session import make_engine, make_sessionmaker
from app.demo import LABEL, SESSION
from app.demo.cluster import RUN_DB, TEMPLATE_DB, assert_isolated, recreate
from app.demo.prepare import BARS_PER_SHARE, at
from app.marketdata.providers.registry import ProviderRegistry
from app.marketdata.service import MarketDataService
from app.orders.service import TradingContext

log = logging.getLogger("agentx.demo")

SPEEDS = (10, 30, 60, 120)  # simulated seconds per real second
DEFAULT_SPEED = 30
OPENING = at(9, 15).astimezone(UTC)
TICKS = [OPENING + timedelta(minutes=5 * i + 2) for i in range(1, BARS_PER_SHARE + 1)]  # 09:22 ... 15:32


class ReplayRefused(Exception):
    pass


class ReplayClock:
    """Simulated time: frozen, or advancing at `speed`, and never beyond `limit`."""

    def __init__(self, start: datetime, limit: datetime, speed: int = DEFAULT_SPEED, monotonic=time.monotonic):
        self._lock, self._monotonic = threading.Lock(), monotonic
        self._base, self._anchor, self._running = start, monotonic(), False
        self._limit, self._speed = limit, speed

    def _now(self) -> datetime:
        elapsed = (self._monotonic() - self._anchor) * self._speed if self._running else 0
        return min(self._base + timedelta(seconds=elapsed), self._limit)

    def _rebase(self) -> None:
        self._base, self._anchor = self._now(), self._monotonic()

    def __call__(self) -> datetime:
        with self._lock:
            return self._now()

    def set_running(self, running: bool) -> None:
        with self._lock:
            self._rebase()
            self._running = running

    def set_speed(self, speed: int) -> None:
        with self._lock:
            self._rebase()
            self._speed = speed

    def set_limit(self, limit: datetime) -> None:
        """Time held back at the old limit is not made up afterwards."""
        with self._lock:
            self._rebase()
            self._limit = limit

    def seconds_to_limit(self) -> float:
        with self._lock:
            return (self._limit - self._now()).total_seconds() / self._speed

    @property
    def speed(self) -> int:
        return self._speed


class Replay:
    def __init__(self, settings: Settings):
        assert_isolated(settings)
        self.settings = settings
        self.engine = make_engine(settings.database_url, settings.db_connect_timeout_seconds)
        self.factory = make_sessionmaker(self.engine)
        self.clock = ReplayClock(OPENING, TICKS[0])
        self.status, self.ticks, self.error = "READY", 0, None
        self._work = threading.RLock()  # held while a tick or a control action changes the database
        self._wake = threading.Event()
        self._closing = False
        self._thread = threading.Thread(target=self._loop, name="replay", daemon=True)

    # ---- worker -------------------------------------------------------------------------------------------------

    def launch(self) -> None:
        self._thread.start()

    def close(self) -> None:
        self._closing = True
        self._wake.set()
        self._thread.join(timeout=30)
        self.engine.dispose()

    def _loop(self) -> None:
        while not self._closing:
            self._wake.clear()
            if self.status != "RUNNING":
                self._wake.wait()
                continue
            if (delay := self.clock.seconds_to_limit()) > 0:
                self._wake.wait(delay)
                continue
            with self._work:
                if self.status == "RUNNING" and self.clock.seconds_to_limit() <= 0:
                    self._tick()

    def _tick(self) -> None:
        now = TICKS[self.ticks]
        try:
            self._release(now)
            failed = [r for r in run_all(self.engine, self.factory, self.settings, self.clock) if r["status"] != "SUCCEEDED"]
            self.error = f"An agent cycle did not complete: {failed[0].get('error', failed[0]['status'])}" if failed else None
        except Exception as exc:  # shown to the presenter; the candles stay pending and the tick is retried on resume
            log.exception("replay tick failed")
            self.error, self.status = f"The replay paused: {type(exc).__name__}", "PAUSED"
            self.clock.set_running(False)
            return
        self.ticks += 1
        if self.ticks == len(TICKS):
            self.status = "FINISHED"
            self.clock.set_running(False)
        else:
            self.clock.set_limit(TICKS[self.ticks])

    def _release(self, now: datetime) -> None:
        """Move the candles received by `now` into the archive, exactly as prepared."""
        with self.engine.begin() as c:
            c.execute(text("INSERT INTO public.candles SELECT * FROM replay.pending WHERE observed_at <= :now"), {"now": now})
            c.execute(text("DELETE FROM replay.pending WHERE observed_at <= :now"), {"now": now})

    # ---- controls -----------------------------------------------------------------------------------------------

    def _require(self, *allowed: str) -> None:
        if self.status not in allowed:
            raise ReplayRefused(f"not possible while the replay is {self.status.lower()}")

    def _go(self) -> None:
        self.status = "RUNNING"
        self.clock.set_running(True)
        self._wake.set()

    def start(self) -> None:
        with self._work:
            self._require("READY")
            with self.factory() as s:
                agent = s.scalar(select(AgentInstance))
                if agent.status is AgentStatus.STOPPED:
                    ctx = TradingContext.build(s, self.settings, self.clock)
                    svc = MarketDataService(s, ProviderRegistry({}), self.settings, self.clock)
                    try:
                        lifecycle.start(s, self.settings, ctx, svc, agent.user_id, self.clock())
                    except lifecycle.AgentError as exc:
                        raise ReplayRefused(f"the agent cannot start: {exc}") from None
                    s.commit()
            self._go()

    def pause(self) -> None:
        with self._work:
            self._require("RUNNING")
            self.status = "PAUSED"
            self.clock.set_running(False)

    def resume(self) -> None:
        with self._work:
            self._require("PAUSED")
            self._go()

    def stop(self) -> None:
        with self._work:
            self._require("RUNNING", "PAUSED")
            self.clock.set_running(False)
            with self.factory() as s:
                agent = s.scalar(select(AgentInstance))
                if agent.status is not AgentStatus.STOPPED:
                    lifecycle.stop(s, agent.user_id, self.clock())
                    s.commit()
            self.status = "STOPPED"

    def reset(self) -> None:
        with self._work:
            speed = self.clock.speed
            self.clock.set_running(False)
            self.status = "RESETTING"
            self.engine.dispose()
            try:
                recreate(RUN_DB, template=TEMPLATE_DB)
            except Exception:
                self.status, self.error = "STOPPED", "Starting over failed; try again."
                raise
            self.clock = ReplayClock(OPENING, TICKS[0], speed)
            self.ticks, self.error, self.status = 0, None, "READY"

    def set_speed(self, speed: int) -> None:
        if speed not in SPEEDS:
            raise ReplayRefused(f"speed must be one of {', '.join(map(str, SPEEDS))}")
        self.clock.set_speed(speed)
        self._wake.set()

    def state(self) -> dict:
        return {"label": LABEL, "status": self.status, "session_date": SESSION.isoformat(), "now": self.clock().isoformat(),
                "start": OPENING.isoformat(), "end": TICKS[-1].isoformat(), "speed": self.clock.speed, "speeds": SPEEDS,
                "ticks": self.ticks, "total_ticks": len(TICKS), "error": self.error}
