"""Plug-in HTTP client: bearer header, timeouts, and contract error codes."""

import asyncio

import httpx
import pytest
from cryptography.fernet import Fernet

from app.plugins.client import (
    MANIFEST_TIMEOUT_S,
    STATUS_TIMEOUT_S,
    VALIDATE_TIMEOUT_S,
    PluginAuthError,
    PluginClient,
    PluginContractError,
    PluginUnreachable,
)
from app.plugins.crypto import decrypt_secret, encrypt_secret
from tests.test_plugin_manifest import _manifest


def _run(coro):
    return asyncio.run(coro)


def test_timeouts_match_the_contract():
    assert MANIFEST_TIMEOUT_S == 10
    assert VALIDATE_TIMEOUT_S == 300
    assert STATUS_TIMEOUT_S == 5


@pytest.fixture
def _public_plugin_host(monkeypatch):
    """These tests mock the plug-in. Skip the address guard so the fake host is not resolved."""
    monkeypatch.setattr(
        "app.plugins.client.assert_plugin_base_url",
        lambda raw, **_kwargs: raw.rstrip("/"),
    )


def test_health_has_no_bearer_and_manifest_sends_one(_public_plugin_host):
    seen: list[tuple[str, str | None]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.path, request.headers.get("authorization")))
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok", "plugin_id": "example", "version": "0.1.0"})
        return httpx.Response(200, json=_manifest())

    client = PluginClient(transport=httpx.MockTransport(handler))

    async def go():
        await client.health("http://plugin.test")
        manifest = await client.manifest("http://plugin.test", "s3cret")
        return manifest.version

    assert _run(go()) == "0.1.0"
    assert seen == [("/health", None), ("/manifest", "Bearer s3cret")]


def test_wrong_secret_is_auth_failed_without_echoing_it(_public_plugin_host):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"code": "AUTH", "message": "The secret was rejected."})

    client = PluginClient(transport=httpx.MockTransport(handler))
    with pytest.raises(PluginAuthError) as caught:
        _run(client.manifest("http://plugin.test", "s3cret"))
    assert caught.value.code == "AUTH"
    assert "s3cret" not in str(caught.value)


def test_timeout_is_unreachable(_public_plugin_host):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("timed out", request=request)

    client = PluginClient(transport=httpx.MockTransport(handler))
    with pytest.raises(PluginUnreachable):
        _run(client.health("http://plugin.test"))


def test_contract_version_http_and_manifest_major_are_incompatible(_public_plugin_host):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/validate":
            return httpx.Response(
                409, json={"code": "CONTRACT_VERSION", "message": "Unsupported contract."}
            )
        return httpx.Response(200, json=_manifest(contract_version="2.0.0"))

    client = PluginClient(transport=httpx.MockTransport(handler))
    with pytest.raises(PluginContractError):
        _run(client.manifest("http://plugin.test", "s3cret"))
    with pytest.raises(PluginContractError) as caught:
        _run(client.validate("http://plugin.test", "s3cret", {"contract_version": "0.1.1"}))
    assert caught.value.code == "CONTRACT_VERSION"


def test_secret_round_trip_does_not_store_plaintext():
    key = Fernet.generate_key().decode()
    token = encrypt_secret("s3cret", key)
    assert token != "s3cret"
    assert "s3cret" not in token
    assert decrypt_secret(token, key) == "s3cret"
