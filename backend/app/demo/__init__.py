"""Historical Paper Trading Simulation: a local presentation launcher (python -m app.demo).

Replays one real NSE session (Yahoo Finance 5-minute candles, copied unchanged from the archive) through the unmodified
agent, strategy selection, risk engine, Mock Exchange and journal. Only the clock and the arrival of candles are
simulated. The application itself never imports this package.

Isolation: the simulation has its own PostgreSQL server (data/demo/pgdata, port 5460) with its own credentials.
Candles come from the dataset bundled with the code; only the maintainers' `prepare --from-archive` opens the development
database, once, in a READ ONLY transaction.
No safeguard is relaxed: the price-age limit, execution policy and risk limits are the application's own, evaluated
against the simulation clock.
"""

from datetime import date

LABEL = "Historical Paper Trading Simulation"
SESSION = date(2026, 12, 18)  # Friday: a complete archived session (75 bars for each of the 10 shares)
