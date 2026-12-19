# Historical Paper Trading Simulation

A presentation launcher that replays one real market session through the unmodified Agent-X agent, strategy selection,
risk engine, Mock Exchange and journal. The session is Friday, 18 December 2026: 75 Yahoo Finance 5-minute candles for
each of the 10 shares.

**This is historical paper trading, not live trading.** The prices are from a past session, the trades are simulated, and
no broker, exchange or real money is involved. The result of one replayed day says nothing about future performance.

**The market data is for this project's team only, and is not in this repository.** The candles come from Yahoo Finance,
whose help page says its information must not be redistributed. The `*.csv.gz` files in `backend/app/demo/dataset` are
git-ignored: do not commit or publish them. A fresh clone has only their manifest, so project members must copy the files
into that folder before the first run.

## Setup

You need these programs. Nothing has to be configured after installing them.

| Program | Version | Used for |
|---|---|---|
| Python | 3.14 | the application (the pinned packages are tested with this version) |
| PostgreSQL | 18 | its programs only (`initdb`, `pg_ctl`); see [The database](#the-database) |
| Node.js | 20 or later | building the web page, on the first run |

The first run needs an internet connection to install packages. After that the demo works offline.

### macOS

With [Homebrew](https://brew.sh), on macOS 14 or later (Apple silicon or Intel):

```bash
brew install git python@3.14 node postgresql@18
git clone https://github.com/eshita-shah1/Agent-X.git
cd Agent-X
./start-agentx-demo.sh
```

The script checks the three programs, creates `.venv`, installs the Python and UI packages, builds the demo and opens the
browser. Later runs skip whatever is already done. If macOS says "permission denied", run `chmod +x start-agentx-demo.sh`
once, or start it with `bash start-agentx-demo.sh`.

The `macOS demo` workflow on GitHub runs this launcher on a real Mac, replays the whole session and checks the result below.
Until that workflow has passed, treat the macOS launcher as untested.

### Windows

In PowerShell:

```powershell
winget install Git.Git Python.Python.3.14 OpenJS.NodeJS.LTS PostgreSQL.PostgreSQL.18   # then open a new PowerShell window
git clone https://github.com/eshita-shah1/Agent-X.git
cd Agent-X
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
cd frontend; npm ci; cd ..
.\Start-AgentX-Demo.cmd
```

After this first time, double-click `Start-AgentX-Demo.cmd`.

## Running it

The browser opens at 09:15 on the replayed day; press **Start**. Keep the terminal window open, and press Ctrl+C in it
when you are done.

| Control | Effect |
|---|---|
| Start | Starts the agent and the replay |
| Pause / Resume | Freezes and continues market time; prices do not go stale while paused |
| Stop | Ends the replay and stops the agent. Open positions are kept, as in the application |
| Start over | After Stop or the end: a fresh copy, back at 09:15 |
| Speed | 10× (about 40 min for the session), 30× (15 min, the default), 60× (9 min), 120× (6 min). Market time waits while each candle is processed |

Preparing the first run takes a few minutes; later launches take seconds. Every launch starts fresh.

## Expected result

If you press Start and touch nothing else, every run ends like this, at any speed:

| At 15:32 on the replayed day | |
|---|---|
| Agent cycles | 75 of 75 succeeded |
| Orders | 14, all filled: 7 purchases and 7 sales |
| Open positions | none |
| Profit before fees | ₹4,313.62 |
| Fees | ₹3,193.97 |
| Net profit | **₹1,119.65** |
| Starting and final balance | ₹1,000,000.00 → **₹1,001,119.65** |

Profit before fees, by share: SBIN 2,232.67, RELIANCE 1,581.31, TCS 947.98, INFY 125.45, AXISBANK −19.72, LT −554.07.

Manual orders, changed settings and Stop do change the result. Order times in the database show the real time of the run;
market times show the replayed day.

## What is real and what is simulated

- **Real:** prices, volumes and candle times, copied from the archive and checked to be identical.
- **Simulated:** the clock, the trades, and each candle's receipt time (60 s after it ended, the application's
  finalization margin). The archive downloaded this session a day later, so its true receipt time would, correctly,
  be refused.
- **Unchanged:** every safeguard, including the 15-minute price-age limit, evaluated against the simulation clock.

## Configuration

None is needed. The demo reads neither `.env` nor environment variables: its execution policy is fixed in
`backend/app/demo/cluster.py` and its trading costs in `backend/app/demo/cost_schedule.json`, so every computer runs the
same rules. Everything else is the application's default. (`.env.example` is for developing the application itself; see
[SETUP.md](SETUP.md).)

## The database

You do not create a database, a user or a password. On the first run the demo uses PostgreSQL's programs to create its own
server in `data/demo` (git-ignored), listening only on `127.0.0.1:5460`, with credentials generated on your computer. It
applies the migrations, loads the candles in `backend/app/demo/dataset` (1.5 MB, supplied separately) and checks their
fingerprints. Each launch then works on a fresh copy.

Any other PostgreSQL server on the computer, including the one the installer may have started on port 5432, is neither
used nor changed; it does not need to be running. The demo refuses to write to any database but its own. The web page is
served on `127.0.0.1:8090` only. The application never imports `app.demo`, and normal UI builds leave out its pages.

## Troubleshooting

| Problem | What to do |
|---|---|
| macOS: "Python 3.14 / PostgreSQL 18 / Node.js was not found" | Run the `brew install` command the message shows, then start again |
| macOS: "the .venv folder is not a working Python 3.14 environment" | `rm -rf .venv`, then start again |
| Windows: "The system cannot find the path specified" | `.venv` is missing: run the `py -3.14 -m venv` and `pip install` commands above |
| "PostgreSQL's initdb was not found" | Install PostgreSQL 18 |
| "building the UI needs Node.js and `npm ci`" | Run `npm ci` in `frontend`, then start again |
| `pg_ctl failed`, or "address already in use" | Another program uses port 5460 or 8090. If it is an earlier run, use the stop command below |
| "the bundled candles do not match their manifest" | Copy the project's original `*.csv.gz` files into `backend/app/demo/dataset` again |
| The page did not open | Go to <http://localhost:8090/simulation> |
| Anything else | See `data/demo/postgres.log`, or remove the demo's data as described below and start again |

## Maintenance

| | macOS | Windows (in `backend`) |
|---|---|---|
| Stop a database server left running by a closed window | `./start-agentx-demo.sh stop` | `..\.venv\Scripts\python.exe -m app.demo stop` |
| Rebuild, after changing the UI or migrations | `./start-agentx-demo.sh prepare` | `..\.venv\Scripts\python.exe -m app.demo prepare` |

To remove the demo's data completely: run the stop command, then delete `data/demo`.

Maintainers with the development archive can renew the bundled dataset: `prepare --from-archive` copies from the archive
in one read-only transaction, and `export` then writes `backend/app/demo/dataset`. `run` never opens that database.
