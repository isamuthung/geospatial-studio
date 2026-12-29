"""Private → public catalog publish request queue."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_catalog_publish_requests"
down_revision: Union[str, Sequence[str], None] = "0007_workflows_templates"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "catalog_publish_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "private_source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_sources.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "requested_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(32),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("admin_notes", sa.Text(), nullable=True),
        sa.Column(
            "public_source_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("catalog_sources.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "reviewed_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_catalog_publish_requests_private",
        "catalog_publish_requests",
        ["private_source_id"],
    )
    op.create_index(
        "ix_catalog_publish_requests_status",
        "catalog_publish_requests",
        ["status"],
    )


def downgrade() -> None:
    op.drop_index("ix_catalog_publish_requests_status", table_name="catalog_publish_requests")
    op.drop_index("ix_catalog_publish_requests_private", table_name="catalog_publish_requests")
    op.drop_table("catalog_publish_requests")
