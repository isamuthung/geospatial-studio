"""Pending collaboration Group email invites.

Revision ID: 0023_group_invites
Revises: 0022_connections_group_catalog
Create Date: 2026-09-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0023_group_invites"
down_revision: Union[str, Sequence[str], None] = "0022_connections_group_catalog"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "group_invites",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("token", sa.String(64), nullable=False),
        sa.Column("invited_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "status",
            sa.String(20),
            nullable=False,
            server_default="pending",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invited_by"], ["users.id"], ondelete="SET NULL"),
        sa.UniqueConstraint("token", name="uq_group_invites_token"),
    )
    op.create_index("ix_group_invites_email", "group_invites", ["email"])
    op.create_index(
        "ix_group_invites_group_status",
        "group_invites",
        ["group_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("ix_group_invites_group_status", table_name="group_invites")
    op.drop_index("ix_group_invites_email", table_name="group_invites")
    op.drop_table("group_invites")
