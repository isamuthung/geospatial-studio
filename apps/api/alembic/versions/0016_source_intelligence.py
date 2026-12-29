"""Source intelligence — evidence-backed metadata suggestions.

Revision ID: 0016_source_intelligence
Revises: 0015_exports_unified
Create Date: 2026-07-15
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0016_source_intelligence"
down_revision: Union[str, Sequence[str], None] = "0015_exports_unified"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB()


def upgrade() -> None:
    op.create_table(
        "source_metadata_suggestions",
        sa.Column("id", UUID, primary_key=True, nullable=False),
        sa.Column(
            "source_id",
            UUID,
            sa.ForeignKey("catalog_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("field_path", sa.String(length=200), nullable=False),
        sa.Column("suggested_value", JSONB, nullable=True),
        sa.Column(
            "evidence",
            JSONB,
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("confidence", sa.Float(), nullable=True),
        sa.Column("model", sa.String(length=120), nullable=True),
        sa.Column("prompt_version", sa.String(length=64), nullable=True),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="suggested",
        ),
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
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "ix_source_metadata_suggestions_source_id",
        "source_metadata_suggestions",
        ["source_id"],
    )
    op.create_index(
        "ix_source_metadata_suggestions_field_path",
        "source_metadata_suggestions",
        ["field_path"],
    )
    op.create_index(
        "ix_source_metadata_suggestions_status",
        "source_metadata_suggestions",
        ["status"],
    )
    op.create_index(
        "ix_source_metadata_suggestions_source_status",
        "source_metadata_suggestions",
        ["source_id", "status"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_source_metadata_suggestions_source_status",
        table_name="source_metadata_suggestions",
    )
    op.drop_index(
        "ix_source_metadata_suggestions_status",
        table_name="source_metadata_suggestions",
    )
    op.drop_index(
        "ix_source_metadata_suggestions_field_path",
        table_name="source_metadata_suggestions",
    )
    op.drop_index(
        "ix_source_metadata_suggestions_source_id",
        table_name="source_metadata_suggestions",
    )
    op.drop_table("source_metadata_suggestions")
