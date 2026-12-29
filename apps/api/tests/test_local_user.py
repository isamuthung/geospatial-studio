"""There is no sign-in: every request acts as the one local user."""

import pytest
from fastapi.testclient import TestClient

from app.auth import LOCAL_USER_EMAIL, local_user
from app.main import app
from app.models import User


class _Db:
    def __init__(self, user=None):
        self.user, self.commits = user, 0

    async def scalar(self, _query):
        return self.user

    def add(self, user):
        self.user = user

    async def commit(self):
        self.commits += 1

    async def refresh(self, _user):
        return None


@pytest.mark.asyncio
async def test_an_empty_database_gets_one_owner():
    db = _Db()
    first = await local_user(db)
    again = await local_user(db)
    assert first is again
    assert (first.email, first.role, db.commits) == (LOCAL_USER_EMAIL, "owner", 1)


@pytest.mark.asyncio
async def test_existing_work_keeps_its_owner():
    user = User(email="me@example.com", role="user")
    assert await local_user(_Db(user)) is user


def test_an_unknown_host_name_is_refused():
    client = TestClient(app)
    assert client.get("/health").status_code == 200
    assert client.get("/health", headers={"Host": "attacker.example"}).status_code == 400


def test_multi_user_routes_are_gone():
    paths = " ".join(getattr(route, "path", "") for route in app.routes)
    for gone in ("/auth/login", "/auth/register", "/collab", "/billing", "/finance", "/admin/users"):
        assert gone not in paths
