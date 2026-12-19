"""Trade history: position episodes (app.explanations.trades) with the prices, risk and exit reason that were recorded."""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from decimal import ROUND_HALF_EVEN, Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.enums import OrderSide, OrderSource, TradeOutcome
from app.db.models import Fill, Instrument, Order, RiskDecision
from app.db.scoping import owned_select
from app.explanations.trades import Episode, episodes

ZERO = Decimal(0)
PCT = Decimal("0.0001")


def pct(part: Decimal, whole: Decimal | None) -> Decimal | None:
    return None if not whole else (part * 100 / whole).quantize(PCT, rounding=ROUND_HALF_EVEN)


@dataclass(frozen=True)
class OpenMark:
    unrealized_pnl: Decimal | None
    price: Decimal | None
    kind: str | None


@dataclass(frozen=True)
class Trade:
    id: int  # the first fill: stable for the life of the trade
    instrument_id: int
    symbol: str
    status: str  # OPEN | CLOSED
    outcome: TradeOutcome
    source: str | None
    strategy_id: str | None
    quantity: int  # shares bought over the trade
    entry_price: Decimal | None  # average fill prices, slippage included
    exit_price: Decimal | None
    stop_loss_price: Decimal | None  # as submitted with the entry
    take_profit_price: Decimal | None
    opened_at: datetime  # simulated fill times
    closed_at: datetime | None
    exit_reason: str | None
    gross_pnl: Decimal | None  # realized so far; None when a legacy fill stored none
    fees: Decimal
    net_pnl: Decimal | None
    return_pct: Decimal | None  # net P&L / entry value (closed trades)
    unrealized_pnl: Decimal | None
    mark_price: Decimal | None
    mark_kind: str | None
    risk_amount: Decimal | None  # approved by the risk engine at entry
    risk_pct: Decimal | None  # of the equity it was sized on
    r_multiple: Decimal | None  # net P&L / risk amount (closed trades)
    fill_ids: list[int]
    order_ids: list[uuid.UUID]


def _exit_reason(e: Episode, orders: dict[uuid.UUID, Order]) -> str | None:
    if not e.closed:
        return None
    order = orders.get(e.closing_order_id) if e.closing_order_id else None
    if order is None:
        return "CORPORATE_ACTION"
    if order.source is OrderSource.RISK_EXIT:  # client id prefix set by OrderService.run_protective_exits
        return {"SL-": "STOP_LOSS", "TP-": "TAKE_PROFIT"}.get(order.client_order_id[:3], "RISK_EXIT")
    return "STRATEGY_EXIT" if order.source is OrderSource.AGENT else "MANUAL"


def trade_history(db: Session, user_id: uuid.UUID, marks: dict[int, OpenMark] | None = None) -> list[Trade]:
    """Every trade of the user, newest first. `marks` values the open ones, by instrument."""
    marks = marks or {}
    symbols = dict(db.execute(select(Instrument.id, Instrument.symbol)).all())
    fills = {f.id: f for f in db.scalars(owned_select(Fill, user_id))}
    orders = {o.id: o for o in db.scalars(owned_select(Order, user_id).where(Order.filled_quantity > 0))}
    decisions = {d.order_id: d for d in db.scalars(owned_select(RiskDecision, user_id).where(RiskDecision.order_id.in_(orders)))}
    out = []
    for e in episodes(db, user_id):
        own = [fills[i] for i in e.fill_ids]
        buys, sells = [f for f in own if f.side is OrderSide.BUY], [f for f in own if f.side is OrderSide.SELL]
        bought, sold = sum(f.quantity for f in buys), sum(f.quantity for f in sells)
        cost = sum((f.turnover for f in buys), ZERO)
        entries = [orders[i] for i in e.entry_order_ids]
        risks = [decisions[o.id] for o in entries if o.id in decisions]
        risk_amount = risk_pct = None
        if risks and len(risks) == len(entries) and all(d.risk_amount is not None for d in risks):
            risk_amount = sum((d.risk_amount for d in risks), ZERO)
            risk_pct = pct(risk_amount, risks[0].equity)
        net, mark = e.net_realized_pnl, marks.get(e.instrument_id) if not e.closed else None
        out.append(Trade(
            id=e.fill_ids[0], instrument_id=e.instrument_id, symbol=symbols[e.instrument_id],
            status="CLOSED" if e.closed else "OPEN", outcome=e.outcome, source=e.entry_source, strategy_id=e.strategy_id,
            quantity=bought, entry_price=cost / bought if bought else None,
            exit_price=sum((f.turnover for f in sells), ZERO) / sold if sold else None,
            stop_loss_price=next((o.stop_loss_price for o in entries if o.stop_loss_price is not None), None),
            take_profit_price=next((o.take_profit_price for o in entries if o.take_profit_price is not None), None),
            opened_at=e.opened_at, closed_at=e.closed_at, exit_reason=_exit_reason(e, orders),
            gross_pnl=e.realized_pnl, fees=e.fees, net_pnl=net,
            return_pct=pct(net, cost) if e.closed and net is not None else None,
            unrealized_pnl=mark.unrealized_pnl if mark else None, mark_price=mark.price if mark else None,
            mark_kind=mark.kind if mark else None, risk_amount=risk_amount, risk_pct=risk_pct,
            r_multiple=(net / risk_amount).quantize(PCT) if e.closed and net is not None and risk_amount else None,
            fill_ids=e.fill_ids, order_ids=[*e.entry_order_ids, *e.exit_order_ids],
        ))
    return sorted(out, key=lambda t: (t.closed_at or t.opened_at, t.id), reverse=True)


def _stats(closed: list[Trade]) -> dict:
    """Over closed trades with a known net P&L; ratios are None when they are undefined."""
    nets = [t.net_pnl for t in closed if t.net_pnl is not None]
    wins, losses = [n for n in nets if n > 0], [n for n in nets if n < 0]
    won, lost = sum(wins, ZERO), -sum(losses, ZERO)
    multiples = [t.r_multiple for t in closed if t.r_multiple is not None]
    return {
        "closed_trades": len(closed), "winning_trades": len(wins), "losing_trades": len(losses),
        "unknown_trades": len(closed) - len(nets), "net_pnl": sum(nets, ZERO),
        "fees": sum((t.fees for t in closed), ZERO), "win_rate_pct": pct(Decimal(len(wins)), Decimal(len(nets))),
        "profit_factor": (won / lost).quantize(PCT) if lost else None,
        "average_win": won / len(wins) if wins else None, "average_loss": -lost / len(losses) if losses else None,
        "average_r_multiple": (sum(multiples, ZERO) / len(multiples)).quantize(PCT) if multiples else None,
    }


def performance(trades: list[Trade]) -> dict:
    """Statistics of the closed trades, overall and per strategy, with the win/loss streaks in closing order."""
    closed = sorted((t for t in trades if t.status == "CLOSED"), key=lambda t: (t.closed_at, t.id))
    longest = {TradeOutcome.WIN: 0, TradeOutcome.LOSS: 0}
    kind, run = None, 0
    for t in closed:
        kind, run = (t.outcome, run + 1) if t.outcome is kind else (t.outcome, 1)
        if kind in longest:
            longest[kind] = max(longest[kind], run)
    groups: dict[str | None, list[Trade]] = defaultdict(list)
    for t in closed:
        groups[t.strategy_id].append(t)
    return {
        **_stats(closed), "open_trades": sum(1 for t in trades if t.status == "OPEN"),
        "current_streak": {"outcome": kind.value if kind else None, "length": run},
        "longest_winning_streak": longest[TradeOutcome.WIN], "longest_losing_streak": longest[TradeOutcome.LOSS],
        "by_strategy": [{"strategy_id": s, **_stats(groups[s])} for s in sorted(groups, key=lambda s: s or "")],
    }
