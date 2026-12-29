"""Project groupings — optional folders for projects."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0012_project_groups"
down_revision: Union[str, Sequence[str], None] = "0011_finance"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "project_groups",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "owner_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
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
    op.create_index(
        "ix_project_groups_owner_name",
        "project_groups",
        ["owner_id", "name"],
        unique=False,
    )
    op.add_column(
        "projects",
        sa.Column(
            "group_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("project_groups.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_projects_group_id", "projects", ["group_id"])


def downgrade() -> None:
    op.drop_index("ix_projects_group_id", table_name="projects")
    op.drop_column("projects", "group_id")
    op.drop_index("ix_project_groups_owner_name", table_name="project_groups")
    op.drop_table("project_groups")
