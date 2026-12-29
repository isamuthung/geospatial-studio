"""Plug-in catalog.

Revision ID: 0033_plugins
Revises: 0032_project_analysis_srid

The stub row is seed data. Platform code lists whatever is in this table.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0033_plugins"
down_revision: Union[str, Sequence[str], None] = "0032_project_analysis_srid"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "plugins",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("slug", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("default_base_url", sa.String(length=500), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_plugins_slug", "plugins", ["slug"], unique=True)
    op.execute(
        sa.text(
            """
            INSERT INTO plugins (id, slug, name, description, default_base_url)
            VALUES (
              '6f1c0b2e-7a41-4c0e-9b3a-0c5e8f2a1d10',
              'wildfire-parcel-risk',
              'Wildfire Parcel Risk',
              'Scores each parcel for loss if wildfire reaches it, and returns layers plus a report.',
              'http://localhost:8100'
            )
            """
        )
    )


def downgrade() -> None:
    op.drop_index("ix_plugins_slug", table_name="plugins")
    op.drop_table("plugins")
