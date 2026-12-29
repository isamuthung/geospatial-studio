"""Add a reusable share token on collaboration Groups.

Revision ID: 0025_group_invite_token
Revises: 0024_non_billing_premium
Create Date: 2026-09-13
"""

from __future__ import annotations

import secrets
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0025_group_invite_token"
down_revision: Union[str, Sequence[str], None] = "0024_non_billing_premium"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("groups", sa.Column("invite_token", sa.String(length=64), nullable=True))
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id FROM groups WHERE invite_token IS NULL"))
    for (gid,) in rows:
        bind.execute(
            sa.text("UPDATE groups SET invite_token = :token WHERE id = :id"),
            {"token": secrets.token_urlsafe(32)[:64], "id": gid},
        )
    op.create_unique_constraint("uq_groups_invite_token", "groups", ["invite_token"])


def downgrade() -> None:
    op.drop_constraint("uq_groups_invite_token", "groups", type_="unique")
    op.drop_column("groups", "invite_token")
