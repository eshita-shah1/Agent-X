"""The simulation's clock, controls and isolation guard. No database: the full replay is checked by running it."""

import gzip
from datetime import UTC, datetime, timedelta

import pytest

from app.demo import SESSION, cluster, dataset, replay
from app.demo.cluster import DemoError
from app.demo.prepare import BARS_PER_SHARE, REGISTRY_TABLES
from app.demo.replay import OPENING, TICKS, Replay, ReplayClock, ReplayRefused


class Monotonic:
    def __init__(self):
        self.t = 100.0

    def __call__(self):
        return self.t


@pytest.fixture
def real():
    return Monotonic()


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(cluster, "DEMO_DIR", tmp_path)
    monkeypatch.setattr(cluster, "SECRETS", tmp_path / "secrets.json")


def test_ticks_cover_the_session_two_minutes_after_each_bar():
    assert OPENING == datetime(2026, 12, 18, 3, 45, tzinfo=UTC)
    assert len(TICKS) == 75 and TICKS[0] == OPENING + timedelta(minutes=7) and TICKS[-1] == OPENING + timedelta(minutes=377)


def test_clock_advances_at_speed_and_never_passes_its_limit(real):
    clock = ReplayClock(OPENING, TICKS[0], speed=60, monotonic=real)
    real.t += 50
    assert clock() == OPENING  # not started
    clock.set_running(True)
    real.t += 2
    assert clock() == OPENING + timedelta(minutes=2)
    real.t += 1000
    assert clock() == TICKS[0] and clock.seconds_to_limit() == 0
    clock.set_limit(TICKS[1])
    assert clock() == TICKS[0]  # time spent waiting is not made up
    real.t += 1
    assert clock() == TICKS[0] + timedelta(minutes=1)


def test_pause_and_speed_changes_keep_the_time(real):
    clock = ReplayClock(OPENING, TICKS[-1], speed=60, monotonic=real)
    clock.set_running(True)
    real.t += 3
    clock.set_running(False)
    real.t += 3600
    assert clock() == OPENING + timedelta(minutes=3)
    clock.set_speed(30)
    clock.set_running(True)
    real.t += 2
    assert clock() == OPENING + timedelta(minutes=4)


def test_settings_point_only_at_the_simulation(isolated, settings):
    demo = cluster.demo_settings(base=settings)
    assert (demo.db_host, demo.db_port, demo.db_name, demo.db_user) == ("127.0.0.1", 5460, "agentx_demo", "agentx_demo")
    assert demo.db_password != settings.db_password and demo.jwt_secret_key != settings.jwt_secret_key
    # the safeguards are the application's own
    for name in ("execution_max_price_age_seconds", "execution_mode", "execution_approved_providers", "exchange_cost_schedule_path",
                 "execution_approval_reference", "marketdata_finalization_margin_seconds"):
        assert getattr(demo, name) == getattr(settings, name)


def test_the_profile_ignores_env_files_and_variables(isolated, monkeypatch):
    for name, value in {"DB_NAME": "agentx", "EXECUTION_MODE": "disabled", "EXECUTION_MAX_PRICE_AGE_SECONDS": "1",
                        "MARKETDATA_FINALIZATION_MARGIN_SECONDS": "1"}.items():
        monkeypatch.setenv(name, value)
    demo = cluster.demo_settings()
    assert (demo.db_name, demo.execution_mode) == ("agentx_demo", "simulation_provider_native")
    assert (demo.execution_max_price_age_seconds, demo.marketdata_finalization_margin_seconds) == (900, 60)
    assert demo.execution_config_problems(SESSION) == []


@pytest.mark.skipif(not any(dataset.DATASET_DIR.glob("*.csv.gz")), reason="the Yahoo Finance data files are not in the repository")
def test_the_bundled_dataset_is_complete_and_holds_no_accounts():
    names = {p.name.removesuffix(".csv.gz") for p in dataset.DATASET_DIR.glob("*.csv.gz")}
    assert names == {*REGISTRY_TABLES, "candles", "replay.pending"}
    manifest = dataset.read_manifest()
    assert manifest["session"] == SESSION.isoformat() and set(manifest["candles_per_share"].values()) == {BARS_PER_SHARE}
    rows = gzip.decompress((dataset.DATASET_DIR / "replay.pending.csv.gz").read_bytes()).decode().splitlines()
    assert len(rows) == 1 + manifest["replayed_candles"]


def test_other_databases_are_refused(isolated, settings):
    for unsafe in (settings, settings.model_copy(update={"db_name": "agentx_demo"}),
                   cluster.demo_settings(base=settings).model_copy(update={"db_port": settings.db_port})):
        with pytest.raises(DemoError):
            cluster.assert_isolated(unsafe)
        with pytest.raises(DemoError):
            Replay(unsafe)
    for name in (settings.db_name, settings.db_test_name, "postgres"):
        with pytest.raises(DemoError):
            cluster.recreate(name)


def test_controls_follow_the_state(isolated, settings):
    r = Replay(cluster.demo_settings(base=settings))  # connects only when used
    for action in (r.pause, r.resume, r.stop):
        with pytest.raises(ReplayRefused):
            action()
    r.status = "RUNNING"
    r.pause()
    assert r.status == "PAUSED" and r.state()["ticks"] == 0
    r.resume()
    assert r.status == "RUNNING"
    with pytest.raises(ReplayRefused):
        r.set_speed(7)
    r.set_speed(replay.SPEEDS[-1])
    assert r.state()["speed"] == replay.SPEEDS[-1]


def test_the_application_never_imports_the_simulation():
    import app

    root = next(iter(app.__path__))
    from pathlib import Path

    users = [p for p in Path(root).rglob("*.py") if "demo" not in p.relative_to(root).parts and "app.demo" in p.read_text(encoding="utf-8")]
    assert users == []
