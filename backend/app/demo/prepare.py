"""Build the simulation's pristine database and its labelled UI. Run once, before the presentation.

By default everything comes from the dataset bundled with the code (app/demo/dataset), so any clone builds the same
database and no other database is opened. `prepare --from-archive` (maintainers) copies from the development archive
instead, and `export` then writes the bundled dataset from the prepared database.

Copied from the archive, in one READ ONLY transaction: the market registry and every canonical candle up
to and including the replayed session. Earlier sessions go straight into `candles` (strategy warm-up); the replayed
session waits in `replay.pending`, outside the application's schema, and is released bar by bar by the replay.

Only the receipt time is simulated: each candle is recorded as received 60 s after it ended (Agent-X's finalization
margin). Without that, bars downloaded later would, correctly, be refused as not yet observed. Prices, volumes and bar
times are verified to be identical to the archive.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from datetime import datetime, time, timedelta

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, select, text

import app.db.models  # noqa: F401  (registers the tables)
from app.core.config import PROJECT_ROOT, get_settings
from app.db.base import Base
from app.db.enums import AgentStatus
from app.demo import LABEL, SESSION, dataset
from app.demo.cluster import DEMO_DIR, TEMPLATE_DB, DemoError, demo_settings, recreate, start, user_password
from app.marketdata.calendar import EXCHANGE_TZ
from app.marketdata.providers.registry import ProviderRegistry

UI_DIR = DEMO_DIR / "ui"
MANIFEST = DEMO_DIR / "manifest.json"
USER_EMAIL = "demo@example.com"
CAPITAL = "1000000"
LIMITS = {"max_risk_per_trade_pct": "1", "max_position_allocation_pct": "20", "max_portfolio_exposure_pct": "100",
          "max_daily_loss_pct": "3", "max_drawdown_pct": "10", "max_position_quantity": None, "resize_allowed": False}
RECEIPT_DELAY = timedelta(seconds=60)
BARS_PER_SHARE = 75
REGISTRY_TABLES = ("data_providers", "instruments", "instrument_provider_symbols", "provider_capabilities",
                   "provider_health_state", "data_ingestion_jobs", "data_ingestion_batches", "corporate_actions")
_FINGERPRINT = """SELECT count(*), md5(string_agg(concat_ws('|', instrument_id, timeframe, extract(epoch FROM bar_start_ts),
    extract(epoch FROM bar_end_ts), open, high, low, close, volume), ',' ORDER BY instrument_id, timeframe, bar_start_ts))
    FROM {table} WHERE is_canonical AND session_date {op} :d"""


def at(hour: int, minute: int) -> datetime:
    return datetime.combine(SESSION, time(hour, minute), EXCHANGE_TZ)


def migration_head() -> str:
    from alembic.script import ScriptDirectory

    return ScriptDirectory(str(PROJECT_ROOT / "backend" / "alembic")).get_current_head()


def _fingerprint(conn, table: str, op: str) -> tuple:
    return tuple(conn.execute(text(_FINGERPRINT.format(table=table, op=op)), {"d": SESSION}).one())


def _migrate(target) -> None:
    with target.begin() as conn:
        cfg = Config(str(PROJECT_ROOT / "backend" / "alembic.ini"))
        cfg.set_main_option("script_location", str(PROJECT_ROOT / "backend" / "alembic"))
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")


def _advance_sequences(dst) -> None:
    for (table, column) in (("data_providers", "id"), ("instruments", "id"), ("candles", "id")):
        dst.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}', '{column}'), (SELECT max(id) FROM {table}) + 100000)"))


def build_database(from_archive: bool = False) -> dict:
    target_settings = demo_settings(TEMPLATE_DB)
    if problems := target_settings.execution_config_problems(SESSION):
        raise DemoError("; ".join(problems))
    start()
    recreate(TEMPLATE_DB)
    counts = _copy_from_archive(target_settings) if from_archive else _load_bundled(target_settings)
    _create_account(target_settings, sorted(counts["candles_per_share"]))
    return {"session": SESSION.isoformat(), "migration": migration_head(), **counts}


def _load_bundled(target_settings) -> dict:
    expected = dataset.read_manifest()
    if expected["session"] != SESSION.isoformat():
        raise DemoError(f"the bundled dataset is for {expected['session']}, not {SESSION}")
    target = create_engine(target_settings.database_url)
    try:
        _migrate(target)
        with target.begin() as dst:
            for name in REGISTRY_TABLES:
                dst.execute(Base.metadata.tables[name].delete())  # rows seeded by a migration, if any
                dataset.load_table(dst, name)
            dst.execute(text("CREATE SCHEMA replay"))
            dst.execute(text("CREATE TABLE replay.pending (LIKE public.candles)"))
            dataset.load_table(dst, "candles")
            dataset.load_table(dst, "replay.pending")
            counts = _counts(dst)
            if counts != {k: expected[k] for k in counts}:
                raise DemoError("the bundled candles do not match their manifest; restore backend/app/demo/dataset from git")
            _advance_sequences(dst)
    finally:
        target.dispose()
    return counts


def _counts(conn) -> dict:
    """Sizes and fingerprints of a prepared template database, before the replay releases anything."""
    warmup, replayed = _fingerprint(conn, "candles", "<"), _fingerprint(conn, "replay.pending", "=")
    per_share = {r.symbol: r.n for r in conn.execute(text(
        "SELECT i.symbol, count(*) n FROM replay.pending c JOIN instruments i ON i.id = c.instrument_id GROUP BY 1 ORDER BY 1"))}
    return {"warmup_candles": warmup[0], "warmup_fingerprint": warmup[1], "replayed_candles": replayed[0],
            "replayed_fingerprint": replayed[1], "candles_per_share": per_share}


def export_dataset() -> dict:
    """Write the bundled dataset from the prepared template database (never from another database)."""
    start()
    engine = create_engine(demo_settings(TEMPLATE_DB).database_url)
    try:
        with engine.connect() as conn:
            conn.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            conn.execute(text("SET LOCAL TIME ZONE 'UTC'"))
            manifest = {"session": SESSION.isoformat(), **_counts(conn)}
            dataset.DATASET_DIR.mkdir(exist_ok=True)
            for name in (*REGISTRY_TABLES, "candles", "replay.pending"):
                dataset.export_table(conn, name)
    finally:
        engine.dispose()
    dataset.DATASET_MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    return manifest


def _copy_from_archive(target_settings) -> dict:
    source = create_engine(get_settings().database_url)
    target = create_engine(target_settings.database_url)
    tables = Base.metadata.tables
    candles = tables["candles"]
    try:
        _migrate(target)
        with source.connect() as src, target.begin() as dst:
            src.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
            for name in REGISTRY_TABLES:
                rows = [dict(r._mapping) for r in src.execute(select(tables[name]))]
                for r in rows:
                    if "requested_by_user_id" in r:
                        r["requested_by_user_id"] = None  # users are never copied
                dst.execute(tables[name].delete())  # rows seeded by a migration, if any
                if rows:
                    dst.execute(tables[name].insert(), rows)
            dst.execute(text("CREATE SCHEMA replay"))
            dst.execute(text("CREATE TABLE replay.pending (LIKE public.candles)"))
            pending = candles.to_metadata(type(Base.metadata)(), schema="replay", name="pending")
            for table, condition in ((candles, candles.c.session_date < SESSION), (pending, candles.c.session_date == SESSION)):
                rows = [dict(r._mapping) for r in src.execute(select(candles).where(candles.c.is_canonical, condition))]
                for r in rows:
                    r["observed_at"] = r["ingested_at"] = r["bar_end_ts"] + RECEIPT_DELAY
                    r["observation_version"] = 1
                if rows:
                    dst.execute(table.insert(), rows)
            warmup, replayed = _fingerprint(src, "candles", "<"), _fingerprint(src, "candles", "=")
            if warmup != _fingerprint(dst, "candles", "<") or replayed != _fingerprint(dst, "replay.pending", "="):
                raise DemoError("the copied candles differ from the archive")
            per_share = {r.symbol: r.n for r in src.execute(text(
                "SELECT i.symbol, count(*) n FROM candles c JOIN instruments i ON i.id = c.instrument_id WHERE c.is_canonical "
                "AND c.timeframe = '5m' AND c.session_date = :d GROUP BY 1 ORDER BY 1"), {"d": SESSION})}
            if not per_share or set(per_share.values()) != {BARS_PER_SHARE}:
                raise DemoError(f"the archive does not hold a complete {SESSION} session: {per_share}")
            _advance_sequences(dst)
            return _counts(dst)
    finally:
        source.dispose()
        target.dispose()


def _create_account(settings, symbols: list[str]) -> None:
    """The demo account, through the application's own API, at 09:10 on the replayed day: limits and agent saved, agent
    not started."""
    from fastapi.testclient import TestClient

    from app.main import create_app

    app = create_app(settings, ProviderRegistry({}), clock=lambda: at(9, 10))
    with TestClient(app) as client:
        def call(method: str, path: str, **kw):
            r = client.request(method, "/api/v1" + path, **kw)
            if r.status_code >= 400:
                raise DemoError(f"{method} {path}: {r.status_code} {r.text[:400]}")
            return r.json()

        call("POST", "/auth/register", json={"email": USER_EMAIL, "password": user_password(), "initial_capital": CAPITAL})
        token = call("POST", "/auth/login", json={"email": USER_EMAIL, "password": user_password()})["access_token"]
        client.headers["Authorization"] = f"Bearer {token}"
        call("PUT", "/risk/settings", json=LIMITS)
        strategies = call("GET", "/backtests/strategies")
        strategies = strategies if isinstance(strategies, list) else strategies["strategies"]
        ids = [q["instrument_id"] for q in call("GET", "/market/quotes")["quotes"] if q["symbol"] in symbols]
        call("PUT", "/agent/config", json={
            "instrument_ids": sorted(ids), "mode": "REGIME_PRIORITY", "warmup_sessions": 2,
            "candidates": [{"config_id": s["strategy_id"].lower(), "strategy_id": s["strategy_id"], "params": {},
                            "priority": s.get("priority", i)} for i, s in enumerate(strategies, 1)]})
        status = call("GET", "/agent/status")
        if status["status"] != AgentStatus.STOPPED.value or not status["effective_config"] or not status["execution_enabled"]:
            raise DemoError(f"the demo agent is not ready: {status['blockers']}")


def build_ui() -> None:
    frontend = PROJECT_ROOT / "frontend"
    node, vite = shutil.which("node"), frontend / "node_modules" / "vite" / "bin" / "vite.js"
    if node is None or not vite.exists():
        raise DemoError("building the UI needs Node.js and `npm ci` in frontend/")
    result = subprocess.run([node, str(vite), "build", "--mode", "demo", "--outDir", str(UI_DIR), "--emptyOutDir"], cwd=frontend,
                            env={**os.environ, "VITE_DEMO_MODE": "true", "VITE_API_BASE_URL": ""},
                            capture_output=True, text=True, encoding="utf-8", errors="replace")
    if result.returncode != 0:
        raise DemoError(f"the UI build failed: {(result.stderr or result.stdout)[-800:]}")
    index = UI_DIR / "index.html"
    html = index.read_text(encoding="utf-8")
    html = re.sub(r"<title>.*?</title>", f"<title>{LABEL} — AgentX</title>", html)
    # The web font must never hold up the page on a slow or missing connection.
    html = re.sub(r'(fonts\.googleapis\.com/css2[^>]*?)rel="stylesheet"', r'''\1rel="stylesheet" media="print" onload="this.media='all'"''', html)
    index.write_text(html, encoding="utf-8")


def prepare(from_archive: bool = False) -> dict:
    MANIFEST.unlink(missing_ok=True)  # a failed preparation can never be launched
    manifest = build_database(from_archive)
    build_ui()
    MANIFEST.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def ready_manifest() -> dict | None:
    """The manifest of a usable preparation, or None when it is missing or older than the code's schema."""
    if not MANIFEST.exists() or not (UI_DIR / "index.html").exists():
        return None
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    return manifest if manifest["migration"] == migration_head() and manifest["session"] == SESSION.isoformat() else None
