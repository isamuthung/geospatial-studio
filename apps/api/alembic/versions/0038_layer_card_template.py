"""Optional inspect-card template on a project layer.

Revision ID: 0038_layer_card_template
Revises: 0037_plugin_display_name

A null template keeps the default field list.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038_layer_card_template"
down_revision: Union[str, Sequence[str], None] = "0037_plugin_display_name"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "project_layers",
        sa.Column("card_template", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("project_layers", "card_template")
