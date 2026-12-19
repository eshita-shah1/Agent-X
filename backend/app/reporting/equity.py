"""The account's value at the close of each archived session, rebuilt from the cash ledger, the fills and the archive.

Cash and holdings are attributed to the *simulated* date of the event (fill: `price_as_of`; corporate-action
adjustment: ex-date; dividend: payment date), as `daily_pnl` does. Holdings are valued at that session's last archived
close. A session on which a held instrument has no archived close, or is on an unadjusted corporate-action basis, has no
equity: nothing is carried forward or interpolated. Sessions before the first fill are not reported.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.enums import AdjustmentStatus, OrderSide
from app.db.models import CashLedgerEntry, Candle, CorporateActionAdjustment, DividendCredit, Fill, VirtualAccount
from app.db.scoping import owned_select
from app.exchange.pricing import scale_changing_actions_between, session_date_of
from app.reporting.marks import archived_bars
from app.reporting.trades import ZERO, pct


@dataclass(frozen=True)
class EquityPoint:
    session_date: date
    cash: Decimal
    positions_value: Decimal | None
    equity: Decimal | None
    exposure_pct: Decimal | None
    drawdown_pct: Decimal | None  # from the highest known equity so far (the initial capital to begin with)
    unavailable_reason: str | None


def equity_curve(db: Session, settings: Settings, account: VirtualAccount, now: datetime) -> list[EquityPoint]:
    uid = account.user_id
    fills = {f.id: f for f in db.scalars(owned_select(Fill, uid).order_by(Fill.price_as_of, Fill.id))}
    if not fills:
        return []
    adjustments = {a.id: a for a in db.scalars(
        owned_select(CorporateActionAdjustment, uid).where(CorporateActionAdjustment.status == AdjustmentStatus.APPLIED))}
    payments = dict(db.execute(select(DividendCredit.id, DividendCredit.payment_date).where(DividendCredit.user_id == uid)).all())

    cash_by_day: dict[date, Decimal] = defaultdict(Decimal)
    for entry in db.scalars(owned_select(CashLedgerEntry, uid).where(CashLedgerEntry.account_id == account.id)):
        if entry.fill_id is not None:
            day = session_date_of(fills[entry.fill_id].price_as_of)
        elif entry.adjustment_id is not None:
            day = adjustments[entry.adjustment_id].ex_date
        else:
            day = payments[entry.dividend_credit_id]
        cash_by_day[day] += entry.amount

    # An ex-date adjustment applies before that day's fills.
    events = [(session_date_of(f.price_as_of), 1, f.price_as_of, f) for f in fills.values()]
    events += [(a.ex_date, 0, a.adjusted_at, a) for a in adjustments.values()]
    events.sort(key=lambda e: (e[0], e[1], e[2], e[3].id))
    first = min(session_date_of(f.price_as_of) for f in fills.values())

    traded = {f.instrument_id for f in fills.values()}
    bars = (Candle.instrument_id.in_(traded), Candle.session_date >= first, *archived_bars(settings, now))
    latest = (select(Candle.instrument_id, Candle.session_date, func.max(Candle.bar_start_ts).label("ts"))
              .where(*bars).group_by(Candle.instrument_id, Candle.session_date).subquery())
    closes = {(i, d): c for i, d, c in db.execute(
        select(Candle.instrument_id, Candle.session_date, Candle.close)
        .join(latest, (Candle.instrument_id == latest.c.instrument_id) & (Candle.bar_start_ts == latest.c.ts)).where(*bars))}
    sessions = sorted({d for _i, d in closes} | {e[0] for e in events if e[1] == 1})

    applied = {a.corporate_action_id for a in adjustments.values()}
    today = session_date_of(now)
    unadjusted = {i: [a.ex_date for a in scale_changing_actions_between(db, i, first, today) if a.id not in applied]
                  for i in traded}

    cash, peak = account.initial_capital, account.initial_capital
    quantity: dict[int, int] = defaultdict(int)
    opened: dict[int, date] = {}
    cash_days, out = sorted(cash_by_day), []
    for session in sessions:
        while cash_days and cash_days[0] <= session:
            cash += cash_by_day[cash_days.pop(0)]
        while events and events[0][0] <= session:
            day, kind, _at, row = events.pop(0)
            if kind == 0:
                quantity[row.instrument_id] = row.adjusted_quantity
            else:
                if quantity[row.instrument_id] == 0:
                    opened[row.instrument_id] = day
                quantity[row.instrument_id] += row.quantity if row.side is OrderSide.BUY else -row.quantity
        value, reason = ZERO, None
        for iid, held in quantity.items():
            if held == 0:
                continue
            if any(opened[iid] < ex <= session for ex in unadjusted[iid]):
                reason = f"CORPORATE_ACTION_UNADJUSTED_POSITION: instrument {iid}"
            elif (iid, session) not in closes:
                reason = f"NO_ARCHIVED_CLOSE: instrument {iid}"
            else:
                value += held * closes[iid, session]
                continue
            break
        if reason:
            out.append(EquityPoint(session, cash, None, None, None, None, reason))
            continue
        equity = cash + value
        peak = max(peak, equity)
        out.append(EquityPoint(session, cash, value, equity, pct(value, equity), pct(peak - equity, peak), None))
    return out
