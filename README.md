# Agent-X

Agent-X is an autonomous intraday paper-trading system for Indian equities (NSE). It collects 5-minute market data, runs rule-based strategies on it, checks every trade against the user's risk limits and fills orders on a simulated exchange. It also includes backtesting, a Buy-and-Hold benchmark, a trade journal and a web interface.

> **Paper trading only.** Agent-X has no broker integration and cannot place real orders or move real money.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Tech stack](#tech-stack)
- [Quick start: the demo](#quick-start-the-demo)
- [Development setup](#development-setup)
- [Configuration](#configuration)
- [Running the agent](#running-the-agent)
- [Testing](#testing)
- [API](#api)
- [Project structure](#project-structure)
- [Project status](#project-status)
- [Known limitations](#known-limitations)
- [Documentation](#documentation)

## Features

- **Market data:** a PostgreSQL archive of 5-minute candles from Yahoo Finance for 10 NSE shares, with validation, gap and freshness reporting, and a record of where each candle came from.
- **Strategies:** five long-only intraday strategies, with one selected per share each day according to market conditions.
- **Trading agent:** can be started, paused, resumed and stopped; records every decision it makes.
- **Risk engine:** limits on risk per trade, position size, exposure, daily loss and drawdown, plus a kill switch.
- **Mock Exchange:** simulated fills with slippage, taxes and fees, and a full cash ledger.
- **Backtesting:** reproducible runs on archived data, compared with Buy-and-Hold of the same share.
- **Explanations:** rule-based explanations of signals, orders, fills and trading days, with optional rewording by a language model.
- **Trade journal:** automatic entries, notes, tags, search, reflections and analytics.
- **User accounts:** each user has a separate virtual account, agent, portfolio and history.

## How it works

```mermaid
flowchart LR
    Y[Yahoo Finance] --> M[Market data archive]
    M --> BT[Backtesting and<br/>benchmark]
    M --> AG[Trading agent]
    ST[Strategies] --> BT
    ST --> AG
    AG --> O[Order service]
    U[Manual orders] --> O
    O --> R[Risk engine]
    R --> X[Mock Exchange]
    X --> P[Portfolio, explanations<br/>and journal]
```

For each trading session, the agent:

1. Classifies each share at 09:30 IST as trending, ranging or undetermined, using ADX(14).
2. Locks in the highest-priority strategy suited to that regime. It does not trade a share whose regime is undetermined.
3. Evaluates the strategy on each completed 5-minute candle.
4. Sends entry signals to the risk engine, which approves, resizes or rejects them.
5. Has approved orders filled at the open of the next eligible candle.
6. Closes positions on an exit signal, stop-loss or target, and from 15:15 IST exits any position it still holds.

### Strategies

| Strategy | Entry | Regime |
|---|---|---|
| Opening Range Breakout (`ORB`) | Close above the high of the first 15 minutes | Trending |
| VWAP Cross (`VWAP`) | Close crosses above the session VWAP | Trending |
| EMA Crossover (`EMA_CROSSOVER`) | EMA(9) crosses above EMA(21) | Trending |
| Supertrend (`SUPERTREND`) | Supertrend turns from down to up | Trending |
| RSI + Bollinger (`RSI_BOLLINGER`) | Close below the lower band with RSI(14) below 30 | Ranging |

`SUPERTREND` currently trades in backtests only. It does not set a stop-loss, and the agent refuses entries without one.

### Design rules

- Strategy, risk and execution logic is deterministic. A language model can explain decisions but cannot make or change them.
- Every order, manual or automatic, goes through the same risk engine.
- Prices older than 15 minutes cannot open a position, and missing candles are never filled in.
- Backtest results never change strategies, settings or the agent.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.14, FastAPI, SQLAlchemy 2, Alembic, psycopg 3, pandas, NumPy, yfinance |
| Database | PostgreSQL 18 |
| Frontend | React 18, TypeScript 5, Vite 6, Tailwind CSS, TanStack Query, Zustand, Recharts, Lightweight Charts |
| Authentication | JWT, argon2id |
| Testing and tooling | pytest, Ruff, Docker, GitHub Actions |

## Quick start: the demo

The demo replays the NSE session of 18 December 2026 through the real agent, risk engine and Mock Exchange. It creates its own private database and needs no configuration.

> **The demo's data files are not in this repository.** They contain Yahoo Finance prices, which must not be redistributed, so the demo does not run from a fresh clone. Project members need to copy the `*.csv.gz` files into `backend/app/demo/dataset` first.

**Requirements:** Python 3.14, Node.js 20 or later, and PostgreSQL 18.

**Windows** (PowerShell):

```powershell
winget install Git.Git Python.Python.3.14 OpenJS.NodeJS.LTS PostgreSQL.PostgreSQL.18   # then open a new PowerShell window
git clone https://github.com/eshita-shah1/Agent-X.git
cd Agent-X
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
cd frontend; npm ci; cd ..
.\Start-AgentX-Demo.cmd
```

**macOS** (with [Homebrew](https://brew.sh)):

```bash
brew install git python@3.14 node postgresql@18
git clone https://github.com/eshita-shah1/Agent-X.git
cd Agent-X
./start-agentx-demo.sh
```

When the browser opens, press **Start**. The session takes about 15 minutes at the default speed. Left alone, it should finish with 14 filled orders, no open positions and a balance of ₹1,001,119.65, from a starting ₹1,000,000.

See [docs/DEMO.md](docs/DEMO.md) for the controls, full expected results and troubleshooting.

## Development setup

The commands below are for Windows PowerShell. On macOS, use `.venv/bin/python` in place of `.venv\Scripts\python.exe`.

### 1. Create the databases

Create a non-superuser PostgreSQL role, `agentx_app`, and two databases it owns: `agentx` and `agentx_test`.

### 2. Configure the application

```powershell
copy .env.example .env
```

Set at least `DB_PASSWORD` and `JWT_SECRET_KEY` in `.env`. Never commit this file.

### 3. Install and start the backend

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
cd backend
..\.venv\Scripts\python.exe -m alembic upgrade head
..\.venv\Scripts\python.exe -m uvicorn --factory app.main:build_app --port 8000
```

### 4. Load market data

In a second terminal, from `backend/`:

```powershell
..\.venv\Scripts\python.exe -m app.marketdata.cli seed                # register the shares
..\.venv\Scripts\python.exe -m app.marketdata.cli backfill --days 60  # download the available history
```

### 5. Start the frontend

In another terminal, from the project root:

```powershell
cd frontend
npm ci
npm run dev
```

| Service | Address |
|---|---|
| Web app | http://localhost:5173 |
| API | http://localhost:8000 |
| API documentation | http://localhost:8000/docs |

You can also run the API in Docker; see [docs/SETUP.md](docs/SETUP.md). For production images, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Configuration

Settings come from environment variables or `.env`. These are the main ones:

| Variable | Purpose | Default |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` | Database connection | Set in `.env` |
| `DB_NAME`, `DB_TEST_NAME` | Main and test databases; the test name must end in `_test` | Set in `.env` |
| `JWT_SECRET_KEY` | Signs login tokens; at least 32 characters | Set in `.env` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Login token lifetime | Set in `.env` |
| `EXECUTION_MODE` | Simulated order execution | `disabled` |
| `EXCHANGE_COST_SCHEDULE_PATH` | Trading cost schedule; required to enable execution | Not set |
| `LLM_PROVIDER` | Optional explanation rewording: `disabled`, `openai_compatible` or `anthropic` | `disabled` |

All settings are described in [.env.example](.env.example) and [docs/SETUP.md](docs/SETUP.md).

**Enabling simulated execution.** With the default settings, the agent records signals but places no orders. To simulate trades on Yahoo data, set `EXECUTION_MODE=simulation_provider_native` along with an approval reference, one approved provider and a cost schedule. The application refuses to start if any of these is missing. See [docs/D4_EXECUTION_READINESS.md](docs/D4_EXECUTION_READINESS.md).

## Running the agent

Set the risk limits on the **Risk Management** page, then configure and start the agent from the **Dashboard**.

Agent-X does not schedule itself. During market hours, an external scheduler must run two commands every 5 minutes, from `backend/`:

| Command | Purpose |
|---|---|
| `python -m app.ops.cli daily` | Downloads new candles |
| `python -m app.agent.cli cycle` | Runs one cycle for every configured agent, about 2 minutes later |

On Windows, two scripts register these as scheduled tasks:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\windows\register_ingestion_task.ps1
powershell -ExecutionPolicy Bypass -File scripts\windows\register_agent_task.ps1
```

Other useful commands:

| Command | Purpose |
|---|---|
| `python -m app.agent.cli status` | Show the state of each agent |
| `python -m app.marketdata.cli coverage --days 60` | Report gaps in the archive |
| `python -m app.monitoring.cli health` | Check system health |
| `python -m app.ops.cli backup --label <reason>` | Back up the database |

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for details.

## Testing

From `backend/`:

```powershell
..\.venv\Scripts\python.exe -m pytest -q                              # full suite; needs the test database
..\.venv\Scripts\python.exe -m pytest -q --ignore=tests/integration   # faster; no database
..\.venv\Scripts\python.exe -m ruff check .
```

From `frontend/`:

```powershell
npm run lint     # type check
npm run build    # type check and production build
```

The suite has 1,719 backend tests and never contacts Yahoo Finance. There are no frontend unit tests yet. If your `.env` enables simulated execution, a test of the safe defaults will fail; [docs/SETUP.md](docs/SETUP.md) lists the overrides to use.

CI runs the linting, migrations, tests, frontend build, dependency checks and Docker builds on pull requests and pushes to `main`.

## API

All endpoints are under `/api/v1`, except the health checks. Except for registration and login, they need a bearer token from `POST /api/v1/auth/login`.

| Group | Covers |
|---|---|
| `/auth`, `/account`, `/settings` | Registration, login, account and preferences |
| `/market` | Shares, candles, quotes, coverage and ingestion |
| `/orders`, `/exchange` | Orders, previews and simulated execution |
| `/portfolio` | Holdings, fills, trades, equity curve and dividends |
| `/risk` | Limits, current usage, decisions and kill switch |
| `/agent` | Configuration, lifecycle, decisions and events |
| `/backtests` | Runs, trades, metrics and benchmark |
| `/explanations`, `/journal` | Explanations, journal entries and analytics |
| `/operator`, `/system` | Corporate actions, dividends and monitoring |
| `/health`, `/health/ready` | Health checks, at the root rather than under `/api/v1` |

See [docs/API.md](docs/API.md) for the full reference.

## Project structure

```
backend/
  app/
    api/v1/          HTTP endpoints
    marketdata/      data provider, validation, archive and ingestion
    indicators/      technical indicators
    strategies/      strategies, regime classification and selection
    backtest/        backtesting engine and benchmark
    backtest_runs/   running and storing backtests
    agent/           agent lifecycle and trading cycle
    orders/          order submission
    risk/            risk engine
    exchange/        Mock Exchange, costs and accounting
    reporting/       portfolio, trade and risk views
    explanations/    rule-based explanations
    llm/             optional language model narrator
    journal/         trade journal and analytics
    monitoring/      health checks
    ops/             ingestion, backup and staging commands
    demo/            historical demo
    core/, db/       configuration, security, models and sessions
  alembic/           database migrations
  tests/             backend tests
frontend/            React web app
docs/                detailed documentation
scripts/             scheduling, staging, recovery and CI scripts
.github/workflows/   CI, macOS demo check and image builds
```

## Project status

| Phase | Scope | Status |
|---|---|---|
| 1 | Backend foundation, authentication and user accounts | Complete |
| 2 | Market data | Complete |
| 3 | Strategies, backtesting and benchmark | Complete |
| 4 | Risk engine and Mock Exchange | Complete; staging validation on live-session data outstanding |
| 5 | Trading agent | Complete |
| 6 | Explanations and trade journal (includes the original Phase 7) | Complete |
| 8 | Security, monitoring, backups, Docker and CI | Implemented |
| – | Web app connected to the API; historical demo | Implemented |

Agent-X is not deployed anywhere. Before it is hosted, it still needs a hosting provider, database row-level security, refresh tokens, a secrets manager and several major frontend dependency upgrades. See [docs/SECURITY.md](docs/SECURITY.md).

## Known limitations

- Yahoo provides only about 60 days of 5-minute history, which is too little to judge whether a strategy is profitable.
- Yahoo prices are unofficial and may be late, missing or revised.
- Simulated fills do not model market impact, order queues or circuit limits.
- Backtests and the Mock Exchange use different fill and cost models, so their results will not match exactly.
- Trading is long-only and limited to 10 shares. Futures are disabled.
- Pending orders, stops and targets are checked only during an agent cycle or while the web app is open.
- The demo needs Yahoo Finance data that must not be redistributed, so its data files are not in the repository and must never be committed.

## Documentation

| Document | Contents |
|---|---|
| [DEMO](docs/DEMO.md) | Demo setup, controls, expected results and troubleshooting |
| [SETUP](docs/SETUP.md) | Installation, configuration, Docker and migrations |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | System design and module boundaries |
| [API](docs/API.md) | Endpoint reference |
| [FRONTEND](docs/FRONTEND.md) | Web app structure and pages |
| [MARKET_DATA](docs/MARKET_DATA.md) | Data collection, validation and provider behaviour |
| [BACKTESTING](docs/BACKTESTING.md) | Indicators, strategies, fill model and benchmark |
| [PHASE4](docs/PHASE4.md) | Risk engine and Mock Exchange |
| [D4_EXECUTION_READINESS](docs/D4_EXECUTION_READINESS.md) | Execution policy, costs and corporate actions |
| [PHASE5](docs/PHASE5.md) | Trading agent |
| [PHASE6](docs/PHASE6.md) | Explanations, language model narrator and journal |
| [PHASE8](docs/PHASE8.md) | Production hardening and test results |
| [OPERATIONS](docs/OPERATIONS.md) | Scheduling and day-to-day running |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Production deployment |
| [MONITORING](docs/MONITORING.md) | Health checks, logs and alerts |
| [BACKUP_RESTORE](docs/BACKUP_RESTORE.md) | Backups and recovery |
| [SECURITY](docs/SECURITY.md) | Security controls and open items |
| [STAGING](docs/STAGING.md), [WINDOWS_VALIDATION](docs/WINDOWS_VALIDATION.md) | Validation procedures |

## Disclaimer

Agent-X is a simulation. Its results do not predict future performance, and nothing in this project is investment advice.
