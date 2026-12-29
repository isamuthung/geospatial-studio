"""Finance ledger, cash snapshots, budgets, settings; billing_tag_since."""

from typing import Sequence, Union
import json
import uuid

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011_finance"
down_revision: Union[str, Sequence[str], None] = "0010_workflow_project_cascade"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_SETTINGS = {
    "currency": "USD",
    "categories": [
        {"key": "payroll", "label": "Payroll", "color": "#6366f1"},
        {"key": "hosting", "label": "Hosting", "color": "#0ea5e9"},
        {"key": "marketing", "label": "Marketing", "color": "#f59e0b"},
        {"key": "software", "label": "Software", "color": "#10b981"},
        {"key": "support", "label": "Support", "color": "#8b5cf6"},
        {"key": "legal", "label": "Legal", "color": "#64748b"},
        {"key": "other", "label": "Other", "color": "#a1a1aa"},
    ],
}

SETTINGS_ID = uuid.UUID("00000000-0000-4000-8000-0000000000f1")


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("billing_tag_since", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        sa.text(
            "UPDATE users SET billing_tag_since = created_at "
            "WHERE billing_tag_since IS NULL"
        )
    )

    op.create_table(
        "finance_settings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "document",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    op.create_table(
        "finance_entries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("kind", sa.String(length=32), nullable=False, server_default="expense"),
        sa.Column("amount_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="USD"),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("vendor", sa.String(length=255), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(length=32), nullable=False, server_default="manual"),
        sa.Column("external_id", sa.String(length=255), nullable=True),
        sa.Column("meta", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('expense','revenue')",
            name="ck_finance_entries_kind",
        ),
        sa.CheckConstraint(
            "source IN ('manual','import','stripe','other')",
            name="ck_finance_entries_source",
        ),
        sa.CheckConstraint("amount_cents >= 0", name="ck_finance_entries_amount"),
    )
    op.create_index("ix_finance_entries_occurred_at", "finance_entries", ["occurred_at"])
    op.create_index("ix_finance_entries_kind", "finance_entries", ["kind"])
    op.create_index("ix_finance_entries_category", "finance_entries", ["category"])
    op.create_index(
        "uq_finance_entries_source_external",
        "finance_entries",
        ["source", "external_id"],
        unique=True,
        postgresql_where=sa.text("external_id IS NOT NULL"),
    )

    op.create_table(
        "finance_cash_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("balance_cents", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="USD"),
        sa.Column("as_of", sa.DateTime(timezone=True), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_finance_cash_snapshots_as_of", "finance_cash_snapshots", ["as_of"]
    )

    op.create_table(
        "finance_budgets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("period_ym", sa.String(length=7), nullable=False),
        sa.Column("amount_cents", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.UniqueConstraint(
            "category", "period_ym", name="uq_finance_budgets_category_period"
        ),
        sa.CheckConstraint("amount_cents >= 0", name="ck_finance_budgets_amount"),
    )
    op.create_index("ix_finance_budgets_period_ym", "finance_budgets", ["period_ym"])

    conn = op.get_bind()
    conn.execute(
        sa.text(
            "INSERT INTO finance_settings (id, document) VALUES (:id, CAST(:doc AS jsonb))"
        ),
        {"id": str(SETTINGS_ID), "doc": json.dumps(DEFAULT_SETTINGS)},
    )


def downgrade() -> None:
    op.drop_index("ix_finance_budgets_period_ym", table_name="finance_budgets")
    op.drop_table("finance_budgets")
    op.drop_index("ix_finance_cash_snapshots_as_of", table_name="finance_cash_snapshots")
    op.drop_table("finance_cash_snapshots")
    op.drop_index("uq_finance_entries_source_external", table_name="finance_entries")
    op.drop_index("ix_finance_entries_category", table_name="finance_entries")
    op.drop_index("ix_finance_entries_kind", table_name="finance_entries")
    op.drop_index("ix_finance_entries_occurred_at", table_name="finance_entries")
    op.drop_table("finance_entries")
    op.drop_table("finance_settings")
    op.drop_column("users", "billing_tag_since")
