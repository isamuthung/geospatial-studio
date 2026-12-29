"""Group Design-tab version history.

Revision ID: 0027_design_revisions
Revises: 0026_group_workspace_acl
Create Date: 2026-09-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0027_design_revisions"
down_revision: Union[str, Sequence[str], None] = "0026_group_workspace_acl"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "project_design_revisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tab_id", sa.String(length=80), nullable=False),
        sa.Column("format", sa.String(length=32), nullable=False, server_default="docs"),
        sa.Column("document", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("content_hash", sa.String(length=64), nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
    )
    op.create_index(
        "ix_project_design_revisions_project_id",
        "project_design_revisions",
        ["project_id"],
    )
    op.create_index(
        "ix_project_design_revisions_tab_id",
        "project_design_revisions",
        ["tab_id"],
    )
    op.create_index(
        "ix_project_design_revisions_project_tab_created",
        "project_design_revisions",
        ["project_id", "tab_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_project_design_revisions_project_tab_created",
        table_name="project_design_revisions",
    )
    op.drop_index(
        "ix_project_design_revisions_tab_id",
        table_name="project_design_revisions",
    )
    op.drop_index(
        "ix_project_design_revisions_project_id",
        table_name="project_design_revisions",
    )
    op.drop_table("project_design_revisions")
