import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Index,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import INET, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, UserOwnedMixin


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    # Stored normalised (lower-case, trimmed); uniqueness is enforced on that value.
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    # Migration 0008: operators may apply corporate-action adjustments and dividend credits system-wide. Set only by
    # the server-side CLI (`python -m app.ops.cli set-operator`), never through the API.
    is_operator: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    # Migration 0014: access tokens issued at or before this instant are refused (logout ends every session).
    sessions_revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class VirtualAccount(UserOwnedMixin, Base):
    """One paper-trading account per user. Balances and margin arrive with the Mock Exchange (Phase 4)."""

    __tablename__ = "virtual_accounts"
    __table_args__ = (
        CheckConstraint("initial_capital > 0", name="initial_capital_positive"),
        UniqueConstraint("user_id", name="uq_virtual_accounts_user_id"),  # one account per user
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    initial_capital: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class UserSettings(UserOwnedMixin, Base):
    """Display and order-ticket preferences (migration 0015). Never a trading limit: risk limits live in
    `risk_settings`, costs in the operator's cost schedule, capital in `virtual_accounts`. No row exists until the user
    saves; until then the API reports the defaults of `app.preferences`."""

    __tablename__ = "user_settings"
    __table_args__ = (
        UniqueConstraint("user_id", name="uq_user_settings_user_id"),
        CheckConstraint("number_format IN ('INDIAN', 'INTERNATIONAL')", name="number_format_known"),
        CheckConstraint("default_order_type IN ('MARKET', 'LIMIT')", name="default_order_type_known"),
        CheckConstraint("default_order_quantity IS NULL OR default_order_quantity > 0", name="default_order_quantity_positive"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    display_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    workspace_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    number_format: Mapped[str] = mapped_column(String(16), nullable=False)
    default_order_type: Mapped[str] = mapped_column(String(16), nullable=False)
    default_order_quantity: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    confirm_orders: Mapped[bool] = mapped_column(Boolean, nullable=False)
    notify_risk_alerts: Mapped[bool] = mapped_column(Boolean, nullable=False)
    notify_trade_updates: Mapped[bool] = mapped_column(Boolean, nullable=False)
    ai_narratives: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class AuditEvent(Base):
    """Append-only record of security- and account-relevant events.

    user_id is nullable because failed logins for unknown emails have no user. It is not a
    UserOwnedMixin table: rows are written by the system and are not user-queryable data.
    """

    __tablename__ = "audit_events"
    __table_args__ = (
        # Migration 0014: the login-lockout count (failed logins per email within a window) without a table scan.
        Index("ix_audit_events_login_failed_email", text("(details ->> 'email')"), "created_at",
              postgresql_where=text("event_type = 'auth.login_failed'")),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    client_ip: Mapped[str | None] = mapped_column(INET, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
