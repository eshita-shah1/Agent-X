"""The user's display and order-ticket preferences (table user_settings). Never a trading limit."""

from __future__ import annotations

import uuid
from dataclasses import asdict, dataclass

from sqlalchemy.orm import Session

from app.db.models import AuditEvent, UserSettings
from app.db.scoping import owned_select


@dataclass(frozen=True)
class Preferences:
    """The defaults apply until the user saves."""

    display_name: str | None = None
    workspace_name: str | None = None
    number_format: str = "INDIAN"  # lakh/crore grouping; INTERNATIONAL groups by thousands
    default_order_type: str = "MARKET"
    default_order_quantity: int | None = None
    confirm_orders: bool = True
    notify_risk_alerts: bool = True
    notify_trade_updates: bool = True
    ai_narratives: bool = True  # False: no request of this user is ever sent to an LLM provider


def get_preferences(db: Session, user_id: uuid.UUID) -> Preferences:
    row = db.scalar(owned_select(UserSettings, user_id))
    return Preferences() if row is None else Preferences(**{f: getattr(row, f) for f in asdict(Preferences())})


def save_preferences(db: Session, user_id: uuid.UUID, new: Preferences) -> Preferences:
    row = db.scalar(owned_select(UserSettings, user_id).with_for_update())
    before = asdict(get_preferences(db, user_id))
    if row is None:
        db.add(UserSettings(user_id=user_id, **asdict(new)))
    else:
        for name, value in asdict(new).items():
            setattr(row, name, value)
    after = asdict(new)
    changed = {k: {"before": before[k], "after": after[k]} for k in after if before[k] != after[k]}
    if changed:
        db.add(AuditEvent(user_id=user_id, event_type="settings.saved", details=changed))
    db.flush()
    return new


def narratives_allowed(db: Session, user_id: uuid.UUID) -> bool:
    return get_preferences(db, user_id).ai_narratives
