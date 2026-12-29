"""Membership policies, billing_tag, and audit_events."""

from typing import Sequence, Union


import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_membership_policies"
down_revision: Union[str, Sequence[str], None] = "0008_catalog_publish_requests"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "billing_tag",
            sa.String(length=50),
            nullable=False,
            server_default="typical",
        ),
    )

    # Normalize legacy tier strings before check constraints (one statement each ??? asyncpg).
    op.execute(
        sa.text(
            "UPDATE users SET membership_tier = 'basic' "
            "WHERE lower(coalesce(membership_tier, '')) IN ('free', '')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE users SET billing_tag = 'trial', membership_tier = 'pro' "
            "WHERE lower(membership_tier) = 'trial'"
        )
    )
    op.execute(
        sa.text(
            "UPDATE users SET billing_tag = 'education', membership_tier = 'pro' "
            "WHERE lower(membership_tier) IN ('education', 'educational')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE users SET billing_tag = 'beta', membership_tier = 'premium' "
            "WHERE lower(membership_tier) = 'beta'"
        )
    )
    op.execute(
        sa.text(
            "UPDATE users SET membership_tier = 'basic' "
            "WHERE lower(membership_tier) NOT IN ('basic', 'pro', 'premium', 'enterprise')"
        )
    )
    op.execute(
        sa.text(
            "UPDATE users SET billing_tag = 'typical' "
            "WHERE lower(billing_tag) NOT IN ('typical', 'education', 'trial', 'beta')"
        )
    )

    op.create_check_constraint(
        "ck_users_membership_tier",
        "users",
        "membership_tier IN ('basic','pro','premium','enterprise')",
    )
    op.create_check_constraint(
        "ck_users_billing_tag",
        "users",
        "billing_tag IN ('typical','education','trial','beta')",
    )

    op.create_table(
        "membership_policies",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("tier", sa.String(32), nullable=False),
        sa.Column("display_name", sa.String(120), nullable=False),
        sa.Column(
            "entitlements",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "limits",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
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
        sa.UniqueConstraint("tier", name="uq_membership_policies_tier"),
    )
    op.create_index("ix_membership_policies_tier", "membership_policies", ["tier"])

    op.create_table(
        "audit_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "actor_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("action", sa.String(80), nullable=False),
        sa.Column("resource_type", sa.String(80), nullable=False),
        sa.Column("resource_id", sa.String(120), nullable=True),
        sa.Column("detail", postgresql.JSONB(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index("ix_audit_events_action", "audit_events", ["action"])


def downgrade() -> None:
    op.drop_index("ix_audit_events_action", table_name="audit_events")
    op.drop_table("audit_events")
    op.drop_index("ix_membership_policies_tier", table_name="membership_policies")
    op.drop_table("membership_policies")
    op.drop_constraint("ck_users_billing_tag", "users", type_="check")
    op.drop_constraint("ck_users_membership_tier", "users", type_="check")
    op.drop_column("users", "billing_tag")
