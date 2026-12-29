"""catalog_sources rich metadata + PostGIS features

Revision ID: 0004_catalog
Revises: 0003_admin
Create Date: 2026-07-11

- catalog_sources: camelCase JSONB document + promoted query columns
- catalog_source_features: PostGIS geometry for ingested vectors
- Leaves legacy catalog_datasets stub in place (unused by app)
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_catalog"
down_revision: Union[str, None] = "0003_admin"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")

    op.create_table(
        "catalog_sources",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("layer_id", sa.String(length=64), nullable=False),
        sa.Column("display_title", sa.String(length=300), nullable=False),
        sa.Column("original_title", sa.String(length=300), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("layer_key", sa.String(length=300), nullable=True),
        sa.Column(
            "source_type",
            sa.String(length=32),
            nullable=False,
            server_default="spatial",
        ),
        sa.Column("dimension", sa.String(length=64), nullable=True),
        sa.Column(
            "groups",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column(
            "study_boundary",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "validated",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="draft",
        ),
        sa.Column(
            "visibility",
            postgresql.ENUM(
                "public",
                "private",
                "group",
                name="visibility_enum",
                create_type=False,
            ),
            nullable=False,
            server_default="public",
        ),
        sa.Column(
            "document",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("api_service_url", sa.String(length=2000), nullable=True),
        sa.Column(
            "ingest_status",
            sa.String(length=32),
            nullable=False,
            server_default="empty",
        ),
        sa.Column(
            "feature_count",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column("bbox", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("artifact_path", sa.String(length=1000), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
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
    )
    op.create_index("ix_catalog_sources_layer_id", "catalog_sources", ["layer_id"], unique=True)
    op.create_index("ix_catalog_sources_status", "catalog_sources", ["status"])
    op.create_index("ix_catalog_sources_dimension", "catalog_sources", ["dimension"])
    op.create_index(
        "ix_catalog_sources_study_boundary", "catalog_sources", ["study_boundary"]
    )
    op.create_index("ix_catalog_sources_validated", "catalog_sources", ["validated"])
    op.create_index("ix_catalog_sources_source_type", "catalog_sources", ["source_type"])

    op.create_table(
        "catalog_source_features",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "properties",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_catalog_source_features_source_id",
        "catalog_source_features",
        ["source_id"],
    )
    op.execute(
        "ALTER TABLE catalog_source_features "
        "ADD COLUMN geom geometry(Geometry, 4326)"
    )
    op.execute(
        "CREATE INDEX ix_catalog_source_features_geom "
        "ON catalog_source_features USING GIST (geom)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_catalog_source_features_geom")
    op.drop_table("catalog_source_features")
    op.drop_index("ix_catalog_sources_source_type", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_validated", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_study_boundary", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_dimension", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_status", table_name="catalog_sources")
    op.drop_index("ix_catalog_sources_layer_id", table_name="catalog_sources")
    op.drop_table("catalog_sources")
