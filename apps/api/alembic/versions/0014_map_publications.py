"""Published maps and map collections."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014_map_publications"
down_revision: Union[str, Sequence[str], None] = "0013_storymaps"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _pub_table(name: str) -> None:
    op.create_table(
        name,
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
    op.create_index(f"ix_{name}_slug", name, ["slug"], unique=True)
    op.create_index(f"ix_{name}_owner_id", name, ["owner_id"])
    op.create_index(f"ix_{name}_project_id", name, ["project_id"])


def upgrade() -> None:
    _pub_table("map_publications")
    _pub_table("map_collections")


def downgrade() -> None:
    for name in ("map_collections", "map_publications"):
        op.drop_index(f"ix_{name}_project_id", table_name=name)
        op.drop_index(f"ix_{name}_owner_id", table_name=name)
        op.drop_index(f"ix_{name}_slug", table_name=name)
        op.drop_table(name)
