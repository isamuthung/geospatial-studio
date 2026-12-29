"""Unified export assets, versioned publications, hosted layers, and files."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0015_exports_unified"
down_revision: Union[str, Sequence[str], None] = "0014_map_publications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

UUID = postgresql.UUID(as_uuid=True)
JSONB = postgresql.JSONB()


def upgrade() -> None:
    op.create_table(
        "export_assets",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("owner_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", UUID, sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("tab_id", sa.String(160), nullable=False),
        sa.Column("source_block_id", sa.String(160), nullable=False),
        sa.Column("asset_type", sa.String(32), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("metadata", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("source_modified_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint(
            "project_id", "tab_id", "source_block_id", "asset_type",
            name="uq_export_asset_source",
        ),
    )
    op.create_index("ix_export_assets_owner_id", "export_assets", ["owner_id"])
    op.create_index("ix_export_assets_project_id", "export_assets", ["project_id"])
    op.create_index("ix_export_assets_type_active", "export_assets", ["asset_type", "active"])
    op.create_index("ix_export_assets_title", "export_assets", ["title"])

    op.create_table(
        "export_publications",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("owner_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_asset_id", UUID, sa.ForeignKey("export_assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("slug", sa.String(120), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("author", sa.String(200), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="draft"),
        sa.Column("visibility", sa.String(32), nullable=False, server_default="private"),
        sa.Column("require_si_sign_in", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("show_in_search", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("capability_key", sa.String(96), nullable=True),
        sa.Column("current_version_id", UUID, nullable=True),
        sa.Column("metadata", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("offline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("kind", "slug", name="uq_export_publication_kind_slug"),
    )
    op.create_index("ix_export_publications_owner_id", "export_publications", ["owner_id"])
    op.create_index("ix_export_publications_source_asset_id", "export_publications", ["source_asset_id"])
    op.create_index("ix_export_publications_status_kind", "export_publications", ["status", "kind"])

    op.create_table(
        "export_publication_versions",
        sa.Column("id", UUID, primary_key=True),
        sa.Column(
            "publication_id", UUID,
            sa.ForeignKey("export_publications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("document", JSONB, nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("publication_id", "version_number", name="uq_export_publication_version"),
    )
    op.create_index(
        "ix_export_publication_versions_publication_id",
        "export_publication_versions",
        ["publication_id"],
    )
    op.create_foreign_key(
        "fk_export_publications_current_version",
        "export_publications",
        "export_publication_versions",
        ["current_version_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "export_collection_items",
        sa.Column("id", UUID, primary_key=True),
        sa.Column(
            "collection_publication_id", UUID,
            sa.ForeignKey("export_publications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "map_publication_id", UUID,
            sa.ForeignKey("export_publications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "map_version_id", UUID,
            sa.ForeignKey("export_publication_versions.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("title_override", sa.String(300), nullable=True),
        sa.UniqueConstraint(
            "collection_publication_id", "map_publication_id",
            name="uq_export_collection_map",
        ),
    )
    op.create_index(
        "ix_export_collection_items_collection",
        "export_collection_items",
        ["collection_publication_id", "sort_order"],
    )

    op.create_table(
        "export_version_layers",
        sa.Column("id", UUID, primary_key=True),
        sa.Column(
            "version_id", UUID,
            sa.ForeignKey("export_publication_versions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source_layer_id", sa.String(160), nullable=False),
        sa.Column("source_layer_name", sa.String(160), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("visible", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("style", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("metadata", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.UniqueConstraint("version_id", "source_layer_id", name="uq_export_version_layer"),
    )
    op.create_index("ix_export_version_layers_version_id", "export_version_layers", ["version_id"])

    op.create_table(
        "export_version_features",
        sa.Column("id", UUID, primary_key=True),
        sa.Column(
            "version_layer_id", UUID,
            sa.ForeignKey("export_version_layers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("feature_key", sa.String(200), nullable=True),
        sa.Column("geometry", JSONB, nullable=False),
        sa.Column("properties", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.create_index(
        "ix_export_version_features_layer",
        "export_version_features",
        ["version_layer_id"],
    )

    op.create_table(
        "export_files",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("owner_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("project_id", UUID, sa.ForeignKey("projects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("source_asset_id", UUID, sa.ForeignKey("export_assets.id", ondelete="SET NULL"), nullable=True),
        sa.Column("filename", sa.String(320), nullable=False),
        sa.Column("content_type", sa.String(160), nullable=False),
        sa.Column("storage_backend", sa.String(32), nullable=False, server_default="local"),
        sa.Column("object_key", sa.String(700), nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.Column("byte_size", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("metadata", JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_export_files_owner_id", "export_files", ["owner_id"])
    op.create_index("ix_export_files_project_id", "export_files", ["project_id"])

    # Preserve current links while moving mutable legacy rows into versioned storage.
    op.execute(
        """
        INSERT INTO export_publications
          (id, owner_id, kind, slug, title, status, visibility,
           require_si_sign_in, show_in_search, metadata, published_at, created_at, updated_at)
        SELECT id, owner_id, 'map', slug, title, 'published', visibility,
               require_si_sign_in, show_in_search,
               jsonb_build_object('legacyProjectId', project_id, 'legacyProjectName', project_name),
               published_at, published_at, updated_at
        FROM map_publications
        ON CONFLICT (kind, slug) DO NOTHING
        """
    )
    op.execute(
        """
        INSERT INTO export_publications
          (id, owner_id, kind, slug, title, status, visibility,
           require_si_sign_in, show_in_search, metadata, published_at, created_at, updated_at)
        SELECT id, owner_id, 'collection', slug, title, 'published', visibility,
               require_si_sign_in, show_in_search,
               jsonb_build_object('legacyProjectId', project_id, 'legacyProjectName', project_name),
               published_at, published_at, updated_at
        FROM map_collections
        ON CONFLICT (kind, slug) DO NOTHING
        """
    )
    op.execute(
        """
        INSERT INTO export_publication_versions
          (id, publication_id, version_number, document, content_hash, created_at)
        SELECT gen_random_uuid(), p.id, 1, m.document,
               encode(digest(m.document::text, 'sha256'), 'hex'), m.published_at
        FROM map_publications m
        JOIN export_publications p ON p.kind = 'map' AND p.slug = m.slug
        WHERE NOT EXISTS (
          SELECT 1 FROM export_publication_versions v WHERE v.publication_id = p.id
        )
        """
    )
    op.execute(
        """
        INSERT INTO export_publication_versions
          (id, publication_id, version_number, document, content_hash, created_at)
        SELECT gen_random_uuid(), p.id, 1, m.document,
               encode(digest(m.document::text, 'sha256'), 'hex'), m.published_at
        FROM map_collections m
        JOIN export_publications p ON p.kind = 'collection' AND p.slug = m.slug
        WHERE NOT EXISTS (
          SELECT 1 FROM export_publication_versions v WHERE v.publication_id = p.id
        )
        """
    )
    op.execute(
        """
        UPDATE export_publications p
        SET current_version_id = v.id
        FROM export_publication_versions v
        WHERE v.publication_id = p.id AND v.version_number = 1
        """
    )


def downgrade() -> None:
    op.drop_table("export_files")
    op.drop_table("export_version_features")
    op.drop_table("export_version_layers")
    op.drop_table("export_collection_items")
    op.drop_constraint(
        "fk_export_publications_current_version",
        "export_publications",
        type_="foreignkey",
    )
    op.drop_table("export_publication_versions")
    op.drop_table("export_publications")
    op.drop_table("export_assets")
