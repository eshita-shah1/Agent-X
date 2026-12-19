"""The simulation's private PostgreSQL server and the settings that point at it, and only at it."""

from __future__ import annotations

import json
import os
import secrets
import shutil
import subprocess
from pathlib import Path

from pydantic import SecretStr
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from app.core.config import PROJECT_ROOT, Settings

DEMO_DIR = PROJECT_ROOT / "data" / "demo"  # git-ignored
PGDATA = DEMO_DIR / "pgdata"
SECRETS = DEMO_DIR / "secrets.json"
HOST, PORT, ROLE = "127.0.0.1", 5460, "agentx_demo"
TEMPLATE_DB, RUN_DB = "agentx_demo_template", "agentx_demo"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


class _Profile(Settings):
    """The simulation's fixed configuration. Reads neither .env nor environment variables, so every computer runs the
    same policy and costs; anything not set here is the application's own default."""

    @classmethod
    def settings_customise_sources(cls, settings_cls, init_settings, **_):
        return (init_settings,)


def _profile() -> Settings:
    # demo_settings always replaces the connection, credentials and token lifetime below.
    return _Profile(
        db_host="", db_port=0, db_user="", db_password=SecretStr(""), db_name="", db_test_name="",
        jwt_secret_key=SecretStr("replaced-by-demo-settings-" + "x" * 32), access_token_expire_minutes=720,
        execution_mode="simulation_provider_native", execution_approval_reference="OWNER-D15-2026-11-12-PAPER-SIM",
        execution_approved_providers=["yahoo"],
        exchange_cost_schedule_path=str(Path(__file__).resolve().parent / "cost_schedule.json"),
    )


class DemoError(RuntimeError):
    """A problem the presenter can act on; printed without a traceback."""


def _secrets() -> dict:
    if not SECRETS.exists():
        DEMO_DIR.mkdir(parents=True, exist_ok=True)
        SECRETS.write_text(json.dumps({"db_password": secrets.token_urlsafe(32), "jwt": secrets.token_urlsafe(48),
                                       "user_password": secrets.token_urlsafe(24)}), encoding="utf-8")
    return json.loads(SECRETS.read_text(encoding="utf-8"))


def user_password() -> str:
    return _secrets()["user_password"]


def assert_isolated(settings: Settings) -> None:
    """Every connection the simulation opens for writing passes through here."""
    target = (settings.db_host, settings.db_port, settings.db_user, settings.db_name)
    if target not in {(HOST, PORT, ROLE, db) for db in (RUN_DB, TEMPLATE_DB, "postgres")}:
        raise DemoError(f"refusing to use {settings.db_name!r} on port {settings.db_port}: not the simulation's own database")


def demo_settings(database: str = RUN_DB, base: Settings | None = None) -> Settings:
    """The simulation's profile (execution policy, costs; application defaults otherwise) on the simulation's database."""
    base = base or _profile()
    if (base.db_host, base.db_port) == (HOST, PORT):
        raise DemoError(f"the application is configured on port {PORT}, which is reserved for the simulation")
    s = _secrets()
    settings = base.model_copy(update={
        "environment": "development", "db_host": HOST, "db_port": PORT, "db_user": ROLE, "db_name": database,
        "db_password": SecretStr(s["db_password"]), "jwt_secret_key": SecretStr(s["jwt"]),
        "access_token_expire_minutes": 720, "llm_provider": "disabled",
    })
    assert_isolated(settings)
    return settings


def _binary(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    root = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "PostgreSQL"
    versions = sorted((p for p in root.glob("*") if p.name.isdigit()), key=lambda p: int(p.name), reverse=True)
    for v in versions:
        if (exe := v / "bin" / f"{name}.exe").exists():
            return str(exe)
    raise DemoError(f"PostgreSQL's {name} was not found under {root}")


def _run(*args: str, check: bool = True) -> int:
    # Output goes to a file, not a pipe: the server inherits the handle and a pipe would never reach end-of-file.
    log = DEMO_DIR / "pg_tools.log"
    with log.open("wb") as out:
        code = subprocess.run(args, stdin=subprocess.DEVNULL, stdout=out, stderr=out, creationflags=NO_WINDOW).returncode
    if check and code != 0:
        raise DemoError(f"{Path(args[0]).stem} failed ({code}): {log.read_text(errors='replace')[-600:]}")
    return code


def running() -> bool:
    return PGDATA.exists() and _run(_binary("pg_ctl"), "-D", str(PGDATA), "status", check=False) == 0


def start() -> None:
    if not (PGDATA / "PG_VERSION").exists():
        password_file = DEMO_DIR / "pw.tmp"
        try:
            password = _secrets()["db_password"]
            password_file.write_text(password, encoding="ascii")
            _run(_binary("initdb"), "-D", str(PGDATA), "-U", ROLE, f"--pwfile={password_file}", "-A", "scram-sha-256",
                 "-E", "UTF8", "--locale=C")
        finally:
            password_file.unlink(missing_ok=True)
        with (PGDATA / "postgresql.conf").open("a", encoding="utf-8") as f:
            f.write(f"\nlisten_addresses = '{HOST}'\nport = {PORT}\nmax_connections = 40\nshared_buffers = 64MB\n"
                    "synchronous_commit = off\n")
    if not running():
        _run(_binary("pg_ctl"), "-D", str(PGDATA), "-l", str(DEMO_DIR / "postgres.log"), "-w", "-t", "60", "start")


def stop() -> None:
    if running():
        _run(_binary("pg_ctl"), "-D", str(PGDATA), "-m", "fast", "-w", "stop")


def admin_engine() -> Engine:
    return create_engine(demo_settings("postgres").database_url, isolation_level="AUTOCOMMIT")


def recreate(database: str, template: str | None = None) -> None:
    """Drop and recreate one of the simulation's own databases."""
    if database not in (RUN_DB, TEMPLATE_DB):
        raise DemoError(f"refusing to recreate {database!r}")
    engine = admin_engine()
    try:
        with engine.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS "{database}" WITH (FORCE)'))
            c.execute(text(f'CREATE DATABASE "{database}"' + (f' TEMPLATE "{template}"' if template else "")))
    finally:
        engine.dispose()
