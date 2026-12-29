"""Per-user plug-in connections. Secrets are stored encrypted.

Revision ID: 0034_user_plugin_connections
Revises: 0033_plugins
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0034_user_plugin_connections"
down_revision: Union[str, Sequence[str], None] = "0033_plugins"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "user_plugin_connections",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plugin_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("base_url", sa.String(length=500), nullable=False),
        sa.Column("secret_encrypted", sa.Text(), nullable=False),
        sa.Column("manifest_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("manifest_fetched_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("contract_version", sa.String(length=32), nullable=True),
        sa.Column("plugin_version", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("status_message", sa.Text(), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plugin_id"], ["plugins.id"], ondelete="CASCADE"),
        sa.CheckConstraint(
            "status IN ('connected', 'unreachable', 'auth_failed', 'incompatible')",
            name="ck_user_plugin_connection_status",
        ),
        sa.UniqueConstraint("user_id", "plugin_id", name="uq_user_plugin_connection"),
    )
    op.create_index(
        "ix_user_plugin_connections_user_id",
        "user_plugin_connections",
        ["user_id"],
    )
    op.create_index(
        "ix_user_plugin_connections_plugin_id",
        "user_plugin_connections",
        ["plugin_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_user_plugin_connections_plugin_id", table_name="user_plugin_connections")
    op.drop_index("ix_user_plugin_connections_user_id", table_name="user_plugin_connections")
    op.drop_table("user_plugin_connections")
