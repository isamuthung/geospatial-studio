"""A layer is encoded once, then answered from memory or with a short 304."""

import gzip
import json
from uuid import UUID

import pytest
from starlette.requests import Request

from app.services import layer_response_cache as cache

PID = UUID(int=1)


def _request(**headers):
    return Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/",
            "query_string": b"",
            "headers": [(k.replace("_", "-").encode(), v.encode()) for k, v in headers.items()],
        }
    )


async def _ask(monkeypatch, version, built, layer, **headers):
    async def fingerprint(*_args):
        return version

    async def build():
        built.append(1)
        return {"features": [len(built)]}

    monkeypatch.setattr(cache, "layer_fingerprint", fingerprint)
    return await cache.cached_layer_json(
        _request(**headers), None, project_id=PID, layer_id=layer, variant="map", build=build
    )


@pytest.mark.asyncio
async def test_reuse_recheck_and_rebuild(monkeypatch):
    built, layer = [], UUID(int=10)
    first = await _ask(monkeypatch, "v1", built, layer)
    second = await _ask(monkeypatch, "v1", built, layer)
    assert json.loads(first.body) == json.loads(second.body) == {"features": [1]}
    assert len(built) == 1

    same = await _ask(monkeypatch, "v1", built, layer, if_none_match=first.headers["etag"])
    assert (same.status_code, same.body) == (304, b"")

    changed = await _ask(monkeypatch, "v2", built, layer, if_none_match=first.headers["etag"])
    assert changed.status_code == 200
    assert json.loads(changed.body) == {"features": [2]}


@pytest.mark.asyncio
async def test_a_layer_without_rows_is_never_kept(monkeypatch):
    built, layer = [], UUID(int=11)
    reply = await _ask(monkeypatch, None, built, layer)
    await _ask(monkeypatch, None, built, layer)
    assert len(built) == 2
    assert "etag" not in reply.headers


@pytest.mark.asyncio
async def test_a_gzip_answer_says_it_is_gzip(monkeypatch):
    reply = await _ask(monkeypatch, "v1", [], UUID(int=12), accept_encoding="gzip")
    assert reply.headers["content-encoding"] == "gzip"
    assert json.loads(gzip.decompress(reply.body)) == {"features": [1]}
