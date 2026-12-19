"""The account's current holdings and totals, valued at execution-eligible marks or else at the last archived close."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import Instrument, Position, VirtualAccount
from app.db.scoping import owned_select
from app.exchange.accounting import PositionState, unrealized_pnl
from app.exchange.portfolio import AccountValuation, unadjusted_action
from app.reporting.marks import MarkKind, last_closes
from app.reporting.trades import ZERO, OpenMark, pct


@dataclass(frozen=True)
class Holding:
    position_id: int
    instrument_id: int
    symbol: str
    name: str | None
    quantity: int
    avg_entry_price: Decimal
    cost_basis: Decimal
    stop_loss_price: Decimal | None
    take_profit_price: Decimal | None
    opened_at: datetime | None
    mark_price: Decimal | None
    mark_kind: MarkKind | None
    mark_as_of: datetime | None
    mark_note: str | None  # why no execution-eligible mark exists
    market_value: Decimal | None
    unrealized_pnl: Decimal | None
    unrealized_pct: Decimal | None
    allocation_pct: Decimal | None


@dataclass(frozen=True)
class PortfolioSummary:
    currency: str
    initial_capital: Decimal
    cash_balance: Decimal
    reserved_cash: Decimal
    available_cash: Decimal
    positions_value: Decimal | None
    equity: Decimal | None
    gross_exposure: Decimal | None
    valuation_basis: MarkKind | None  # None: some holding cannot be valued at all
    valued_as_of: datetime | None  # the oldest mark used
    cost_basis: Decimal
    realized_pnl: Decimal  # gross of fees
    fees_paid: Decimal
    unrealized_pnl: Decimal | None
    total_pnl: Decimal | None  # equity - initial capital: fees and dividends included
    total_return_pct: Decimal | None
    holdings: list[Holding]

    def open_marks(self) -> dict[int, OpenMark]:
        return {h.instrument_id: OpenMark(h.unrealized_pnl, h.mark_price, h.mark_kind.value if h.mark_kind else None)
                for h in self.holdings}


def portfolio_summary(db: Session, settings: Settings, account: VirtualAccount, v: AccountValuation, now: datetime) -> PortfolioSummary:
    closes = last_closes(db, settings, [p.position.instrument_id for p in v.positions if p.mark is None], now)
    instruments = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_([p.position.instrument_id for p in v.positions])))}
    marked = []
    for pv in v.positions:
        pos, check = pv.position, pv.price_check
        if pv.mark is not None:
            marked.append((pos, pv.mark, MarkKind.EXECUTION_ELIGIBLE, check.quote.as_of, None))
            continue
        note = f"{check.rejection.value if check.rejection else 'UNAVAILABLE'}: {check.detail}"
        close = closes.get(pos.instrument_id)
        # After an unadjusted split the close is on another price basis than the position: no value at all.
        if close is None or unadjusted_action(db, pos, close.session_date) is not None:
            marked.append((pos, None, None, None, note))
        else:
            marked.append((pos, close.price, MarkKind.LAST_ARCHIVED_CLOSE, close.as_of, note))

    complete = all(mark is not None for _p, mark, *_ in marked)
    value = sum((p.quantity * m for p, m, *_ in marked), ZERO) if complete else None
    equity = v.cash_balance + value if value is not None else None
    if not complete:
        basis = None
    elif any(kind is MarkKind.LAST_ARCHIVED_CLOSE for _p, _m, kind, *_ in marked):
        basis = MarkKind.LAST_ARCHIVED_CLOSE
    else:
        basis = MarkKind.EXECUTION_ELIGIBLE

    holdings = []
    for pos, mark, kind, as_of, note in marked:
        cost = pos.quantity * pos.avg_entry_price
        pnl = unrealized_pnl(PositionState(pos.quantity, pos.avg_entry_price, pos.realized_pnl), mark) if mark is not None else None
        inst = instruments[pos.instrument_id]
        holdings.append(Holding(
            pos.id, pos.instrument_id, inst.symbol, inst.name, pos.quantity, pos.avg_entry_price, cost, pos.stop_loss_price,
            pos.take_profit_price, pos.opened_at, mark, kind, as_of, note,
            pos.quantity * mark if mark is not None else None, pnl, pct(pnl, cost) if pnl is not None else None,
            pct(pos.quantity * mark, equity) if mark is not None else None,
        ))
    every = list(db.scalars(owned_select(Position, account.user_id)))
    total = equity - account.initial_capital if equity is not None else None
    return PortfolioSummary(
        currency=account.currency, initial_capital=account.initial_capital, cash_balance=v.cash_balance,
        reserved_cash=v.reserved_cash, available_cash=v.available_cash, positions_value=value, equity=equity,
        # v.reserved_cash is held by open BUY orders only: what the risk engine adds to its own gross exposure
        gross_exposure=value + v.reserved_cash if value is not None else None,
        valuation_basis=basis, valued_as_of=min((a for *_, a, _n in marked if a), default=None),
        cost_basis=sum((h.cost_basis for h in holdings), ZERO), realized_pnl=sum((p.realized_pnl for p in every), ZERO),
        fees_paid=sum((p.fees_paid for p in every), ZERO),
        unrealized_pnl=sum((h.unrealized_pnl for h in holdings), ZERO) if complete else None,
        total_pnl=total, total_return_pct=pct(total, account.initial_capital) if total is not None else None, holdings=holdings,
    )
