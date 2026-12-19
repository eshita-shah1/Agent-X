"""Read-only reports for the user interface: holdings, trade history, equity curve, limit utilisation and quotes.

Every figure is computed here from stored records, so the frontend only displays it. Identity comes from the
authenticated user. The portfolio routes release the account lock without saving anything; /risk/overview refreshes the
risk references (peak and day-start equity) exactly as GET /risk/state does.
"""

from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user, get_db, get_settings_dep
from app.api.v1.trading import get_clock, get_trading
from app.api.v1.trading_schemas import FillResponse, RiskSettingsResponse
from app.core.clock import Clock
from app.core.config import Settings
from app.db.models import Fill, User
from app.db.scoping import owned_select
from app.exchange.portfolio import daily_pnl
from app.exchange.pricing import session_date_of
from app.exchange.service import lock_account
from app.orders.service import TradingContext
from app.reporting.equity import EquityPoint, equity_curve
from app.reporting.marks import MarkKind
from app.reporting.portfolio import PortfolioSummary, portfolio_summary
from app.reporting.quotes import QuoteBoard, quote_board
from app.reporting.risk import APPROACHING_AT_PCT, RiskAlert, Utilisation, alerts, drop_pct, utilisation
from app.reporting.trades import Trade, pct, performance, trade_history

router = APIRouter(tags=["reports"])


class EquityCurveResponse(BaseModel):
    currency: str
    initial_capital: Decimal
    points: list[EquityPoint]  # empty until the first fill


class TradePage(BaseModel):
    items: list[Trade]
    count: int  # matching the filters
    open_count: int
    closed_count: int
    limit: int
    offset: int


class TradeDetail(BaseModel):
    trade: Trade
    fills: list[FillResponse]


class StrategyPerformance(BaseModel):
    strategy_id: str | None = None
    closed_trades: int
    winning_trades: int
    losing_trades: int
    unknown_trades: int
    net_pnl: Decimal
    fees: Decimal
    win_rate_pct: Decimal | None
    profit_factor: Decimal | None
    average_win: Decimal | None
    average_loss: Decimal | None
    average_r_multiple: Decimal | None


class Streak(BaseModel):
    outcome: str | None
    length: int


class PerformanceResponse(StrategyPerformance):
    open_trades: int
    current_streak: Streak
    longest_winning_streak: int
    longest_losing_streak: int
    by_strategy: list[StrategyPerformance]


class RiskOverviewResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    limits: RiskSettingsResponse | None
    utilisation: list[Utilisation]
    approaching_at_pct: Decimal
    valuation_basis: MarkKind | None  # LAST_ARCHIVED_CLOSE: for display; the risk engine refuses entries meanwhile
    valued_as_of: datetime | None
    equity: Decimal | None
    gross_exposure: Decimal | None
    exposure_pct: Decimal | None
    available_cash: Decimal
    peak_equity: Decimal | None
    drawdown_pct: Decimal | None
    day_session_date: date | None
    day_start_equity: Decimal | None
    day_change: Decimal | None  # equity - day-start equity
    session_realized_pnl: Decimal  # net of fees, today's simulated session
    last_equity: Decimal | None  # last value the risk engine determined
    last_equity_at: datetime | None
    kill_switch_engaged: bool
    kill_switch_reason: str | None
    kill_switch_changed_at: datetime | None
    entries_blocked_by: list[str]
    alerts: list[RiskAlert]


def _summary(ctx: TradingContext, settings: Settings, user: User) -> PortfolioSummary:
    account = lock_account(ctx.db, user.id)
    return portfolio_summary(ctx.db, settings, account, ctx.portfolio.valuation(account), ctx.clock())


def _trades(ctx: TradingContext, settings: Settings, user: User) -> list[Trade]:
    return trade_history(ctx.db, user.id, _summary(ctx, settings, user).open_marks())


@router.get("/portfolio/summary", response_model=PortfolioSummary)
def get_portfolio_summary(user: User = Depends(get_current_user), ctx: TradingContext = Depends(get_trading),
                          settings: Settings = Depends(get_settings_dep)):
    out = _summary(ctx, settings, user)
    ctx.db.rollback()
    return out


@router.get("/portfolio/equity-curve", response_model=EquityCurveResponse)
def get_equity_curve(user: User = Depends(get_current_user), ctx: TradingContext = Depends(get_trading),
                     settings: Settings = Depends(get_settings_dep)):
    account = lock_account(ctx.db, user.id)
    out = EquityCurveResponse(currency=account.currency, initial_capital=account.initial_capital,
                              points=equity_curve(ctx.db, settings, account, ctx.clock()))
    ctx.db.rollback()
    return out


@router.get("/portfolio/trades", response_model=TradePage)
def get_trades(
    status_filter: Literal["OPEN", "CLOSED"] | None = Query(default=None, alias="status"),
    instrument_id: int | None = None,
    date_from: date | None = Query(default=None, description="exchange-local date the trade was opened, inclusive"),
    date_to: date | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user), ctx: TradingContext = Depends(get_trading),
    settings: Settings = Depends(get_settings_dep),
):
    trades = [
        t for t in _trades(ctx, settings, user)
        if (instrument_id is None or t.instrument_id == instrument_id)
        and (date_from is None or session_date_of(t.opened_at) >= date_from)
        and (date_to is None or session_date_of(t.opened_at) <= date_to)
    ]
    ctx.db.rollback()
    opened = sum(1 for t in trades if t.status == "OPEN")
    shown = [t for t in trades if status_filter is None or t.status == status_filter]
    return TradePage(items=shown[offset:offset + limit], count=len(shown), open_count=opened,
                     closed_count=len(trades) - opened, limit=limit, offset=offset)


@router.get("/portfolio/trades/{trade_id}", response_model=TradeDetail)
def get_trade(trade_id: int, user: User = Depends(get_current_user), ctx: TradingContext = Depends(get_trading),
              settings: Settings = Depends(get_settings_dep)):
    trade = next((t for t in _trades(ctx, settings, user) if t.id == trade_id), None)
    if trade is None:
        ctx.db.rollback()
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Trade not found")
    fills = ctx.db.scalars(owned_select(Fill, user.id).where(Fill.id.in_(trade.fill_ids)).order_by(Fill.price_as_of, Fill.id))
    out = TradeDetail(trade=trade, fills=[FillResponse.model_validate(f) for f in fills])
    ctx.db.rollback()
    return out


@router.get("/portfolio/performance", response_model=PerformanceResponse)
def get_performance(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return performance(trade_history(db, user.id))


@router.get("/risk/overview", response_model=RiskOverviewResponse)
def get_risk_overview(user: User = Depends(get_current_user), ctx: TradingContext = Depends(get_trading),
                      settings: Settings = Depends(get_settings_dep)):
    account = lock_account(ctx.db, user.id)
    state_status = ctx.risk.refresh(account)
    summary = portfolio_summary(ctx.db, settings, account, ctx.portfolio.valuation(account), ctx.clock())
    usage = utilisation(ctx.risk.limits(user.id), summary, state_status)
    st, equity = state_status.state, summary.equity
    saved = ctx.risk.get_settings(user.id)
    out = RiskOverviewResponse(
        limits=RiskSettingsResponse.model_validate(saved) if saved else None, utilisation=usage,
        approaching_at_pct=APPROACHING_AT_PCT, valuation_basis=summary.valuation_basis, valued_as_of=summary.valued_as_of,
        equity=equity, gross_exposure=summary.gross_exposure,
        exposure_pct=pct(summary.gross_exposure, equity) if equity else None,
        available_cash=summary.available_cash, peak_equity=st.peak_equity, drawdown_pct=drop_pct(st.peak_equity, equity),
        day_session_date=st.day_session_date, day_start_equity=st.day_start_equity,
        day_change=equity - st.day_start_equity if equity is not None and st.day_start_equity is not None else None,
        session_realized_pnl=daily_pnl(ctx.db, user.id, session_date_of(ctx.clock())).net_realized_pnl,
        last_equity=st.last_equity, last_equity_at=st.last_equity_at, kill_switch_engaged=st.kill_switch_engaged,
        kill_switch_reason=st.kill_switch_reason, kill_switch_changed_at=st.kill_switch_changed_at,
        entries_blocked_by=state_status.breaches, alerts=alerts(ctx.db, user.id, state_status, usage),
    )
    ctx.db.commit()
    return out


@router.get("/market/quotes", response_model=QuoteBoard)
def get_quotes(_: User = Depends(get_current_user), db: Session = Depends(get_db),
               settings: Settings = Depends(get_settings_dep), clock: Clock = Depends(get_clock)):
    """Last archived close, session range and change of every enabled instrument."""
    return quote_board(db, settings, clock())
