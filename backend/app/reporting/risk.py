"""How much of each hard limit is in use, and what needs the user's attention.

The limits and their enforcement belong to app.risk; this module only compares them with the current valuation.
`APPROACHING_AT_PCT` is a display threshold: crossing it blocks nothing.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.enums import RiskOutcome
from app.db.models import Instrument, ProtectiveExitRequirement, RiskDecision
from app.db.scoping import owned_select
from app.reporting.portfolio import PortfolioSummary
from app.reporting.trades import ZERO, pct
from app.risk.engine import UserRiskLimits
from app.risk.service import RiskStatus

APPROACHING_AT_PCT = Decimal(80)


@dataclass(frozen=True)
class Utilisation:
    limit: str  # the risk_settings column
    used_pct: Decimal | None
    limit_pct: Decimal
    utilisation_pct: Decimal | None
    status: str  # OK | APPROACHING | BREACHED | UNKNOWN


@dataclass(frozen=True)
class RiskAlert:
    id: str
    severity: str  # CRITICAL | WARNING | INFO
    kind: str
    message: str
    at: datetime | None
    instrument_id: int | None = None
    symbol: str | None = None


def _usage(name: str, used: Decimal | None, limit: Decimal) -> Utilisation:
    if used is None:
        return Utilisation(name, None, limit, None, "UNKNOWN")
    share = pct(max(used, ZERO), limit)
    state = "BREACHED" if share >= 100 else "APPROACHING" if share >= APPROACHING_AT_PCT else "OK"
    return Utilisation(name, used, limit, share, state)


def drop_pct(reference: Decimal | None, equity: Decimal | None) -> Decimal | None:
    return pct(reference - equity, reference) if reference and equity is not None else None


def utilisation(limits: UserRiskLimits | None, s: PortfolioSummary, status: RiskStatus) -> list[Utilisation]:
    if limits is None:
        return []
    largest = None
    if s.equity:
        largest = max((h.allocation_pct for h in s.holdings if h.allocation_pct is not None), default=ZERO)
    return [
        _usage("max_daily_loss_pct", drop_pct(status.state.day_start_equity, s.equity), limits.max_daily_loss_pct),
        _usage("max_drawdown_pct", drop_pct(status.state.peak_equity, s.equity), limits.max_drawdown_pct),
        _usage("max_portfolio_exposure_pct", pct(s.gross_exposure, s.equity) if s.equity else None, limits.max_portfolio_exposure_pct),
        _usage("max_position_allocation_pct", largest, limits.max_position_allocation_pct),
    ]


def alerts(db: Session, user_id, status: RiskStatus, usage: list[Utilisation], limit: int = 50) -> list[RiskAlert]:
    """Current conditions first, then the refusals and reductions the risk engine recorded, newest first."""
    symbols = dict(db.execute(select(Instrument.id, Instrument.symbol)).all())
    now_alerts = []
    for b in status.breaches:
        code = b.split(":")[0]
        if code == "EQUITY_UNDETERMINED":
            now_alerts.append(RiskAlert(f"now:{code}", "INFO", code,
                                        "No execution-eligible price for every holding: new entries are blocked until fresh data arrives.", None))
        elif code == "KILL_SWITCH_ENGAGED":
            now_alerts.append(RiskAlert(f"now:{code}", "CRITICAL", code,
                                        f"Kill switch engaged: {status.state.kill_switch_reason}", status.state.kill_switch_changed_at))
        else:
            now_alerts.append(RiskAlert(f"now:{code}", "WARNING" if code == "RISK_SETTINGS_NOT_CONFIGURED" else "CRITICAL", code, b, None))
    now_alerts += [
        RiskAlert(f"now:APPROACHING:{u.limit}", "WARNING", "LIMIT_APPROACHING",
                  f"{u.limit}: {u.used_pct}% used of the {u.limit_pct}% limit", None)
        for u in usage if u.status == "APPROACHING"
    ]
    for r in db.scalars(owned_select(ProtectiveExitRequirement, user_id).where(ProtectiveExitRequirement.status == "OPEN")):
        now_alerts.append(RiskAlert(f"exit:{r.id}", "CRITICAL", "PROTECTIVE_EXIT_UNRESOLVED",
                                    f"Stop-loss/target could not be evaluated: {r.detail}", r.detected_at, r.instrument_id,
                                    symbols.get(r.instrument_id)))
    past = db.scalars(owned_select(RiskDecision, user_id).where(RiskDecision.outcome != RiskOutcome.APPROVED)
                      .order_by(RiskDecision.evaluated_at.desc(), RiskDecision.id.desc()).limit(limit))
    return now_alerts + [
        RiskAlert(f"decision:{d.id}", "WARNING" if d.outcome is RiskOutcome.REJECTED else "INFO", f"ORDER_{d.outcome.value}",
                  "; ".join(d.reasons), d.evaluated_at, d.instrument_id, symbols.get(d.instrument_id))
        for d in past
    ]
