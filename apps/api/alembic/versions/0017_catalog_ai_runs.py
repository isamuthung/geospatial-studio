"""Catalog AI extraction runs and reviewable suggestions.

Revision ID: 0017_catalog_ai_runs
Revises: 0016_source_intelligence
Create Date: 2026-07-15
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017_catalog_ai_runs"
down_revision: Union[str, Sequence[str], None] = "0016_source_intelligence"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB()


def upgrade() -> None:
    op.create_table(
        "catalog_ai_runs",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column(
            "actor_id",
            UUID,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "source_id",
            UUID,
            sa.ForeignKey("catalog_sources.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("stage", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="ready"),
        sa.Column("provider", sa.String(length=32), nullable=False),
        sa.Column("model", sa.String(length=120), nullable=False),
        sa.Column("prompt_version", sa.String(length=64), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("raw_snapshot", sa.Text(), nullable=False),
        sa.Column("input_meta", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("response_meta", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_catalog_ai_runs_actor_id", "catalog_ai_runs", ["actor_id"])
    op.create_index("ix_catalog_ai_runs_source_id", "catalog_ai_runs", ["source_id"])
    op.create_index(
        "ix_catalog_ai_runs_source_stage",
        "catalog_ai_runs",
        ["source_id", "stage"],
    )

    op.create_table(
        "catalog_ai_suggestions",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column(
            "run_id",
            UUID,
            sa.ForeignKey("catalog_ai_runs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("field_path", sa.String(length=240), nullable=False),
        sa.Column("suggested_value", JSONB, nullable=True),
        sa.Column("confidence", sa.Float(), nullable=False),
        sa.Column("evidence", JSONB, nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="suggested"),
        sa.Column(
            "reviewed_by",
            UUID,
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "ix_catalog_ai_suggestions_run_id",
        "catalog_ai_suggestions",
        ["run_id"],
    )
    op.create_index(
        "ix_catalog_ai_suggestions_run_status",
        "catalog_ai_suggestions",
        ["run_id", "status"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_catalog_ai_suggestions_run_status",
        table_name="catalog_ai_suggestions",
    )
    op.drop_index(
        "ix_catalog_ai_suggestions_run_id",
        table_name="catalog_ai_suggestions",
    )
    op.drop_table("catalog_ai_suggestions")
    op.drop_index("ix_catalog_ai_runs_source_stage", table_name="catalog_ai_runs")
    op.drop_index("ix_catalog_ai_runs_source_id", table_name="catalog_ai_runs")
    op.drop_index("ix_catalog_ai_runs_actor_id", table_name="catalog_ai_runs")
    op.drop_table("catalog_ai_runs")
