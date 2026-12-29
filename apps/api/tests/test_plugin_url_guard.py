"""Plug-in URLs must be public http(s) unless local dev opts in."""

import asyncio
import ipaddress

import httpx
import pytest

from app.plugins.client import PluginClient, PluginClientError
from app.plugins.url_guard import PluginUrlRejected, assert_plugin_base_url, ip_is_blocked


def _url(host: str) -> str:
    if ":" in host and not host.startswith("["):
        return f"http://[{host}]/"
    return f"http://{host}/"


def _check(host: str, *, allow_private: bool = False, resolve=None) -> str:
    return assert_plugin_base_url(
        _url(host),
        allow_private=allow_private,
        resolve=resolve,
    )


def test_metadata_link_local_is_rejected():
    with pytest.raises(PluginUrlRejected, match="not allowed"):
        _check("169.254.169.254")


def test_name_that_resolves_to_loopback_is_rejected():
    def resolve(_host: str, _port: int) -> list[str]:
        return ["127.0.0.1"]

    with pytest.raises(PluginUrlRejected, match="not allowed"):
        _check("plugins.example", resolve=resolve)


def test_every_resolved_address_is_checked():
    def resolve(_host: str, _port: int) -> list[str]:
        return ["1.1.1.1", "127.0.0.1"]

    with pytest.raises(PluginUrlRejected, match="not allowed"):
        _check("plugins.example", resolve=resolve)


def test_ipv6_loopback_is_rejected():
    with pytest.raises(PluginUrlRejected, match="not allowed"):
        _check("::1")


def test_private_ranges_and_other_blocked_addresses_are_rejected():
    for host in (
        "10.1.2.3",
        "172.16.5.5",
        "192.168.1.20",
        "fe80::1",
        "fc00::1",
        "224.0.0.1",
        "0.0.0.0",
        "::",
    ):
        with pytest.raises(PluginUrlRejected, match="not allowed"):
            _check(host)


def test_public_address_is_allowed():
    assert _check("1.1.1.1").rstrip("/") == "http://1.1.1.1"
    assert ip_is_blocked(ipaddress.ip_address("8.8.8.8")) is False

    def resolve(_host: str, _port: int) -> list[str]:
        return ["8.8.8.8"]

    assert _check("plugins.example", resolve=resolve).startswith("http://plugins.example")


def test_dev_override_allows_loopback():
    assert _check("127.0.0.1", allow_private=True).startswith("http://127.0.0.1")
    with pytest.raises(PluginUrlRejected, match="not allowed"):
        _check("127.0.0.1", allow_private=False)


def test_only_http_and_https_and_no_userinfo():
    with pytest.raises(PluginUrlRejected, match="http or https"):
        assert_plugin_base_url("file:///etc/passwd", allow_private=True)
    with pytest.raises(PluginUrlRejected, match="secret"):
        assert_plugin_base_url("https://user:pass@1.1.1.1", allow_private=False)


def test_client_rechecks_before_the_request(monkeypatch):
    monkeypatch.setattr(
        "app.plugins.client.get_settings",
        lambda: type("S", (), {"plugin_allow_private_urls": False})(),
    )
    called = False

    def handler(_request: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(200, json={"status": "ok"})

    client = PluginClient(transport=httpx.MockTransport(handler))
    with pytest.raises(PluginClientError) as caught:
        asyncio.run(client.health("http://169.254.169.254"))
    assert caught.value.code == "URL_BLOCKED"
    assert called is False


def test_client_does_not_follow_redirects(monkeypatch):
    monkeypatch.setattr(
        "app.plugins.client.assert_plugin_base_url",
        lambda raw, **_kwargs: raw.rstrip("/"),
    )

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://127.0.0.1/secret"})

    client = PluginClient(transport=httpx.MockTransport(handler))
    with pytest.raises(PluginClientError) as caught:
        asyncio.run(client.health("http://plugins.example"))
    assert caught.value.code == "BAD_REQUEST"
