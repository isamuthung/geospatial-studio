"""Archive legacy wildfire and area-nearest-point plug-ins.

Revision ID: 0041_plugin_archived
Revises: 0040_plugin_legacy_and_added_by

Adds archived_at. Archived rows stay in the table so a later seed cannot
resurrect them as active. Connections, presets, and run records for those
plug-ins are removed.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0041_plugin_archived"
down_revision: Union[str, Sequence[str], None] = "0040_plugin_legacy_and_added_by"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "plugins",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        sa.text(
            """
            INSERT INTO plugins (id, slug, name, description, default_base_url, created_at)
            SELECT
              'a91e2c3d-4b5a-6c7d-8e9f-0a1b2c3d4e5f'::uuid,
              'area-nearest-point',
              'Area nearest point',
              'Reference plug-in template. Archived; keep examples/plugins/reference/ for developers.',
              'http://127.0.0.1:8200',
              now()
            WHERE NOT EXISTS (
              SELECT 1 FROM plugins WHERE slug = 'area-nearest-point'
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            DELETE FROM user_plugin_connections
            WHERE plugin_id IN (
              SELECT id FROM plugins
              WHERE slug IN ('wildfire-parcel-risk', 'area-nearest-point')
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            DELETE FROM plugin_presets
            WHERE plugin_id IN (
              SELECT id FROM plugins
              WHERE slug IN ('wildfire-parcel-risk', 'area-nearest-point')
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            DELETE FROM plugin_runs
            WHERE plugin_id IN (
              SELECT id FROM plugins
              WHERE slug IN ('wildfire-parcel-risk', 'area-nearest-point')
            )
            """
        )
    )
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET archived_at = now(),
                name = CASE
                  WHEN slug = 'wildfire-parcel-risk'
                    THEN 'Wildfire Parcel Risk (legacy)'
                  ELSE name
                END
            WHERE slug IN ('wildfire-parcel-risk', 'area-nearest-point')
              AND archived_at IS NULL
            """
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET archived_at = NULL
            WHERE slug IN ('wildfire-parcel-risk', 'area-nearest-point')
            """
        )
    )
    op.drop_column("plugins", "archived_at")
