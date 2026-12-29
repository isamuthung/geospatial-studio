"""Give all unpaid users Premium + Non Billing; raise group seats to 25.

Revision ID: 0024_non_billing_premium
Revises: 0023_group_invites
Create Date: 2026-09-13
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

revision: str = "0024_non_billing_premium"
down_revision: Union[str, Sequence[str], None] = "0023_group_invites"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        UPDATE users
        SET membership_tier = 'premium',
            billing_tag = 'beta',
            billing_tag_since = COALESCE(billing_tag_since, now())
        WHERE stripe_customer_id IS NULL
        """
    )
    op.execute(
        """
        UPDATE membership_policies
        SET limits = jsonb_set(COALESCE(limits, '{}'::jsonb), '{maxMembersPerGroup}', '25', true)
        WHERE tier IN ('pro', 'premium', 'enterprise')
          AND COALESCE((limits->>'maxMembersPerGroup')::int, 0) < 25
        """
    )


def downgrade() -> None:
    pass
