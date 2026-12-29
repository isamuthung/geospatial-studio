"""Bounded public-Internet fetches for user-supplied catalog URLs."""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpx

_REDIRECTS = {301, 302, 303, 307, 308}


def redact_url(raw_url: str | None) -> str | None:
    """Keep a useful audit URL without query credentials or fragments."""

    if not raw_url:
        return None
    parsed = urlsplit(raw_url.strip().rstrip("\\/"))
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", ""))


async def validate_public_http_url(raw_url: str) -> str:
    # Strip trailing backslashes/slashes that paste often leaves behind.
    url = raw_url.strip().rstrip("\\")
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("URL must use http or https")
    if parsed.username or parsed.password:
        raise ValueError("URLs containing credentials are not allowed")
    if parsed.port not in {None, 80, 443}:
        raise ValueError("Only standard HTTP(S) ports are allowed")

    try:
        records = await asyncio.get_running_loop().getaddrinfo(
            parsed.hostname,
            parsed.port or (443 if parsed.scheme == "https" else 80),
            type=socket.SOCK_STREAM,
        )
    except socket.gaierror as exc:
        raise ValueError("URL hostname could not be resolved") from exc
    if not records:
        raise ValueError("URL hostname could not be resolved")
    for record in records:
        address = ipaddress.ip_address(record[4][0])
        if not address.is_global:
            raise ValueError("Private, local, and reserved network addresses are not allowed")
    return url


async def safe_get(
    raw_url: str,
    *,
    max_bytes: int,
    timeout_seconds: float = 30.0,
    accept: str = "*/*",
) -> httpx.Response:
    """GET a public URL with redirect, DNS, response-size, and timeout guards.

    Uses a normal request (not stream reconstruct) so gzip/br decoding is
    handled once by httpx and never double-applied.
    """

    current = await validate_public_http_url(raw_url)
    limits = httpx.Limits(max_connections=4, max_keepalive_connections=0)
    async with httpx.AsyncClient(
        timeout=timeout_seconds,
        follow_redirects=False,
        limits=limits,
    ) as client:
        for _ in range(6):
            response = await client.get(
                current,
                headers={
                    "Accept": accept,
                    "User-Agent": "SpatialIntelligence/1.0",
                    "Accept-Encoding": "gzip, deflate",
                },
            )
            if response.status_code in _REDIRECTS:
                location = response.headers.get("location")
                if not location:
                    raise ValueError("Upstream redirect omitted its destination")
                current = await validate_public_http_url(urljoin(current, location))
                continue

            # content is already fully decoded by httpx here
            if len(response.content) > max_bytes:
                raise ValueError("Upstream response exceeds the configured size limit")
            return response
    raise ValueError("Too many upstream redirects")
