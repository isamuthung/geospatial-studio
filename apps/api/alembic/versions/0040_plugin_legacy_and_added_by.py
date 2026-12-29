"""Mark the seeded wildfire plug-in as legacy, and record who added a URL plug-in.

Revision ID: 0040_plugin_legacy_and_added_by
Revises: 0039_plugin_result_site

Seeded rows keep added_by NULL and cannot be removed from the catalog.
A plug-in created via Add plug-in by URL stores the adding user so they can
remove it later.
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0040_plugin_legacy_and_added_by"
down_revision: Union[str, Sequence[str], None] = "0039_plugin_result_site"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "plugins",
        sa.Column("added_by", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_plugins_added_by_users",
        "plugins",
        "users",
        ["added_by"],
        ["id"],
        ondelete="SET NULL",
    )
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET name = 'Wildfire Parcel Risk (legacy)'
            WHERE slug = 'wildfire-parcel-risk'
            """
        )
    )


def downgrade() -> None:
    op.execute(
        sa.text(
            """
            UPDATE plugins
            SET name = 'Wildfire Parcel Profile'
            WHERE slug = 'wildfire-parcel-risk'
              AND name = 'Wildfire Parcel Risk (legacy)'
            """
        )
    )
    op.drop_constraint("fk_plugins_added_by_users", "plugins", type_="foreignkey")
    op.drop_column("plugins", "added_by")
