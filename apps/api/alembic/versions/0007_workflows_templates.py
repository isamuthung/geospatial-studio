"""Durable Workflow definitions, schedules, and runs (+ Static Template review fields)."""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_workflows_templates"
down_revision: Union[str, Sequence[str], None] = "0006_clip"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "workflow_definitions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "owner_user_id",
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
        sa.Column("client_id", sa.String(40), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("definition", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("input_layer_ids", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("owner_user_id", "client_id", name="uq_workflow_def_owner_client"),
    )
    op.create_index("ix_workflow_definitions_project", "workflow_definitions", ["project_id"])

    op.create_table(
        "workflow_schedules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workflow_definition_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workflow_definitions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(32), nullable=False, server_default="interval"),
        sa.Column("interval_cron", sa.String(120), nullable=True),
        sa.Column("run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("concurrency_policy", sa.String(16), nullable=False, server_default="skip"),
        sa.Column("failure_policy", sa.String(32), nullable=False, server_default="stop"),
        sa.Column("destination", sa.String(32), nullable=False, server_default="download"),
        sa.Column("next_run_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )

    op.create_table(
        "workflow_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "workflow_definition_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workflow_definitions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("trigger", sa.String(16), nullable=False, server_default="manual"),
        sa.Column("artifact_ids", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("job_id", sa.String(80), nullable=True),
        sa.Column("log", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_workflow_runs_status", "workflow_runs", ["status"])

    # Static Template review fields on existing templates table
    op.add_column("templates", sa.Column("description", sa.Text(), nullable=True))
    op.add_column("templates", sa.Column("format", sa.String(32), nullable=True))
    op.add_column(
        "templates",
        sa.Column("review_status", sa.String(32), nullable=False, server_default="none"),
    )
    op.add_column("templates", sa.Column("layout", postgresql.JSONB(), nullable=True))
    op.add_column("templates", sa.Column("category", sa.String(80), nullable=True))
    op.add_column("templates", sa.Column("tags", postgresql.JSONB(), nullable=True))
    op.add_column("templates", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column("templates", sa.Column("thumbnail_url", sa.Text(), nullable=True))
    op.add_column(
        "templates",
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("templates", "updated_at")
    op.drop_column("templates", "thumbnail_url")
    op.drop_column("templates", "notes")
    op.drop_column("templates", "tags")
    op.drop_column("templates", "category")
    op.drop_column("templates", "layout")
    op.drop_column("templates", "review_status")
    op.drop_column("templates", "format")
    op.drop_column("templates", "description")
    op.drop_index("ix_workflow_runs_status", table_name="workflow_runs")
    op.drop_table("workflow_runs")
    op.drop_table("workflow_schedules")
    op.drop_index("ix_workflow_definitions_project", table_name="workflow_definitions")
    op.drop_table("workflow_definitions")
