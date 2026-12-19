"""Last archived closes, used for display when no execution-eligible price exists."""

from __future__ import annotations

import enum
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import Candle, DataProvider


class MarkKind(str, enum.Enum):
    EXECUTION_ELIGIBLE = "EXECUTION_ELIGIBLE"  # passed the execution-price gate: the price risk decisions use
    LAST_ARCHIVED_CLOSE = "LAST_ARCHIVED_CLOSE"  # display only


@dataclass(frozen=True)
class ArchivedClose:
    price: Decimal
    as_of: datetime
    session_date: date


def archive_provider(settings: Settings) -> str:
    """The provider whose bars the exchange fills from, or the ingestion provider when none is approved."""
    approved = settings.execution_approved_providers
    return approved[0] if len(approved) == 1 else settings.marketdata_provider


def archived_bars(settings: Settings, now: datetime):
    """Conditions selecting the finalized canonical bars of the archive known at `now`."""
    return (
        Candle.provider_id == select(DataProvider.id).where(DataProvider.code == archive_provider(settings)).scalar_subquery(),
        Candle.timeframe == settings.execution_candle_timeframe, Candle.is_canonical, Candle.is_final,
        Candle.bar_end_ts <= now, Candle.observed_at <= now,
    )


def last_closes(db: Session, settings: Settings, instrument_ids: Iterable[int], now: datetime) -> dict[int, ArchivedClose]:
    out = {}
    for iid in set(instrument_ids):
        row = db.execute(
            select(Candle.close, Candle.bar_end_ts, Candle.session_date)
            .where(Candle.instrument_id == iid, *archived_bars(settings, now))
            .order_by(Candle.bar_start_ts.desc()).limit(1)
        ).first()
        if row:
            out[iid] = ArchivedClose(*row)
    return out
