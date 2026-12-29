"""project layer clip features (Tier III)

Revision ID: 0006_clip
Revises: 0005_onboard
Create Date: 2026-07-11
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_clip"
down_revision: Union[str, None] = "0005_onboard"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    op.add_column(
        "project_layers",
        sa.Column("error_message", sa.Text(), nullable=True),
    )
    op.add_column(
        "project_layers",
        sa.Column("feature_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "project_layers",
        sa.Column("clipped_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "project_layer_features",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "project_layer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("project_layers.id", ondelete="CASCADE"),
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
        "ix_project_layer_features_layer_id",
        "project_layer_features",
        ["project_layer_id"],
    )
    op.execute(
        "ALTER TABLE project_layer_features "
        "ADD COLUMN IF NOT EXISTS geom geometry(Geometry, 4326)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_project_layer_features_geom "
        "ON project_layer_features USING GIST (geom)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_project_layer_features_geom")
    op.drop_index("ix_project_layer_features_layer_id", table_name="project_layer_features")
    op.drop_table("project_layer_features")
    op.drop_column("project_layers", "clipped_at")
    op.drop_column("project_layers", "feature_count")
    op.drop_column("project_layers", "error_message")
