"""Hosted plug-in results site metadata on a run.

Revision ID: 0039_plugin_result_site
Revises: 0038_layer_card_template

The zip stays in bundle_artifact_ids. This column records the extracted site,
its owner token, and who created an unlisted share link.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0039_plugin_result_site"
down_revision: Union[str, Sequence[str], None] = "0038_layer_card_template"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "plugin_runs",
        sa.Column("result_site_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("plugin_runs", "result_site_json")
