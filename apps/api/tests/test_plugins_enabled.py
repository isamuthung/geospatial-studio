"""PLUGINS_ENABLED hides add, check, and run routes until the flag is on."""

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import get_settings
from app.routers import plugin_project, plugins

_ID = "11111111-1111-1111-1111-111111111111"


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(plugins.router)
    app.include_router(plugin_project.router)
    return TestClient(app)


def test_add_check_and_runs_are_missing_when_plugins_are_off(monkeypatch):
    monkeypatch.setattr(get_settings(), "plugins_enabled", False)
    client = _client()
    add = client.post("/plugins", json={"baseUrl": "https://plugins.example", "secret": "s"})
    check = client.post(f"/projects/{_ID}/plugins/{_ID}/check", json={"config": {}})
    runs = client.get(f"/projects/{_ID}/plugins/{_ID}/runs")
    start = client.post(f"/projects/{_ID}/plugins/{_ID}/runs", json={"config": {}})
    assert add.status_code == check.status_code == runs.status_code == start.status_code == 404


def test_availability_follows_the_api_flag(monkeypatch):
    client = _client()
    monkeypatch.setattr(get_settings(), "plugins_enabled", False)
    off = client.get("/plugins/availability")
    assert off.status_code == 200
    assert off.json() == {"enabled": False}
    monkeypatch.setattr(get_settings(), "plugins_enabled", True)
    on = client.get("/plugins/availability")
    assert on.status_code == 200
    assert on.json() == {"enabled": True}
