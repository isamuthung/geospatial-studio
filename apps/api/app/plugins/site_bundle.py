"""Host a plug-in results site from a bundle zip.

A site is an outputs.bundles entry with kind "site", or an older bundle whose zip
has index.html at its root. Extraction rejects absolute paths, parent segments,
symlinks, and archives over the size cap. Nothing is written outside the run prefix.
"""

from __future__ import annotations

import base64
import hashlib
import io
import re
import secrets
import stat
import zipfile
from html.parser import HTMLParser
from urllib.parse import urlsplit

from app.services.artifact_storage import ArtifactStorage

MAX_SITE_BYTES = 512 * 1024 * 1024
MAX_SITE_FILES = 8_000
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{20,200}$")
_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")

_CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".geojson": "application/geo+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".woff2": "font/woff2",
    ".pmtiles": "application/octet-stream",
    ".pbf": "application/octet-stream",
    ".mvt": "application/vnd.mapbox-vector-tile",
}


class SiteBundleError(Exception):
    pass


class RangeNotSatisfiable(Exception):
    def __init__(self, size: int) -> None:
        self.size = size


def bundle_is_site(item: dict, data: bytes) -> bool:
    """True when this bundle should be hosted as a site."""
    kind = str(item.get("kind") or "").strip().lower()
    if kind == "site":
        return True
    if kind not in {"", "bundle"}:
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return any(_is_root_index(info.filename) for info in archive.infolist())
    except zipfile.BadZipFile:
        return False


def extract_site_files(data: bytes) -> list[tuple[str, bytes]]:
    """Return (relative path, bytes) for a safe site zip. Raises SiteBundleError."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise SiteBundleError("The bundle is not a zip archive.") from exc
    files: list[tuple[str, bytes]] = []
    total = 0
    seen: set[str] = set()
    with archive:
        for info in archive.infolist():
            if info.is_dir() or info.filename.endswith("/"):
                _relpath(info.filename.rstrip("/"))
                continue
            if info.flag_bits & 0x1:
                raise SiteBundleError("Encrypted zip entries are not allowed.")
            if _is_symlink(info):
                raise SiteBundleError("Symlinks are not allowed.")
            rel = _relpath(info.filename)
            if rel in seen:
                raise SiteBundleError("The bundle repeats a path.")
            seen.add(rel)
            total += max(0, info.file_size)
            if total > MAX_SITE_BYTES or len(seen) > MAX_SITE_FILES:
                raise SiteBundleError("The bundle is larger than the site limit.")
            blob = archive.read(info)
            total += max(0, len(blob) - max(0, info.file_size))
            if total > MAX_SITE_BYTES:
                raise SiteBundleError("The bundle is larger than the site limit.")
            files.append((rel, blob))
    if "index.html" not in seen:
        raise SiteBundleError("The bundle has no index.html at its root.")
    return files


def site_object_key(run_id: str, rel: str) -> str:
    clean = _relpath(rel)
    return f"plugin-sites/{run_id}/{clean}"


async def publish_site(
    storage: ArtifactStorage,
    *,
    run_id: str,
    user_id: str,
    zip_key: str,
    item: dict,
    data: bytes,
) -> dict:
    """Store the site and return the metadata saved on the run."""
    files = extract_site_files(data)
    html = next(blob for rel, blob in files if rel == "index.html")
    for rel, blob in files:
        await storage.put(site_object_key(run_id, rel), blob, content_type_for(rel))
    hosts, script_hashes, style_hashes = inspect_index(html.decode("utf-8", errors="replace"))
    label = str(item.get("label") or "Results map").strip() or "Results map"
    return {
        "ready": True,
        "runId": run_id,
        "label": label[:120],
        "containsPropertyData": item.get("contains_property_data") is True,
        "cdnHosts": hosts,
        "scriptHashes": script_hashes,
        "styleHashes": style_hashes,
        "ownerToken": secrets.token_urlsafe(32),
        "ownerUserId": user_id,
        "zipKey": zip_key,
        "share": None,
    }


def public_results_site(run_id: str, meta: dict | None) -> dict | None:
    """Owner-facing description. Tokens appear only inside the unlisted URLs."""
    if not isinstance(meta, dict) or meta.get("ready") is not True:
        return None
    owner = meta.get("ownerToken")
    if not isinstance(owner, str) or not owner:
        return None
    share = meta.get("share") if isinstance(meta.get("share"), dict) else None
    share_token = share.get("token") if share else None
    shared = isinstance(share_token, str) and bool(share_token)
    return {
        "available": True,
        "label": meta.get("label") or "Results map",
        "containsPropertyData": meta.get("containsPropertyData") is True,
        "shared": shared,
        "openUrl": f"/plugin-results/{run_id}/view?t={owner}",
        "shareUrl": f"/plugin-results/{run_id}/view?t={share_token}" if shared else None,
    }


def share_record(meta: dict, *, user_id: str, acknowledge: bool, now: str) -> dict:
    """The unlisted share to store. Property data must be confirmed the first time."""
    existing = meta.get("share") if isinstance(meta.get("share"), dict) else None
    if isinstance(existing, dict) and isinstance(existing.get("token"), str) and existing.get("token"):
        return existing
    if meta.get("containsPropertyData") is True and not acknowledge:
        raise PermissionError("property")
    return {"token": secrets.token_urlsafe(32), "sharedBy": user_id, "sharedAt": now}


def decide_access(meta: dict | None, *, token: str | None, user_id: str | None) -> str:
    """Return 'owner' or 'share'. Raise PermissionError when the caller may not read."""
    if not isinstance(meta, dict) or meta.get("ready") is not True:
        raise PermissionError("unavailable")
    if token:
        if not _TOKEN_RE.fullmatch(token):
            raise PermissionError("token")
        if _secret_eq(token, meta.get("ownerToken")):
            return "owner"
        share = meta.get("share") if isinstance(meta.get("share"), dict) else None
        if share and _secret_eq(token, share.get("token")):
            return "share"
        raise PermissionError("token")
    if user_id and _secret_eq(user_id, meta.get("ownerUserId")):
        return "owner"
    raise PermissionError("private")


def content_type_for(rel: str) -> str:
    dot = rel.rfind(".")
    if dot < 0:
        return "application/octet-stream"
    return _CONTENT_TYPES.get(rel[dot:].lower(), "application/octet-stream")


def resolve_range(header: str | None, size: int) -> tuple[int, int] | None:
    """Byte range inclusive, or None for the whole object. Raises RangeNotSatisfiable."""
    if header is None or header.strip() == "":
        return None
    if "," in header:
        raise RangeNotSatisfiable(size)
    match = _RANGE_RE.fullmatch(header.strip())
    if match is None:
        raise RangeNotSatisfiable(size)
    start_s, end_s = match.group(1), match.group(2)
    if start_s == "" and end_s == "":
        raise RangeNotSatisfiable(size)
    if size <= 0:
        raise RangeNotSatisfiable(size)
    if start_s == "":
        length = int(end_s)
        if length <= 0:
            raise RangeNotSatisfiable(size)
        length = min(length, size)
        return size - length, size - 1
    start = int(start_s)
    end = int(end_s) if end_s else size - 1
    if start < 0 or start >= size or end < start:
        raise RangeNotSatisfiable(size)
    return start, min(end, size - 1)


def slice_bytes(data: bytes, header: str | None) -> tuple[int, bytes, dict[str, str]]:
    """Status, body, and range headers for one object."""
    try:
        span = resolve_range(header, len(data))
    except RangeNotSatisfiable as exc:
        return 416, b"", {"Content-Range": f"bytes */{exc.size}", "Accept-Ranges": "bytes"}
    if span is None:
        return 200, data, {"Accept-Ranges": "bytes"}
    start, end = span
    return (
        206,
        data[start : end + 1],
        {
            "Accept-Ranges": "bytes",
            "Content-Range": f"bytes {start}-{end}/{len(data)}",
        },
    )


def inspect_index(html: str) -> tuple[list[str], list[str], list[str]]:
    """CDN origins, script hashes, and style hashes declared by index.html."""
    parser = _IndexScan()
    parser.feed(html)
    parser.close()
    return parser.hosts, parser.script_hashes, parser.style_hashes


def frame_ancestors(web_origin: str) -> str:
    """Origins allowed to frame the site. The site host itself is not one of them."""
    parsed = urlsplit(web_origin.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or not parsed.netloc:
        return "frame-ancestors 'none'"
    netlocs = [parsed.netloc]
    if parsed.hostname in {"localhost", "127.0.0.1"} and parsed.port:
        for host in ("localhost", "127.0.0.1"):
            netlocs.append(f"{host}:{parsed.port}")
    origins = list(dict.fromkeys(f"{parsed.scheme}://{netloc}" for netloc in netlocs))
    return "frame-ancestors " + " ".join(origins)


# OpenFreeMap hosts the results-site basemap (style, TileJSON, vector tiles,
# glyphs, sprites). Script hosts stay limited to what index.html declares.
BASEMAP_HOSTS = (
    "https://tiles.openfreemap.org",
)


def security_headers(meta: dict, *, origin: str) -> dict[str, str]:
    """Headers for a hosted file. Scripts come from this run's path and the site's CDN hosts.

    MapLibre builds its tile worker with a blob: URL. worker-src and child-src both
    allow blob: so a strict policy does not refuse that worker. img-src allows
    data: and blob: for sprite and canvas images, plus the OpenFreeMap basemap host.
    connect-src allows that same basemap host. Framing is limited to the app
    origin (frame-ancestors). X-Frame-Options is omitted because SAMEORIGIN would
    refuse the app when the site is served from another host.
    """
    run_id = str(meta.get("runId") or "")
    prefix = f"{origin.rstrip('/')}/plugin-results/{run_id}/"
    hosts = [host for host in meta.get("cdnHosts") or [] if isinstance(host, str) and host.startswith("https://")]
    script_hashes = [item for item in meta.get("scriptHashes") or [] if isinstance(item, str)]
    style_hashes = [item for item in meta.get("styleHashes") or [] if isinstance(item, str)]
    script_src = " ".join(["'self'", prefix, *script_hashes, *hosts])
    style_src = " ".join(["'self'", prefix, *style_hashes, *hosts])
    connect_src = " ".join(["'self'", prefix, *hosts, *BASEMAP_HOSTS])
    img_src = " ".join(["'self'", "data:", "blob:", prefix, *hosts, *BASEMAP_HOSTS])
    font_src = " ".join(["'self'", "data:", prefix, *hosts])
    policy = "; ".join(
        [
            "default-src 'none'",
            f"script-src {script_src}",
            f"style-src {style_src}",
            f"img-src {img_src}",
            f"font-src {font_src}",
            f"connect-src {connect_src}",
            "worker-src 'self' blob:",
            "child-src blob:",
            "frame-src 'none'",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
            frame_ancestors(origin),
        ]
    )
    return {
        "Content-Security-Policy": policy,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Cross-Origin-Resource-Policy": "cross-origin",
        "Cache-Control": "private, no-store",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range, Content-Length, Content-Type",
    }


def bundle_origin(requested: str | None, configured: str) -> str:
    """Use the browser origin when it is this app. Otherwise the configured web origin."""
    fallback = configured.rstrip("/") or "http://localhost:3000"
    if not requested:
        return fallback
    parsed = urlsplit(requested.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or not parsed.netloc:
        return fallback
    allowed = {urlsplit(fallback).hostname, "localhost", "127.0.0.1"}
    if parsed.hostname not in allowed:
        return fallback
    return f"{parsed.scheme}://{parsed.netloc}"


def _secret_eq(given: object, expected: object) -> bool:
    if not isinstance(given, str) or not isinstance(expected, str):
        return False
    if not given or len(given) != len(expected):
        return False
    return secrets.compare_digest(given, expected)


def _is_root_index(name: str) -> bool:
    return name.replace("\\", "/") in {"index.html", "./index.html"}


def _is_symlink(info: zipfile.ZipInfo) -> bool:
    mode = info.external_attr >> 16
    return stat.S_ISLNK(mode)


def _relpath(name: str) -> str:
    if not isinstance(name, str) or name == "" or "\x00" in name:
        raise SiteBundleError("The bundle has an empty path.")
    raw = name.replace("\\", "/")
    if raw.startswith("/") or re.match(r"^[A-Za-z]:", raw):
        raise SiteBundleError("Absolute paths are not allowed.")
    parts = [part for part in raw.split("/") if part not in {"", "."}]
    if not parts or any(part == ".." for part in parts) or any(":" in part for part in parts):
        raise SiteBundleError("The bundle path escapes the site.")
    return "/".join(parts)


def _hash(text: str) -> str:
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    return "'sha256-" + base64.b64encode(digest).decode("ascii") + "'"


class _IndexScan(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.hosts: list[str] = []
        self.script_hashes: list[str] = []
        self.style_hashes: list[str] = []
        self._script: list[str] | None = None
        self._style: list[str] | None = None
        self._seen: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key.lower(): value or "" for key, value in attrs}
        if tag == "script":
            src = values.get("src", "")
            kind = values.get("type", "").lower()
            if src:
                self._add_host(src)
            elif kind not in {"application/json", "application/ld+json"}:
                self._script = []
        elif tag == "link":
            self._add_host(values.get("href", ""))
        elif tag == "style":
            self._style = []

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._script is not None:
            self.script_hashes.append(_hash("".join(self._script)))
            self._script = None
        elif tag == "style" and self._style is not None:
            self.style_hashes.append(_hash("".join(self._style)))
            self._style = None

    def handle_data(self, data: str) -> None:
        if self._script is not None:
            self._script.append(data)
        if self._style is not None:
            self._style.append(data)

    def _add_host(self, url: str) -> None:
        parsed = urlsplit(url.strip())
        if parsed.scheme != "https" or not parsed.hostname or parsed.username:
            return
        host = f"https://{parsed.hostname}"
        if host not in self._seen:
            self._seen.add(host)
            self.hosts.append(host)
