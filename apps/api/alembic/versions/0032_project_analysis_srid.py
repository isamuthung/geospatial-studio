"""Project analysis CRS and derived-layer lineage.

Revision ID: 0032_project_analysis_srid
Revises: 0031_payload_hash_ready

analysis_srid is the projected CRS used for buffers and raster summaries.
It does not change stored geometry (EPSG:4326) or the map (EPSG:3857).
California study areas default to 3310. Other centroids use a WGS 84 UTM zone.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0032_project_analysis_srid"
down_revision: Union[str, Sequence[str], None] = "0031_payload_hash_ready"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        sa.text("ALTER TABLE projects ADD COLUMN IF NOT EXISTS analysis_srid integer")
    )
    op.execute(
        sa.text("ALTER TABLE project_layers ADD COLUMN IF NOT EXISTS lineage jsonb")
    )
    # Same rule as app.services.analysis_crs.default_analysis_srid.
    op.execute(
        sa.text(
            """
            UPDATE projects AS p
            SET analysis_srid = sub.srid
            FROM (
              SELECT id,
                CASE
                  WHEN lat IS NULL OR lng IS NULL THEN 3310
                  WHEN lat BETWEEN 32.5 AND 42.01
                   AND lng BETWEEN -124.6 AND -114.0 THEN 3310
                  WHEN lat >= 0 THEN 32600 + LEAST(
                    60,
                    GREATEST(1, FLOOR((lng + 180.0) / 6.0)::int + 1)
                  )
                  ELSE 32700 + LEAST(
                    60,
                    GREATEST(1, FLOOR((lng + 180.0) / 6.0)::int + 1)
                  )
                END AS srid
              FROM (
                SELECT id,
                  COALESCE(ST_Y(ST_Centroid(study_area)), center_lat) AS lat,
                  COALESCE(ST_X(ST_Centroid(study_area)), center_lng) AS lng
                FROM projects
              ) c
            ) sub
            WHERE p.id = sub.id
              AND p.analysis_srid IS NULL
            """
        )
    )
    op.execute(
        sa.text("UPDATE projects SET analysis_srid = 3310 WHERE analysis_srid IS NULL")
    )
    op.execute(
        sa.text("ALTER TABLE projects ALTER COLUMN analysis_srid SET DEFAULT 3310")
    )
    op.execute(
        sa.text("ALTER TABLE projects ALTER COLUMN analysis_srid SET NOT NULL")
    )


def downgrade() -> None:
    op.execute(sa.text("ALTER TABLE projects DROP COLUMN IF EXISTS analysis_srid"))
    op.execute(sa.text("ALTER TABLE project_layers DROP COLUMN IF EXISTS lineage"))
