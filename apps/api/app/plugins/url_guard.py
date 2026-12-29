"""Reject plug-in URLs that point at the local machine or a private network.

The same address check is what the docs-AI fetcher uses for IP literals. Plug-in
calls also resolve the hostname and refuse the URL when any answer is blocked,
so a name that later flips to a loopback address cannot be used.
"""

from __future__ import annotations

import ipaddress
import socket
from collections.abc import Callable
from urllib.parse import urlparse

Resolver = Callable[[str, int], list[str]]


class PluginUrlRejected(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def ip_is_blocked(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """True for loopback, private, link-local, unique-local, multicast, unspecified, or reserved."""
    mapped = getattr(ip, "ipv4_mapped", None)
    if mapped is not None:
        return ip_is_blocked(mapped)
    return bool(
        ip.is_loopback
        or ip.is_private
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_unspecified
        or ip.is_reserved
    )


def resolve_host(hostname: str, port: int) -> list[str]:
    """Every address the name resolves to. Fails closed when DNS has no answer."""
    try:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise PluginUrlRejected("The plug-in host did not resolve.") from exc
    found: list[str] = []
    for item in infos:
        addr = str(item[4][0]).split("%", 1)[0]
        if addr not in found:
            found.append(addr)
    if not found:
        raise PluginUrlRejected("The plug-in host did not resolve.")
    return found


def _literal_ip(hostname: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        return ipaddress.ip_address(hostname)
    except ValueError:
        return None


def assert_plugin_base_url(
    raw: str,
    *,
    allow_private: bool,
    resolve: Resolver | None = None,
) -> str:
    """Return a normalized http(s) base URL, or raise PluginUrlRejected.

    When allow_private is true (local development only), loopback and private
    addresses are accepted. The scheme is still limited to http and https.
    """
    text = (raw or "").strip()
    parsed = urlparse(text)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise PluginUrlRejected("Enter an http or https base URL.")
    if parsed.username or parsed.password:
        raise PluginUrlRejected("The base URL cannot include a secret.")
    host = parsed.hostname
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    if allow_private:
        return text.rstrip("/")
    literal = _literal_ip(host)
    addresses = [literal] if literal is not None else None
    if addresses is None:
        lookup = resolve or resolve_host
        try:
            resolved = lookup(host, port)
        except PluginUrlRejected:
            raise
        except Exception as exc:
            raise PluginUrlRejected("The plug-in host did not resolve.") from exc
        parsed_ips: list[ipaddress.IPv4Address | ipaddress.IPv6Address] = []
        for item in resolved:
            ip = _literal_ip(item.split("%", 1)[0])
            if ip is None:
                raise PluginUrlRejected("The plug-in host did not resolve.")
            parsed_ips.append(ip)
        addresses = parsed_ips
    if any(ip_is_blocked(ip) for ip in addresses):
        raise PluginUrlRejected("That plug-in address is not allowed.")
    return text.rstrip("/")
