"""The caller's saved preferences. Risk limits are not here: see PUT /risk/settings."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.v1.deps import get_current_user, get_db
from app.db.models import User
from app.preferences import Preferences, get_preferences, save_preferences

router = APIRouter(prefix="/settings", tags=["settings"])


class PreferencesBody(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    display_name: str | None = Field(max_length=80)
    workspace_name: str | None = Field(max_length=80)
    number_format: Literal["INDIAN", "INTERNATIONAL"]
    default_order_type: Literal["MARKET", "LIMIT"]
    default_order_quantity: int | None = Field(gt=0, le=1_000_000_000)
    confirm_orders: bool
    notify_risk_alerts: bool
    notify_trade_updates: bool
    ai_narratives: bool

    @field_validator("display_name", "workspace_name")
    @classmethod
    def _blank_is_none(cls, v: str | None) -> str | None:
        return (v.strip() or None) if v is not None else None


@router.get("", response_model=PreferencesBody)
def read_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return get_preferences(db, user.id)


@router.put("", response_model=PreferencesBody)
def write_settings(body: PreferencesBody, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        saved = save_preferences(db, user.id, Preferences(**body.model_dump()))
        db.commit()
    except IntegrityError:  # two first saves at once
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Settings were saved by another request; reload and try again") from None
    return saved
