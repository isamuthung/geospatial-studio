"""Hosted plug-in results sites: zip safety, access, range reads, and response headers."""

import io
import stat
import zipfile
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.config import get_settings
from app.db import get_db
from app.plugins.site_bundle import (
    SiteBundleError,
    bundle_is_site,
    decide_access,
    extract_site_files,
    inspect_index,
    publish_site,
    security_headers,
    share_record,
    slice_bytes,
)
from app.routers import plugin_results
from app.services.artifact_storage import LocalArtifactStorage

OWNER = "a" * 32
HTML = """<!doctype html>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<script src="http://evil.example/steal.js"></script>
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css">
<style>body{margin:0}</style>
<script>console.log(1)</script>
"""


def _zip(members: list[tuple[str, bytes, int | None]]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data, mode in members:
            info = zipfile.ZipInfo(name)
            if mode is not None:
                info.external_attr = mode << 16
            archive.writestr(info, data)
    return buffer.getvalue()


def _site(extra: tuple[str, bytes] | None = None) -> bytes:
    members = [("index.html", b"<html>ok</html>", None), ("data/layer.js", b"1", None)]
    if extra:
        members.append((extra[0], extra[1], None))
    return _zip(members)


def test_extract_keeps_root_files():
    files = dict(extract_site_files(_site()))
    assert set(files) == {"index.html", "data/layer.js"}
    assert bundle_is_site({"kind": "bundle"}, _site()) is True
    assert bundle_is_site({"kind": "site"}, _zip([("nested/index.html", b"x", None)])) is True
    assert bundle_is_site({}, _zip([("nested/index.html", b"x", None)])) is False


@pytest.mark.parametrize(
    "name",
    ["../evil.txt", "/etc/passwd", "C:/Windows/note.txt", "data/../../outside.txt"],
)
def test_extract_rejects_zip_slip(name: str):
    blob = _site((name, b"nope"))
    with pytest.raises(SiteBundleError):
        extract_site_files(blob)


def test_extract_rejects_symlink():
    blob = _zip(
        [
            ("index.html", b"ok", None),
            ("link", b"../secret", stat.S_IFLNK | 0o777),
        ]
    )
    with pytest.raises(SiteBundleError):
        extract_site_files(blob)


def test_extract_rejects_a_missing_root_index():
    with pytest.raises(SiteBundleError):
        extract_site_files(_zip([("readme.txt", b"hi", None)]))


@pytest.mark.asyncio
async def test_publish_writes_only_under_the_run_prefix(tmp_path):
    storage = LocalArtifactStorage(str(tmp_path))
    meta = await publish_site(
        storage,
        run_id="run_ok",
        user_id="user-1",
        zip_key="plugin-runs/run_ok/site.zip",
        item={"kind": "site", "label": "Results site", "contains_property_data": True},
        data=_site(),
    )
    written = {path.relative_to(tmp_path).as_posix() for path in tmp_path.rglob("*") if path.is_file()}
    assert written == {"plugin-sites/run_ok/data/layer.js", "plugin-sites/run_ok/index.html"}
    assert meta["containsPropertyData"] is True
    with pytest.raises(SiteBundleError):
        await publish_site(
            storage,
            run_id="run_bad",
            user_id="user-1",
            zip_key="plugin-runs/run_bad/site.zip",
            item={"kind": "site"},
            data=_site(("../evil.txt", b"nope")),
        )
    assert not (tmp_path / "evil.txt").exists()
    assert not (tmp_path / "plugin-sites" / "run_bad").exists()


def test_access_is_owner_or_unlisted_share():
    meta = {
        "ready": True,
        "ownerToken": OWNER,
        "ownerUserId": "user-1",
        "share": {"token": "b" * 32, "sharedBy": "user-1"},
    }
    assert decide_access(meta, token=None, user_id="user-1") == "owner"
    assert decide_access(meta, token=OWNER, user_id=None) == "owner"
    assert decide_access(meta, token="b" * 32, user_id=None) == "share"
    with pytest.raises(PermissionError):
        decide_access(meta, token=None, user_id="user-2")
    with pytest.raises(PermissionError):
        decide_access(meta, token="c" * 32, user_id=None)
    with pytest.raises(PermissionError):
        decide_access(meta, token=None, user_id=None)
    private = {**meta, "share": None}
    with pytest.raises(PermissionError):
        decide_access(private, token="b" * 32, user_id=None)


def test_share_records_who_confirmed_property_data():
    meta = {"containsPropertyData": True, "share": None}
    with pytest.raises(PermissionError):
        share_record(meta, user_id="user-1", acknowledge=False, now="t1")
    created = share_record(meta, user_id="user-1", acknowledge=True, now="t1")
    assert created["sharedBy"] == "user-1"
    again = share_record({**meta, "share": created}, user_id="user-2", acknowledge=True, now="t2")
    assert again["sharedBy"] == "user-1"
    assert again["token"] == created["token"]


def test_range_requests():
    status, body, headers = slice_bytes(b"abcdefghij", "bytes=2-5")
    assert status == 206
    assert body == b"cdef"
    assert headers["Content-Range"] == "bytes 2-5/10"
    assert headers["Accept-Ranges"] == "bytes"
    status, body, headers = slice_bytes(b"abcdefghij", "bytes=8-")
    assert body == b"ij"
    status, body, _headers = slice_bytes(b"abcdefghij", "bytes=-3")
    assert body == b"hij"
    status, body, headers = slice_bytes(b"abcdefghij", "bytes=20-30")
    assert status == 416
    assert body == b""
    assert headers["Content-Range"] == "bytes */10"


def test_headers_pin_cdn_hosts_from_index_html():
    hosts, script_hashes, style_hashes = inspect_index(HTML)
    assert hosts == ["https://unpkg.com"]
    assert script_hashes and style_hashes
    headers = security_headers(
        {
            "runId": "run_ok",
            "cdnHosts": hosts,
            "scriptHashes": script_hashes,
            "styleHashes": style_hashes,
        },
        origin="http://localhost:3000",
    )
    policy = headers["Content-Security-Policy"]
    script = policy.split(";")[1]
    assert "http://localhost:3000/plugin-results/run_ok/" in script
    assert "https://unpkg.com" in script
    assert "sha256-" in script
    assert "evil.example" not in policy
    assert "'unsafe-inline'" not in policy
    assert "X-Frame-Options" not in headers
    assert headers["X-Content-Type-Options"] == "nosniff"
    assert headers["Referrer-Policy"] == "no-referrer"
    assert "frame-ancestors http://localhost:3000 http://127.0.0.1:3000" in policy


def test_hosted_csp_allows_maplibre_blob_workers():
    """MapLibre's tile worker is a blob: URL, and its images use data: and blob:."""
    headers = security_headers(
        {"runId": "run_ok", "cdnHosts": ["https://unpkg.com"], "scriptHashes": [], "styleHashes": []},
        origin="http://localhost:3000",
    )
    policy = headers["Content-Security-Policy"]
    assert "worker-src 'self' blob:" in policy
    assert "child-src blob:" in policy
    assert "img-src 'self' data: blob:" in policy
    ofm = "https://tiles.openfreemap.org"
    assert ofm in policy.split("img-src", 1)[1].split(";", 1)[0]
    assert ofm in policy.split("connect-src", 1)[1].split(";", 1)[0]
    assert ofm not in policy.split("script-src", 1)[1].split(";", 1)[0]
    assert "basemaps.cartocdn.com" not in policy
    assert "frame-src 'none'" in policy
    assert "X-Frame-Options" not in headers


@pytest.fixture
def client(tmp_path, monkeypatch):
    storage = LocalArtifactStorage(str(tmp_path))
    import asyncio

    asyncio.run(storage.put("plugin-sites/run_ok/data.bin", b"abcdefghij", "application/octet-stream"))
    asyncio.run(storage.put("plugin-sites/run_ok/index.html", b"<html>ok</html>", "text/html"))
    meta = {
        "ready": True,
        "runId": "run_ok",
        "ownerToken": OWNER,
        "ownerUserId": "user-1",
        "cdnHosts": ["https://unpkg.com"],
        "scriptHashes": ["'sha256-abc'"],
        "styleHashes": [],
        "share": {"token": "b" * 32, "sharedBy": "user-1"},
    }
    row = SimpleNamespace(id="run_ok", result_site_json=meta, user_id="user-1", project_id="p")

    async def fake_load(_db, run_id):
        return row if run_id == "run_ok" else None

    monkeypatch.setattr(plugin_results, "load_run", fake_load)
    monkeypatch.setattr(plugin_results, "get_artifact_storage", lambda: storage)
    app = FastAPI()
    app.include_router(plugin_results.router)

    async def _no_db():
        yield None

    app.dependency_overrides[get_db] = _no_db
    return TestClient(app)


def test_token_route_serves_a_range_and_rejects_other_callers(client):
    wrong = client.get(f"/plugin-results/run_ok/s/{'c' * 32}/data.bin", headers={"Range": "bytes=0-3"})
    assert wrong.status_code == 404
    ok = client.get(
        f"/plugin-results/run_ok/s/{OWNER}/data.bin",
        headers={"Range": "bytes=0-3", "Sec-Fetch-Dest": "empty"},
    )
    assert ok.status_code == 206
    assert ok.content == b"abcd"
    assert ok.headers["content-range"] == "bytes 0-3/10"
    assert ok.headers["accept-ranges"] == "bytes"
    assert "content-security-policy" in ok.headers
    assert "worker-src 'self' blob:" in ok.headers["content-security-policy"]
    assert "child-src blob:" in ok.headers["content-security-policy"]
    assert "x-frame-options" not in ok.headers
    assert ok.headers["x-content-type-options"] == "nosniff"
    shared = client.get(f"/plugin-results/run_ok/s/{'b' * 32}/data.bin", headers={"Range": "bytes=0-0"})
    assert shared.status_code == 206
    assert shared.content == b"a"


def test_html_document_redirects_into_the_viewer(client):
    opened = client.get(f"/plugin-results/run_ok/s/{OWNER}/index.html", follow_redirects=False)
    assert opened.status_code == 302
    web = get_settings().public_web_url.rstrip("/")
    assert opened.headers["location"] == f"{web}/plugin-results/run_ok/view?t={OWNER}"
    framed = client.get(
        f"/plugin-results/run_ok/s/{OWNER}/index.html",
        headers={"Sec-Fetch-Dest": "iframe"},
    )
    assert framed.status_code == 200
    assert framed.headers["content-type"].startswith("text/html")
    ancestors = framed.headers["content-security-policy"]
    assert "frame-ancestors" in ancestors
    assert web in ancestors
    assert "frame-ancestors 'self'" not in ancestors
