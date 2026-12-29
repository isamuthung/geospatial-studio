"""Membership programs: settings singleton, grants, referrals, signup defaults.

Revision ID: 0020_membership_programs
Revises: 0019_user_preferences
Create Date: 2026-07-17
"""

from __future__ import annotations

import json
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020_membership_programs"
down_revision: Union[str, Sequence[str], None] = "0019_user_preferences"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SETTINGS_ID = "00000000-0000-4000-8000-0000000000b1"

_DEFAULT_PROGRAM_DOC = {
    "betaMode": True,
    "defaultTrialTier": "pro",
    "defaultTrialDays": 30,
    "referralRewardTier": "premium",
    "referralRewardDays": 7,
    "maxReferralsPerUser": 5,
    "enforcePaywall": False,
    "betaGraceDays": 14,
    "stripePricePro": "",
    "stripePricePremium": "",
}


def upgrade() -> None:
    op.create_table(
        "membership_program_settings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "document",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )

    op.execute(
        sa.text(
            """
            INSERT INTO membership_program_settings (id, document)
            VALUES (CAST(:id AS uuid), CAST(:doc AS jsonb))
            ON CONFLICT (id) DO NOTHING
            """
        ).bindparams(id=SETTINGS_ID, doc=json.dumps(_DEFAULT_PROGRAM_DOC))
    )

    op.create_table(
        "membership_grants",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("kind", sa.String(40), nullable=False, index=True),
        sa.Column("tier", sa.String(32), nullable=False),
        sa.Column(
            "starts_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("source_id", sa.String(120), nullable=True),
        sa.Column(
            "meta",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_membership_grants_user_active",
        "membership_grants",
        ["user_id", "kind"],
    )

    op.add_column(
        "users",
        sa.Column("referral_code", sa.String(32), nullable=True),
    )
    op.create_index("ix_users_referral_code", "users", ["referral_code"], unique=True)
    op.add_column(
        "users",
        sa.Column(
            "referred_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "users",
        sa.Column("stripe_customer_id", sa.String(255), nullable=True),
    )
    op.create_index(
        "ix_users_stripe_customer_id",
        "users",
        ["stripe_customer_id"],
        unique=True,
    )
    op.add_column(
        "users",
        sa.Column(
            "plan_chooser_dismissed_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "plan_chooser_dismissed_at")
    op.drop_index("ix_users_stripe_customer_id", table_name="users")
    op.drop_column("users", "stripe_customer_id")
    op.drop_column("users", "referred_by_user_id")
    op.drop_index("ix_users_referral_code", table_name="users")
    op.drop_column("users", "referral_code")
    op.drop_index("ix_membership_grants_user_active", table_name="membership_grants")
    op.drop_table("membership_grants")
    op.drop_table("membership_program_settings")
