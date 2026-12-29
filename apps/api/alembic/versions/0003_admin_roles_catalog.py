"""admin roles + public catalog fields

Revision ID: 0003_admin
Revises: 0002_home
Create Date: 2026-07-11

- users.role string column
- evolve catalog_datasets for Public Catalog (metadata + GeoJSON footprint; clip later)
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_admin"
down_revision: Union[str, None] = "0002_home"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("role", sa.String(length=50), nullable=False, server_default="user"),
    )
    op.create_index("ix_users_role", "users", ["role"])

    op.add_column("catalog_datasets", sa.Column("slug", sa.String(length=220), nullable=True))
    op.add_column("catalog_datasets", sa.Column("description", sa.Text(), nullable=True))
    op.add_column(
        "catalog_datasets",
        sa.Column("status", sa.String(length=32), nullable=False, server_default="draft"),
    )
    op.add_column(
        "catalog_datasets",
        sa.Column("footprint_geojson", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column("catalog_datasets", sa.Column("source_url", sa.String(length=1000), nullable=True))
    op.add_column("catalog_datasets", sa.Column("license", sa.String(length=255), nullable=True))
    op.add_column("catalog_datasets", sa.Column("attribution", sa.Text(), nullable=True))
    op.add_column(
        "catalog_datasets",
        sa.Column("symbology", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column("catalog_datasets", sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column(
        "catalog_datasets",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_foreign_key(
        "fk_catalog_datasets_created_by",
        "catalog_datasets",
        "users",
        ["created_by"],
        ["id"],
        ondelete="SET NULL",
    )

    # Backfill slugs for any existing stub rows
    op.execute(
        sa.text(
            """
            UPDATE catalog_datasets
            SET slug = 'dataset-' || REPLACE(id::text, '-', '')
            WHERE slug IS NULL
            """
        )
    )
    op.alter_column("catalog_datasets", "slug", nullable=False)
    op.create_index("ix_catalog_datasets_slug", "catalog_datasets", ["slug"], unique=True)
    op.create_index("ix_catalog_datasets_status", "catalog_datasets", ["status"])


def downgrade() -> None:
    op.drop_index("ix_catalog_datasets_status", table_name="catalog_datasets")
    op.drop_index("ix_catalog_datasets_slug", table_name="catalog_datasets")
    op.drop_constraint("fk_catalog_datasets_created_by", "catalog_datasets", type_="foreignkey")
    op.drop_column("catalog_datasets", "updated_at")
    op.drop_column("catalog_datasets", "created_by")
    op.drop_column("catalog_datasets", "symbology")
    op.drop_column("catalog_datasets", "attribution")
    op.drop_column("catalog_datasets", "license")
    op.drop_column("catalog_datasets", "source_url")
    op.drop_column("catalog_datasets", "footprint_geojson")
    op.drop_column("catalog_datasets", "status")
    op.drop_column("catalog_datasets", "description")
    op.drop_column("catalog_datasets", "slug")
    op.drop_index("ix_users_role", table_name="users")
    op.drop_column("users", "role")
