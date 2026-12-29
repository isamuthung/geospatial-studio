"""Cascade-delete workflow definitions when a project is permanently deleted."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010_workflow_project_cascade"
down_revision: Union[str, Sequence[str], None] = "0009_membership_policies"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_constraint(
        "workflow_definitions_project_id_fkey",
        "workflow_definitions",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "workflow_definitions_project_id_fkey",
        "workflow_definitions",
        "projects",
        ["project_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    op.drop_constraint(
        "workflow_definitions_project_id_fkey",
        "workflow_definitions",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "workflow_definitions_project_id_fkey",
        "workflow_definitions",
        "projects",
        ["project_id"],
        ["id"],
        ondelete="SET NULL",
    )
