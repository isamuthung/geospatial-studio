"""Published Storymaps table."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_storymaps"
down_revision: Union[str, Sequence[str], None] = "0012_project_groups"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "storymap_publications",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("slug", sa.String(120), nullable=False),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column(
            "owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("project_name", sa.String(200), nullable=True),
        sa.Column(
            "visibility",
            sa.String(32),
            nullable=False,
            server_default="private",
        ),
        sa.Column(
            "require_si_sign_in",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "show_in_search",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "allow_duplication",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("document", postgresql.JSONB(), nullable=False),
        sa.Column(
            "published_at",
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
    op.create_index("ix_storymap_publications_slug", "storymap_publications", ["slug"], unique=True)
    op.create_index("ix_storymap_publications_owner_id", "storymap_publications", ["owner_id"])
    op.create_index("ix_storymap_publications_project_id", "storymap_publications", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_storymap_publications_project_id", table_name="storymap_publications")
    op.drop_index("ix_storymap_publications_owner_id", table_name="storymap_publications")
    op.drop_index("ix_storymap_publications_slug", table_name="storymap_publications")
    op.drop_table("storymap_publications")
