"""Group workspace add-policy and per-tab editor ACL.

Revision ID: 0026_group_workspace_acl
Revises: 0025_group_invite_token
Create Date: 2026-09-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026_group_workspace_acl"
down_revision: Union[str, Sequence[str], None] = "0025_group_invite_token"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEFAULT_POLICY = (
    '{"allowAddTabs": true, "allowAddLayers": true, '
    '"allowAddMapBlocks": true, "allowAddSources": true}'
)


def upgrade() -> None:
    op.add_column(
        "groups",
        sa.Column(
            "workspace_policy",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(f"'{DEFAULT_POLICY}'::jsonb"),
        ),
    )
    op.create_table(
        "group_tab_acl",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("group_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("tab_id", sa.String(length=80), nullable=False),
        sa.Column(
            "editor_user_ids",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.UniqueConstraint("project_id", "tab_id", name="uq_group_tab_acl"),
    )


def downgrade() -> None:
    op.drop_table("group_tab_acl")
    op.drop_column("groups", "workspace_policy")
