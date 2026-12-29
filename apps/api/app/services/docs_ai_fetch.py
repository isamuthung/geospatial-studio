"""URL normalize + SSRF-aware fetch for Docs AI Traverse/Bundle."""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import re
import socket
import ssl
import tempfile
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import TypeVar
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

import httpx

from app.plugins.url_guard import ip_is_blocked

try:
    import certifi
except ImportError:  # pragma: no cover
    certifi = None  # type: ignore[assignment]

FETCH_TIMEOUT_S = 20.0
MAX_BODY_BYTES = 2 * 1024 * 1024
PDF_FETCH_TIMEOUT_S = 60.0
MAX_PDF_BYTES = 32 * 1024 * 1024
TRACKING_KEYS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"}

_USER_AGENT = (
    "GeospatialIntelligence/1.0"
)
_AIA_MAX_BYTES = 64 * 1024
# hostname → extra CA bundle that includes AIA intermediates (process lifetime).
_aia_cafile_cache: dict[str, str] = {}

logger = logging.getLogger(__name__)

_T = TypeVar("_T")


def _ssl_verify() -> str | bool:
    """Use certifi CA bundle when available (fixes Windows local issuer errors)."""
    if certifi is not None:
        return certifi.where()
    return True


def _is_tls_verify_error(exc: BaseException) -> bool:
    msg = str(exc).upper()
    if "CERTIFICATE" in msg or "SSL CERT" in msg or "CERTIFICATE_VERIFY_FAILED" in msg:
        return True
    cause = getattr(exc, "__cause__", None)
    if isinstance(cause, BaseException) and cause is not exc:
        return _is_tls_verify_error(cause)
    return False


def _leaf_der_unverified(hostname: str, port: int = 443) -> bytes:
    """Read the server leaf cert without verifying (for AIA lookup only)."""
    ctx = ssl._create_unverified_context()
    with socket.create_connection((hostname, port), timeout=10) as sock:
        with ctx.wrap_socket(sock, server_hostname=hostname) as ssock:
            der = ssock.getpeercert(binary_form=True)
    if not der:
        raise OSError("No peer certificate")
    return der


def _ca_issuer_urls_from_der(der: bytes) -> list[str]:
    """caIssuers URLs from Authority Information Access (if cryptography is present)."""
    try:
        from cryptography import x509
        from cryptography.x509.oid import ExtensionOID
    except ImportError:
        return []
    try:
        cert = x509.load_der_x509_certificate(der)
        aia = cert.extensions.get_extension_for_oid(
            ExtensionOID.AUTHORITY_INFORMATION_ACCESS
        ).value
    except Exception:  # noqa: BLE001
        return []
    urls: list[str] = []
    for desc in aia:
        if desc.access_method.dotted_string != "1.3.6.1.5.5.7.48.2":
            continue
        loc = getattr(desc.access_location, "value", None)
        if isinstance(loc, str) and loc.startswith(("http://", "https://")):
            urls.append(loc)
    return urls


def _cert_bytes_to_pem(body: bytes) -> bytes | None:
    raw = body or b""
    if raw.lstrip().startswith(b"-----BEGIN") and b"CERTIFICATE" in raw:
        return raw
    try:
        from cryptography import x509
        from cryptography.hazmat.primitives.serialization import Encoding

        cert = x509.load_der_x509_certificate(raw)
        return cert.public_bytes(Encoding.PEM)
    except Exception:  # noqa: BLE001
        return None


async def _aia_cafile_for_host(hostname: str) -> str | None:
    """
    Some .gov / nginx hosts omit the intermediate CA. Browsers fetch it via AIA;
    OpenSSL does not. Download caIssuers and append to certifi for a retry.
    """
    host = (hostname or "").strip().lower()
    if not host or _host_is_blocked(host):
        return None
    cached = _aia_cafile_cache.get(host)
    if cached and os.path.isfile(cached):
        return cached
    try:
        der = await asyncio.to_thread(_leaf_der_unverified, host)
    except Exception:  # noqa: BLE001
        logger.warning("docs_ai_fetch: could not read leaf cert for AIA (%s)", host)
        return None
    issuer_urls = _ca_issuer_urls_from_der(der)
    if not issuer_urls:
        return None
    pems: list[bytes] = []
    for raw_url in issuer_urls[:3]:
        try:
            try:
                safe = assert_url_safe_for_fetch(raw_url)
            except ValueError:
                continue
            async with httpx.AsyncClient(
                timeout=15.0,
                follow_redirects=True,
                verify=_ssl_verify(),
            ) as client:
                res = await client.get(safe, headers={"User-Agent": _USER_AGENT})
            if res.status_code >= 400 or not res.content:
                continue
            if len(res.content) > _AIA_MAX_BYTES:
                continue
            pem = _cert_bytes_to_pem(res.content)
            if pem:
                pems.append(pem)
        except Exception:  # noqa: BLE001
            continue
    if not pems:
        return None
    base = b""
    ca_path = _ssl_verify()
    if isinstance(ca_path, str) and os.path.isfile(ca_path):
        with open(ca_path, "rb") as fh:
            base = fh.read()
    fd, path = tempfile.mkstemp(prefix="docsai-aia-", suffix=".pem")
    os.close(fd)
    with open(path, "wb") as fh:
        fh.write(base + b"\n" + b"\n".join(pems))
    _aia_cafile_cache[host] = path
    logger.info("docs_ai_fetch: cached AIA intermediate CA for %s", host)
    return path


async def _fetch_with_tls_retry(
    request_url: str, do_fetch: Callable[[str | bool], Awaitable[_T]]
) -> _T:
    verify = _ssl_verify()
    try:
        return await do_fetch(verify)
    except httpx.ConnectError as exc:
        if not _is_tls_verify_error(exc):
            raise
        host = urlparse(request_url).hostname or ""
        extra = await _aia_cafile_for_host(host) if host else None
        if not extra:
            raise
        logger.info(
            "docs_ai_fetch: TLS verify failed for %s; retrying with AIA CA",
            host,
        )
        return await do_fetch(extra)


@dataclass
class FetchResult:
    request_url: str
    final_url: str
    content_type: str
    text: str | None
    body: bytes
    status_code: int


def normalize_url(url: str) -> str | None:
    """Lowercase host, strip trailing slash, drop tracking params, stable query order."""
    raw = (url or "").strip()
    if not raw:
        return None
    if raw.startswith(("javascript:", "data:", "mailto:", "tel:")):
        return None
    if not re.match(r"^https?://", raw, re.I):
        raw = "https://" + raw
    try:
        parsed = urlparse(raw)
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https"):
        return None
    host = (parsed.hostname or "").lower()
    if not host:
        return None
    # Drop printer / pretty-print style paths as open-original targets later
    path = parsed.path or "/"
    if re.search(r"/(print|pretty-print|printable)(/|$)", path, re.I):
        return None
    # Strip trailing slash (except root)
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")
    query_pairs = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in TRACKING_KEYS and not k.lower().startswith("utm_")
    ]
    query_pairs.sort(key=lambda kv: (kv[0], kv[1]))
    query = urlencode(query_pairs, doseq=True)
    netloc = host
    if parsed.port and not (
        (parsed.scheme == "http" and parsed.port == 80)
        or (parsed.scheme == "https" and parsed.port == 443)
    ):
        netloc = f"{host}:{parsed.port}"
    return urlunparse((parsed.scheme.lower(), netloc, path or "/", "", query, ""))


def _host_is_blocked(hostname: str) -> bool:
    host = hostname.lower().strip(".")
    if host in {"localhost", "metadata.google.internal"}:
        return True
    if host.endswith(".local") or host.endswith(".internal"):
        return True
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        # hostname — resolve check happens at connect; block obvious literals
        return False
    return ip_is_blocked(ip)


def assert_url_safe_for_fetch(url: str) -> str:
    """Validate + normalize; raise ValueError if SSRF-risky or unusable."""
    norm = normalize_url(url)
    if not norm:
        raise ValueError("Invalid or unsupported URL")
    parsed = urlparse(norm)
    host = parsed.hostname or ""
    if _host_is_blocked(host):
        raise ValueError("URL host is not allowed")
    return norm


async def fetch_url(url: str) -> FetchResult:
    """Fetch with redirect follow, timeout, and body cap."""
    request_url = assert_url_safe_for_fetch(url)
    headers = {
        "User-Agent": _USER_AGENT,
        "Accept": "text/html,application/xhtml+xml,application/pdf,*/*;q=0.8",
    }

    async def do_fetch(verify: str | bool) -> FetchResult:
        async with httpx.AsyncClient(
            timeout=FETCH_TIMEOUT_S,
            follow_redirects=True,
            max_redirects=8,
            headers=headers,
            verify=verify,
        ) as client:
            async with client.stream("GET", request_url) as response:
                final = str(response.url)
                final_host = urlparse(final).hostname or ""
                if _host_is_blocked(final_host):
                    raise ValueError("Redirect target host is not allowed")
                chunks: list[bytes] = []
                total = 0
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    if total > MAX_BODY_BYTES:
                        break
                    chunks.append(chunk)
                body = b"".join(chunks)[:MAX_BODY_BYTES]
                ctype = (response.headers.get("content-type") or "").split(";")[0].strip().lower()
                text: str | None = None
                if "html" in ctype or "xml" in ctype or ctype.startswith("text/"):
                    text = body.decode("utf-8", errors="replace")
                elif not ctype:
                    head = body[:200].lstrip().lower()
                    if head.startswith(b"<!doctype") or head.startswith(b"<html") or b"<html" in head:
                        text = body.decode("utf-8", errors="replace")
                        ctype = "text/html"
                return FetchResult(
                    request_url=request_url,
                    final_url=normalize_url(final) or final,
                    content_type=ctype or "application/octet-stream",
                    text=text,
                    body=body,
                    status_code=response.status_code,
                )

    try:
        return await _fetch_with_tls_retry(request_url, do_fetch)
    except httpx.ConnectError as exc:
        if _is_tls_verify_error(exc):
            raise ValueError(
                "SSL certificate verification failed for this URL "
                "(corporate proxy or incomplete CA chain)."
            ) from exc
        raise ValueError(f"Could not connect: {exc}") from exc
    except httpx.HTTPError as exc:
        raise ValueError(f"Fetch failed: {exc}") from exc


_BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
)

_CITATION_PDF_META = (
    re.compile(
        r'<meta[^>]+name=["\']citation_pdf_url["\'][^>]*content=["\']([^"\']+)["\']',
        re.I,
    ),
    re.compile(
        r'<meta[^>]+content=["\']([^"\']+)["\'][^>]*name=["\']citation_pdf_url["\']',
        re.I,
    ),
)
_LINK_PDF = (
    re.compile(
        r'<link[^>]+type=["\']application/pdf["\'][^>]*href=["\']([^"\']+)["\']',
        re.I,
    ),
    re.compile(
        r'<link[^>]+href=["\']([^"\']+)["\'][^>]*type=["\']application/pdf["\']',
        re.I,
    ),
)
_EMBED_PDF = re.compile(
    r'<(?:embed|iframe)[^>]+src=["\']([^"\']+)["\']',
    re.I,
)
_OBJECT_PDF = re.compile(r'<object[^>]+data=["\']([^"\']+)["\']', re.I)
_ANCHOR_HREF = re.compile(r'<a[^>]+href=["\']([^"\']+)["\']', re.I)


def looks_like_pdf_url(url: str) -> bool:
    """True when the URL is likely a PDF (path, /pdf/, or query flags)."""
    raw = (url or "").strip()
    if not raw:
        return False
    try:
        parsed = urlparse(raw)
    except ValueError:
        return bool(re.search(r"\.pdf(\?|#|$)", raw, re.I))
    path = (parsed.path or "").lower()
    if path.endswith(".pdf") or ".pdf/" in path:
        return True
    parts = [p for p in path.split("/") if p]
    if "pdf" in parts or any(p.endswith(".pdf") for p in parts):
        return True
    q = (parsed.query or "").lower()
    if re.search(
        r"(?:^|&)(?:type|format|filetype|file_type|ft)="
        r"(?:application(?:%2f|/)pdf|pdf)(?:&|$)",
        q,
    ):
        return True
    if re.search(r"(?:^|&)(?:filename|file)=[^&]*\.pdf(?:&|$)", q):
        return True
    return False


def _abs_http_url(href: str, base_url: str) -> str | None:
    raw = (href or "").strip()
    if not raw or raw.startswith(("javascript:", "data:", "mailto:", "#")):
        return None
    try:
        return urljoin(base_url, raw)
    except ValueError:
        return None


def pdf_href_from_html(html: str, base_url: str) -> str | None:
    """Best-effort PDF URL from a landing/viewer HTML page."""
    if not html or not base_url:
        return None
    snippet = html[:200_000]

    def first_pdf(patterns: tuple[re.Pattern[str], ...]) -> str | None:
        for pat in patterns:
            for match in pat.finditer(snippet):
                abs_url = _abs_http_url(match.group(1), base_url)
                if abs_url and looks_like_pdf_url(abs_url):
                    return abs_url
        return None

    found = first_pdf(_CITATION_PDF_META) or first_pdf(_LINK_PDF)
    if found:
        return found
    for match in _EMBED_PDF.finditer(snippet):
        abs_url = _abs_http_url(match.group(1), base_url)
        if abs_url and looks_like_pdf_url(abs_url):
            return abs_url
    for match in _OBJECT_PDF.finditer(snippet):
        abs_url = _abs_http_url(match.group(1), base_url)
        if abs_url and looks_like_pdf_url(abs_url):
            return abs_url
    for match in _ANCHOR_HREF.finditer(snippet):
        abs_url = _abs_http_url(match.group(1), base_url)
        if abs_url and looks_like_pdf_url(abs_url):
            return abs_url
    return None


def _pdf_payload(body: bytes) -> bytes:
    raw = body or b""
    if raw.startswith(b"\xef\xbb\xbf"):
        raw = raw[3:]
    return raw.lstrip()


def _looks_html(body: bytes, content_type: str) -> bool:
    ctype = (content_type or "").lower()
    if "html" in ctype:
        return True
    head = (body or b"").lstrip()[:200].lower()
    return head.startswith(b"<!doctype") or head.startswith(b"<html") or b"<html" in head


async def fetch_pdf(url: str) -> FetchResult:
    """Fetch a remote PDF for the Stage 2 native viewer (larger body cap)."""
    current = assert_url_safe_for_fetch(url)
    seen: set[tuple[str, bool]] = set()
    last_error = "URL did not return a PDF"
    browser_ua = False

    for _ in range(4):
        key = (current, browser_ua)
        if key in seen:
            break
        seen.add(key)
        try:
            result = await _fetch_pdf_once(current, browser_ua=browser_ua)
        except ValueError as exc:
            last_error = str(exc)
            if not browser_ua and (
                "(403)" in last_error
                or "(401)" in last_error
                or "(406)" in last_error
            ):
                browser_ua = True
                continue
            raise
        payload = _pdf_payload(result.body)
        if payload[:5] == b"%PDF-":
            return FetchResult(
                request_url=result.request_url,
                final_url=result.final_url,
                content_type="application/pdf",
                text=None,
                body=payload,
                status_code=result.status_code,
            )
        if _looks_html(result.body, result.content_type):
            html = result.body.decode("utf-8", errors="replace")
            nxt = pdf_href_from_html(html, result.final_url or current)
            if nxt:
                try:
                    nxt_safe = assert_url_safe_for_fetch(nxt)
                except ValueError:
                    nxt_safe = ""
                if nxt_safe and (nxt_safe, browser_ua) not in seen:
                    current = nxt_safe
                    continue
            if not browser_ua:
                browser_ua = True
                continue
            last_error = "URL did not return a PDF (HTML landing page, no file link)"
            break
        last_error = "URL did not return a PDF"
        if not browser_ua:
            browser_ua = True
            continue
        break
    raise ValueError(last_error)


async def _fetch_pdf_once(url: str, *, browser_ua: bool = False) -> FetchResult:
    request_url = assert_url_safe_for_fetch(url)
    parsed = urlparse(request_url)
    referer = f"{parsed.scheme}://{parsed.netloc}/" if parsed.scheme and parsed.netloc else ""
    headers = {
        "User-Agent": _BROWSER_UA if browser_ua else _USER_AGENT,
        "Accept": "application/pdf,text/html,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.8",
    }
    if referer:
        headers["Referer"] = referer

    async def do_fetch(verify: str | bool) -> FetchResult:
        async with httpx.AsyncClient(
            timeout=PDF_FETCH_TIMEOUT_S,
            follow_redirects=True,
            max_redirects=8,
            headers=headers,
            verify=verify,
        ) as client:
            async with client.stream("GET", request_url) as response:
                final = str(response.url)
                final_host = urlparse(final).hostname or ""
                if _host_is_blocked(final_host):
                    raise ValueError("Redirect target host is not allowed")
                if response.status_code >= 400:
                    raise ValueError(f"PDF fetch failed ({response.status_code})")
                chunks: list[bytes] = []
                total = 0
                truncated = False
                async for chunk in response.aiter_bytes():
                    total += len(chunk)
                    if total > MAX_PDF_BYTES:
                        truncated = True
                        break
                    chunks.append(chunk)
                body = b"".join(chunks)
                if truncated:
                    raise ValueError("PDF exceeds the 32 MB fetch limit")
                if not body:
                    raise ValueError("Empty PDF response")
                ctype = (response.headers.get("content-type") or "").split(";")[0].strip().lower()
                return FetchResult(
                    request_url=request_url,
                    final_url=normalize_url(final) or final,
                    content_type=ctype or "application/octet-stream",
                    text=None,
                    body=body,
                    status_code=response.status_code,
                )

    try:
        return await _fetch_with_tls_retry(request_url, do_fetch)
    except httpx.ConnectError as exc:
        if _is_tls_verify_error(exc):
            raise ValueError(
                "SSL certificate verification failed for this URL "
                "(corporate proxy or incomplete CA chain)."
            ) from exc
        raise ValueError(f"Could not connect: {exc}") from exc
    except httpx.HTTPError as exc:
        raise ValueError(f"PDF fetch failed: {exc}") from exc
