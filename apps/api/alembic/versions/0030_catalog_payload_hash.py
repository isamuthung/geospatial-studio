"""Catalog payload hashes (unique file / API per catalog scope).

Revision ID: 0030_catalog_payload_hash
Revises: 0029_catalog_folders
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0030_catalog_payload_hash"
down_revision: Union[str, Sequence[str], None] = "0029_catalog_folders"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "catalog_sources",
        sa.Column("payload_hash", sa.String(length=64), nullable=True),
    )
    op.create_index(
        "ix_catalog_sources_payload_hash",
        "catalog_sources",
        ["payload_hash"],
    )
    op.create_index(
        "uq_catalog_payload_private",
        "catalog_sources",
        ["created_by", "payload_hash"],
        unique=True,
        postgresql_where=sa.text(
            "visibility = 'private' AND payload_hash IS NOT NULL "
            "AND created_by IS NOT NULL"
        ),
    )
    op.create_index(
        "uq_catalog_payload_public",
        "catalog_sources",
        ["payload_hash"],
        unique=True,
        postgresql_where=sa.text(
            "visibility = 'public' AND payload_hash IS NOT NULL"
        ),
    )
    op.create_index(
        "uq_catalog_payload_group",
        "catalog_sources",
        ["group_id", "payload_hash"],
        unique=True,
        postgresql_where=sa.text(
            "visibility = 'group' AND payload_hash IS NOT NULL "
            "AND group_id IS NOT NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index("uq_catalog_payload_group", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_public", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_private", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_payload_hash", table_name="catalog_sources")
    op.drop_column("catalog_sources", "payload_hash")
