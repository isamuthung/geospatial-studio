"""Rename the seeded plug-in to Wildfire Parcel Profile.

Revision ID: 0037_plugin_display_name
Revises: 0036_plugin_runs

New plug-ins are created from a manifest, so this only updates the seed row.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0037_plugin_display_name"
down_revision: Union[str, Sequence[str], None] = "0036_plugin_runs"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET name = 'Wildfire Parcel Profile'
            WHERE slug = 'wildfire-parcel-risk'
            """
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET name = 'Wildfire Parcel Risk'
            WHERE slug = 'wildfire-parcel-risk'
              AND name = 'Wildfire Parcel Profile'
            """
        )
    )
