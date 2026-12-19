"""user settings (frontend integration)

Additive: one new user-owned table, user_settings, holding display and order-ticket preferences. It stores no trading
limit: risk limits stay in risk_settings, costs in the operator's cost schedule, capital in virtual_accounts. No existing
row changes. Downgrade drops the table (preferences only; no trading or accounting data).

Revision ID: 0015
Revises: 0014
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user_settings",
        sa.Column("id", sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column("display_name", sa.String(80), nullable=True),
        sa.Column("workspace_name", sa.String(80), nullable=True),
        sa.Column("number_format", sa.String(16), nullable=False),
        sa.Column("default_order_type", sa.String(16), nullable=False),
        sa.Column("default_order_quantity", sa.BigInteger(), nullable=True),
        sa.Column("confirm_orders", sa.Boolean(), nullable=False),
        sa.Column("notify_risk_alerts", sa.Boolean(), nullable=False),
        sa.Column("notify_trade_updates", sa.Boolean(), nullable=False),
        sa.Column("ai_narratives", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.CheckConstraint("number_format IN ('INDIAN', 'INTERNATIONAL')", name=op.f("ck_user_settings_number_format_known")),
        sa.CheckConstraint("default_order_type IN ('MARKET', 'LIMIT')", name=op.f("ck_user_settings_default_order_type_known")),
        sa.CheckConstraint("default_order_quantity IS NULL OR default_order_quantity > 0",
                           name=op.f("ck_user_settings_default_order_quantity_positive")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_user_settings_user_id_users"), ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_settings")),
        sa.UniqueConstraint("user_id", name="uq_user_settings_user_id"),
    )
    op.create_index(op.f("ix_user_settings_user_id"), "user_settings", ["user_id"])


def downgrade() -> None:
    op.drop_index(op.f("ix_user_settings_user_id"), table_name="user_settings")
    op.drop_table("user_settings")
