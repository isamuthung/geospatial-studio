"""Payload hashes unique among ingested / ingesting rows only.

Revision ID: 0031_payload_hash_ready
Revises: 0030_catalog_payload_hash
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0031_payload_hash_ready"
down_revision: Union[str, Sequence[str], None] = "0030_catalog_payload_hash"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_PRIVATE = (
    "visibility = 'private' AND payload_hash IS NOT NULL "
    "AND created_by IS NOT NULL AND ingest_status IN ('ingested', 'ingesting')"
)
_PUBLIC = (
    "visibility = 'public' AND payload_hash IS NOT NULL "
    "AND ingest_status IN ('ingested', 'ingesting')"
)
_GROUP = (
    "visibility = 'group' AND payload_hash IS NOT NULL "
    "AND group_id IS NOT NULL AND ingest_status IN ('ingested', 'ingesting')"
)


def upgrade() -> None:
    op.execute(
        sa.text(
            "UPDATE catalog_sources SET payload_hash = NULL "
            "WHERE payload_hash IS NOT NULL "
            "AND ingest_status NOT IN ('ingested', 'ingesting')"
        )
    )
    op.drop_index("uq_catalog_payload_private", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_public", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_group", table_name="catalog_sources")
    op.create_index(
        "uq_catalog_payload_private",
        "catalog_sources",
        ["created_by", "payload_hash"],
        unique=True,
        postgresql_where=sa.text(_PRIVATE),
    )
    op.create_index(
        "uq_catalog_payload_public",
        "catalog_sources",
        ["payload_hash"],
        unique=True,
        postgresql_where=sa.text(_PUBLIC),
    )
    op.create_index(
        "uq_catalog_payload_group",
        "catalog_sources",
        ["group_id", "payload_hash"],
        unique=True,
        postgresql_where=sa.text(_GROUP),
    )


def downgrade() -> None:
    op.drop_index("uq_catalog_payload_private", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_public", table_name="catalog_sources")
    op.drop_index("uq_catalog_payload_group", table_name="catalog_sources")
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
