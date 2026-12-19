#!/usr/bin/env bash
# Agent-X - Historical Paper Trading Simulation: launcher for macOS (the counterpart of Start-AgentX-Demo.cmd).
#
#   ./start-agentx-demo.sh            open the simulation; the first run installs dependencies and prepares it
#   ./start-agentx-demo.sh prepare    rebuild its database and UI
#   ./start-agentx-demo.sh stop       stop its database server, if a closed window left it running
#
# It needs Python 3.14, Node.js 20 or later and the PostgreSQL 18 programs, and installs none of them itself. It writes
# only inside this folder (.venv, frontend/node_modules, data/demo). No .env file is needed and no other PostgreSQL
# server is contacted. Works with the bash 3.2 that macOS ships.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
ROOT="$PWD"

fail() {
  printf '\nThe simulation cannot start: %s\n' "$1" >&2
  [ $# -lt 2 ] || printf '  %s\n' "$2" >&2
  exit 1
}

# ---- Python 3.14 (the version the pinned dependencies are tested with) ------------------------------------------
is_python() { "$1" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 14))' >/dev/null 2>&1; }

VENV_PYTHON="$ROOT/.venv/bin/python"
if [ -e "$ROOT/.venv" ]; then
  is_python "$VENV_PYTHON" || fail "the .venv folder is not a working Python 3.14 environment." \
    "Remove it (rm -rf .venv) and run this script again."
else
  python=""
  for candidate in python3.14 /opt/homebrew/bin/python3.14 /usr/local/bin/python3.14 \
    /Library/Frameworks/Python.framework/Versions/3.14/bin/python3.14 python3; do
    if is_python "$candidate"; then python="$candidate"; break; fi
  done
  [ -n "$python" ] || fail "Python 3.14 was not found." "Install it with: brew install python@3.14"
fi

# ---- PostgreSQL 18 programs. Homebrew does not put them on PATH. ------------------------------------------------
pg_bin=""
for dir in "$(dirname "$(command -v initdb || echo /nonexistent/initdb)")" \
  /opt/homebrew/opt/postgresql@18/bin /usr/local/opt/postgresql@18/bin \
  /Applications/Postgres.app/Contents/Versions/18/bin /Library/PostgreSQL/18/bin /usr/lib/postgresql/18/bin; do
  if [ -x "$dir/initdb" ] && [ -x "$dir/pg_ctl" ]; then
    case "$("$dir/initdb" --version 2>/dev/null || true)" in *" 18"[.a-z]*) pg_bin="$dir"; break ;; esac
  fi
done
[ -n "$pg_bin" ] || fail "the PostgreSQL 18 programs (initdb, pg_ctl) were not found." \
  "Install them with: brew install postgresql@18   (its service does not need to be started)"
export PATH="$pg_bin:$PATH"
# PostgreSQL on macOS refuses to start when the locale is unset or invalid.
export LC_ALL="${LC_ALL:-en_US.UTF-8}"

# ---- Node.js, for building the UI ---------------------------------------------------------------------------------
for dir in /opt/homebrew/bin /usr/local/bin; do
  command -v node >/dev/null || [ ! -x "$dir/node" ] || export PATH="$PATH:$dir"
done
if ! node -e 'process.exit(parseInt(process.versions.node, 10) >= 20 ? 0 : 1)' >/dev/null 2>&1 || ! command -v npm >/dev/null; then
  fail "Node.js 20 or later was not found." "Install it with: brew install node"
fi

# ---- Project dependencies: installed on the first run, and again only when the pinned lists change --------------
if [ ! -e "$ROOT/.venv" ]; then
  echo "Creating the Python environment (.venv)..."
  "$python" -m venv "$ROOT/.venv"
fi
pins="$(cat backend/requirements.txt backend/requirements-dev.txt)"
if [ "$pins" != "$(cat .venv/.agentx-pins 2>/dev/null || true)" ]; then
  echo "Installing the Python packages..."
  "$VENV_PYTHON" -m pip install --quiet --disable-pip-version-check -r backend/requirements-dev.txt ||
    fail "the Python packages could not be installed." "Check the internet connection and run this script again."
  printf '%s\n' "$pins" > .venv/.agentx-pins
fi
if ! cmp -s frontend/package-lock.json frontend/node_modules/.agentx-lock; then
  echo "Installing the UI packages..."
  (cd frontend && npm ci --no-audit --no-fund --loglevel=error) ||
    fail "the UI packages could not be installed." "Check the internet connection and run this script again."
  cp frontend/package-lock.json frontend/node_modules/.agentx-lock
fi

# ---- Launch -------------------------------------------------------------------------------------------------------
# Keep the Mac awake while the simulation runs (the Windows launcher's program does this itself).
if command -v caffeinate >/dev/null; then caffeinate -dis -w $$ & fi
cd backend
exec "$VENV_PYTHON" -m app.demo ${1+"$@"}
