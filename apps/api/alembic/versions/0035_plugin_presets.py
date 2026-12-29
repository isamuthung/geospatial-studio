"""Named plug-in presets and one autosave row per user, project, and plug-in.

Revision ID: 0035_plugin_presets
Revises: 0034_user_plugin_connections
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035_plugin_presets"
down_revision: Union[str, Sequence[str], None] = "0034_user_plugin_connections"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "plugin_presets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("plugin_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("config_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("is_autosave", sa.Boolean(), nullable=False, server_default=sa.text("false")),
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
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plugin_id"], ["plugins.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
    )
    op.create_index("ix_plugin_presets_project_id", "plugin_presets", ["project_id"])
    op.create_index("ix_plugin_presets_plugin_id", "plugin_presets", ["plugin_id"])
    op.create_index("ix_plugin_presets_user_id", "plugin_presets", ["user_id"])
    op.create_index(
        "uq_plugin_preset_autosave",
        "plugin_presets",
        ["user_id", "project_id", "plugin_id"],
        unique=True,
        postgresql_where=sa.text("is_autosave"),
    )
    op.create_index(
        "uq_plugin_preset_name",
        "plugin_presets",
        ["user_id", "project_id", "plugin_id", "name"],
        unique=True,
        postgresql_where=sa.text("NOT is_autosave"),
    )


def downgrade() -> None:
    op.drop_index("uq_plugin_preset_name", table_name="plugin_presets")
    op.drop_index("uq_plugin_preset_autosave", table_name="plugin_presets")
    op.drop_index("ix_plugin_presets_user_id", table_name="plugin_presets")
    op.drop_index("ix_plugin_presets_plugin_id", table_name="plugin_presets")
    op.drop_index("ix_plugin_presets_project_id", table_name="plugin_presets")
    op.drop_table("plugin_presets")
