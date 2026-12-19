"""Descriptive statistics of one instrument's stored backtest result (read-only; computed on request).

Trade statistics come from the stored trades, net of the run's costs. Return statistics use daily returns: equity at
each session's last evaluation bar, the first measured from the starting capital. They need MIN_DAILY_RETURNS sessions;
with fewer they are None and `unavailable_reason` says so. Annualisation uses sqrt(252) and a zero risk-free rate.
They describe a past simulation: nothing here compares configurations or feeds selection (decision D15).
"""

from __future__ import annotations

import math
import uuid
from collections import defaultdict
from decimal import ROUND_HALF_EVEN, Decimal
from statistics import fmean, stdev
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import BacktestEquityPoint, BacktestInstrumentResult, BacktestTrade
from app.db.scoping import owned_select

SESSIONS_PER_YEAR = 252  # NSE convention, disclosed in the response
MIN_DAILY_RETURNS = 20
ROLLING_WINDOW = 20
ZERO = Decimal(0)
PCT = Decimal("0.0001")


def _pct(part: Decimal, whole: Decimal) -> Decimal | None:
    return (part * 100 / whole).quantize(PCT, rounding=ROUND_HALF_EVEN) if whole else None


def _ratio(mean: float, deviation: float) -> float | None:
    return round(mean / deviation * math.sqrt(SESSIONS_PER_YEAR), 4) if deviation > 1e-12 else None


def trade_statistics(trades: list[BacktestTrade]) -> dict[str, Any]:
    nets = [t.net_pnl for t in trades]
    wins, losses = [n for n in nets if n > 0], [n for n in nets if n < 0]
    won, lost = sum(wins, ZERO), -sum(losses, ZERO)
    months: dict[str, Decimal] = defaultdict(Decimal)
    for t in trades:
        months[t.session_date.strftime("%Y-%m")] += t.net_pnl
    return {
        "total_trades": len(trades), "winning_trades": len(wins), "losing_trades": len(losses),
        "win_rate_pct": _pct(Decimal(len(wins)), Decimal(len(trades))),
        "gross_pnl": sum((t.gross_pnl for t in trades), ZERO), "net_pnl": sum(nets, ZERO),
        "total_fees": sum((t.entry_fees + t.exit_fees for t in trades), ZERO),
        "profit_factor": (won / lost).quantize(PCT) if lost else None,
        "average_win": won / len(wins) if wins else None, "average_loss": -lost / len(losses) if losses else None,
        "monthly_net_pnl": [{"month": m, "net_pnl": v} for m, v in sorted(months.items())],
    }


def _series_statistics(returns: list[float]) -> dict[str, float | None]:
    mean, deviation = fmean(returns), stdev(returns)
    downside = math.sqrt(fmean([min(r, 0.0) ** 2 for r in returns]))
    return {
        "annualised_volatility_pct": round(deviation * math.sqrt(SESSIONS_PER_YEAR) * 100, 4),
        "sharpe_ratio": _ratio(mean, deviation), "sortino_ratio": _ratio(mean, downside),
    }


def return_statistics(strategy: list[float], benchmark: list[float]) -> dict[str, Any]:
    """Both lists hold the daily returns of the same sessions, as fractions."""
    if len(strategy) < MIN_DAILY_RETURNS:
        return {
            "strategy": None, "benchmark": None, "relative": None,
            "unavailable_reason": f"needs at least {MIN_DAILY_RETURNS} sessions; this run has {len(strategy)}",
        }
    ms, mb = fmean(strategy), fmean(benchmark)
    n = len(strategy) - 1
    variance = sum((b - mb) ** 2 for b in benchmark) / n
    covariance = sum((s - ms) * (b - mb) for s, b in zip(strategy, benchmark, strict=True)) / n
    beta = covariance / variance if variance > 1e-18 else None
    active = [s - b for s, b in zip(strategy, benchmark, strict=True)]
    ds, db = stdev(strategy), stdev(benchmark)
    return {
        "strategy": _series_statistics(strategy), "benchmark": _series_statistics(benchmark),
        "relative": {
            "beta": round(beta, 4) if beta is not None else None,
            "annualised_alpha_pct": round((ms - beta * mb) * SESSIONS_PER_YEAR * 100, 4) if beta is not None else None,
            "correlation": round(covariance / (ds * db), 4) if ds > 1e-12 and db > 1e-12 else None,
            "information_ratio": _ratio(fmean(active), stdev(active)),
        },
        "unavailable_reason": None,
    }


def daily_series(points: list[tuple], capital: Decimal) -> tuple[list[dict[str, Any]], list[float], list[float]]:
    """(one row per session, strategy returns, benchmark returns) from (session_date, equity, benchmark_equity)."""
    rows, rs, rb = [], [], []
    last_s = last_b = peak_s = peak_b = capital
    for day, equity, bench in points:
        rs.append(float(equity / last_s - 1) if last_s else 0.0)
        rb.append(float(bench / last_b - 1) if last_b else 0.0)
        last_s, last_b, peak_s, peak_b = equity, bench, max(peak_s, equity), max(peak_b, bench)
        window = rs[-ROLLING_WINDOW:]
        rows.append({
            "session_date": day, "equity": equity, "benchmark_equity": bench,
            "return_pct": _pct(equity - capital, capital), "benchmark_return_pct": _pct(bench - capital, capital),
            "drawdown_pct": _pct(peak_s - equity, peak_s), "benchmark_drawdown_pct": _pct(peak_b - bench, peak_b),
            "rolling_sharpe": _ratio(fmean(window), stdev(window)) if len(window) == ROLLING_WINDOW else None,
        })
    return rows, rs, rb


def instrument_metrics(db: Session, user_id: uuid.UUID, run_id: uuid.UUID, instrument_id: int, capital: Decimal) -> dict[str, Any] | None:
    """None when the run stored no result for the instrument (it has not succeeded)."""
    def mine(model):
        return owned_select(model, user_id).where(model.run_id == run_id, model.instrument_id == instrument_id)

    result = db.scalar(mine(BacktestInstrumentResult))
    if result is None:
        return None
    trades = list(db.scalars(mine(BacktestTrade).order_by(BacktestTrade.seq)))
    p = BacktestEquityPoint
    where = (p.user_id == user_id, p.run_id == run_id, p.instrument_id == instrument_id)
    closing = select(func.max(p.bar_start)).where(*where).group_by(p.session_date)
    points = db.execute(select(p.session_date, p.equity, p.benchmark_equity).where(*where, p.bar_start.in_(closing)).order_by(p.bar_start)).all()
    daily, strategy, benchmark = daily_series([tuple(r) for r in points], capital)
    final, held = result.final_equity, result.benchmark_final_value
    return {
        "instrument_id": instrument_id, "starting_capital": capital, "final_equity": final, "return_pct": _pct(final - capital, capital),
        "max_drawdown_pct": Decimal(result.summary["max_drawdown_pct"]),  # over every bar, as the engine measured it
        "trades": trade_statistics(trades),
        "buy_and_hold": {
            "final_value": held, "net_pnl": held - capital, "return_pct": _pct(held - capital, capital),
            "max_drawdown_pct": max((r["benchmark_drawdown_pct"] for r in daily), default=None),  # session closes
            "status": result.benchmark_status.value, "limitations": result.benchmark.get("limitations", []),
        },
        "excess_return_pct": _pct(final - held, capital),
        "daily": daily, "statistics": return_statistics(strategy, benchmark),
        "method": {
            "sessions_per_year": SESSIONS_PER_YEAR, "risk_free_rate_pct": 0, "rolling_window_sessions": ROLLING_WINDOW,
            "minimum_sessions": MIN_DAILY_RETURNS,
        },
    }
