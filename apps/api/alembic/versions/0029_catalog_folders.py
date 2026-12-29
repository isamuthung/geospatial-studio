"""Catalog geospatial folders (nested, three scopes).

Revision ID: 0029_catalog_folders
Revises: 0028_usage_events
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0029_catalog_folders"
down_revision: Union[str, Sequence[str], None] = "0028_usage_events"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "catalog_folders",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("parent_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("scope", sa.String(length=16), nullable=False),
        sa.Column("owner_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("group_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["parent_id"], ["catalog_folders.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], ondelete="SET NULL"),
        sa.CheckConstraint(
            "scope IN ('public', 'private', 'group')",
            name="catalog_folders_scope_check",
        ),
        sa.CheckConstraint(
            """
            (scope = 'public' AND owner_id IS NULL AND group_id IS NULL)
            OR (scope = 'private' AND owner_id IS NOT NULL AND group_id IS NULL)
            OR (scope = 'group' AND group_id IS NOT NULL AND owner_id IS NULL)
            """,
            name="catalog_folders_scope_owner_check",
        ),
    )
    op.create_index("ix_catalog_folders_parent_id", "catalog_folders", ["parent_id"])
    op.create_index(
        "ix_catalog_folders_scope_owner",
        "catalog_folders",
        ["scope", "owner_id"],
    )
    op.create_index(
        "ix_catalog_folders_scope_group",
        "catalog_folders",
        ["scope", "group_id"],
    )
    op.add_column(
        "catalog_sources",
        sa.Column("folder_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_catalog_sources_folder_id",
        "catalog_sources",
        "catalog_folders",
        ["folder_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_catalog_sources_folder_id", "catalog_sources", ["folder_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_catalog_sources_folder_id", table_name="catalog_sources")
    op.drop_constraint(
        "fk_catalog_sources_folder_id", "catalog_sources", type_="foreignkey"
    )
    op.drop_column("catalog_sources", "folder_id")
    op.drop_index("ix_catalog_folders_scope_group", table_name="catalog_folders")
    op.drop_index("ix_catalog_folders_scope_owner", table_name="catalog_folders")
    op.drop_index("ix_catalog_folders_parent_id", table_name="catalog_folders")
    op.drop_table("catalog_folders")
