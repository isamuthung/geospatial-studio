"""project onboarding study area + layers + workspace stub

Revision ID: 0005_onboard
Revises: 0004_catalog
Create Date: 2026-07-11
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_onboard"
down_revision: Union[str, None] = "0004_catalog"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")

    op.add_column("projects", sa.Column("boundary_type", sa.String(length=32), nullable=True))
    op.add_column("projects", sa.Column("county_name", sa.String(length=120), nullable=True))
    op.add_column("projects", sa.Column("radius_miles", sa.Float(), nullable=True))
    op.add_column(
        "projects",
        sa.Column(
            "onboarding",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
    )
    op.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS location geometry(Point, 4326)")
    op.execute(
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS study_area geometry(Geometry, 4326)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_projects_study_area ON projects USING GIST (study_area)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_projects_location ON projects USING GIST (location)"
    )

    # Existing mode values were stubs (radius|county). New creates use bottom_up|top_down.
    op.create_index("ix_projects_boundary_type", "projects", ["boundary_type"])
    op.create_index("ix_projects_mode", "projects", ["mode"])

    op.create_table(
        "project_layers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "catalog_source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_sources.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("catalog_layer_id", sa.String(length=64), nullable=False),
        sa.Column("layer_key", sa.String(length=300), nullable=True),
        sa.Column("dimension", sa.String(length=64), nullable=True),
        sa.Column("display_title", sa.String(length=300), nullable=False),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default="staged",
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_project_layers_project_id", "project_layers", ["project_id"])
    op.create_index(
        "ix_project_layers_catalog_layer_id", "project_layers", ["catalog_layer_id"]
    )
    op.create_unique_constraint(
        "uq_project_layer_source",
        "project_layers",
        ["project_id", "catalog_layer_id"],
    )

    op.create_table(
        "project_workspace_state",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column(
            "snapshot",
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
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_table("project_workspace_state")
    op.drop_constraint("uq_project_layer_source", "project_layers", type_="unique")
    op.drop_index("ix_project_layers_catalog_layer_id", table_name="project_layers")
    op.drop_index("ix_project_layers_project_id", table_name="project_layers")
    op.drop_table("project_layers")
    op.drop_index("ix_projects_mode", table_name="projects")
    op.drop_index("ix_projects_boundary_type", table_name="projects")
    op.execute("DROP INDEX IF EXISTS ix_projects_location")
    op.execute("DROP INDEX IF EXISTS ix_projects_study_area")
    op.execute("ALTER TABLE projects DROP COLUMN IF EXISTS study_area")
    op.execute("ALTER TABLE projects DROP COLUMN IF EXISTS location")
    op.drop_column("projects", "onboarding")
    op.drop_column("projects", "radius_miles")
    op.drop_column("projects", "county_name")
    op.drop_column("projects", "boundary_type")
