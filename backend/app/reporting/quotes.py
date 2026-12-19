"""The latest archived session of each enabled instrument: last finalized close, session range and change.

These are archived bars of the market-data provider (delayed), not live ticks. The change is left out when there is no
earlier session, or when a split/bonus between the two sessions puts them on different price bases.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.enums import TradingStatus
from app.db.models import Candle, Instrument
from app.exchange.pricing import scale_changing_actions_between, session_date_of
from app.marketdata.service import load_calendar
from app.reporting.marks import archive_provider, archived_bars
from app.reporting.trades import pct


@dataclass(frozen=True)
class Quote:
    instrument_id: int
    symbol: str
    name: str | None
    last_price: Decimal | None
    as_of: datetime | None  # end of the last finalized bar
    session_date: date | None
    open: Decimal | None
    high: Decimal | None
    low: Decimal | None
    volume: int | None
    previous_close: Decimal | None
    change: Decimal | None
    change_pct: Decimal | None


@dataclass(frozen=True)
class QuoteBoard:
    provider: str
    timeframe: str
    generated_at: datetime
    market_open: bool  # by the exchange calendar
    quotes: list[Quote]


def quote_board(db: Session, settings: Settings, now: datetime) -> QuoteBoard:
    bars = archived_bars(settings, now)
    out = []
    for inst in db.scalars(select(Instrument).where(
            Instrument.trading_status == TradingStatus.ENABLED, Instrument.is_active).order_by(Instrument.symbol)):
        mine = (Candle.instrument_id == inst.id, *bars)
        last = db.execute(select(Candle.close, Candle.bar_end_ts, Candle.session_date).where(*mine)
                          .order_by(Candle.bar_start_ts.desc()).limit(1)).first()
        if last is None:
            out.append(Quote(inst.id, inst.symbol, inst.name, *[None] * 10))
            continue
        close, as_of, day = last
        session = (*mine, Candle.session_date == day)
        first_open = db.scalar(select(Candle.open).where(*session).order_by(Candle.bar_start_ts).limit(1))
        high, low, volume = db.execute(select(func.max(Candle.high), func.min(Candle.low), func.sum(Candle.volume)).where(*session)).one()
        previous = db.execute(select(Candle.close, Candle.session_date).where(*mine, Candle.session_date < day)
                              .order_by(Candle.bar_start_ts.desc()).limit(1)).first()
        if previous is not None and scale_changing_actions_between(db, inst.id, previous.session_date, day):
            previous = None
        change = close - previous.close if previous else None
        out.append(Quote(inst.id, inst.symbol, inst.name, close, as_of, day, first_open, high, low, int(volume),
                         previous.close if previous else None, change, pct(change, previous.close) if previous else None))
    session = load_calendar(db).session(session_date_of(now))
    return QuoteBoard(archive_provider(settings), settings.execution_candle_timeframe.value, now,
                      session is not None and session.open_ts <= now < session.close_ts, out)
