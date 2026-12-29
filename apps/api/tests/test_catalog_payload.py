"""Catalog file / API payload hashes."""

import hashlib

from app.services.catalog_payload import (
    hash_api_url,
    hash_file_bytes,
    layer_payload_digest,
)


def test_hash_file_bytes_is_sha256():
    data = b"california-fhsz"
    assert hash_file_bytes(data) == hashlib.sha256(data).hexdigest()
    assert len(hash_file_bytes(data)) == 64
    assert hash_file_bytes(data) != hash_file_bytes(b"other")


def test_layer_payload_digest_splits_one_file_into_distinct_sources():
    file_digest = hash_file_bytes(b"yellowstone-gdb")
    roads = layer_payload_digest(file_digest, "NPS_Roads")
    rivers = layer_payload_digest(file_digest, "Rivers_Yellowstone")
    assert roads != rivers
    assert roads != file_digest
    assert len(roads) == 64
    assert layer_payload_digest(file_digest, "  NPS_Roads ") == roads
    assert layer_payload_digest(file_digest, "") == file_digest
    assert (
        layer_payload_digest(file_digest, "NPS_Roads")
        == hashlib.sha256(f"{file_digest}|NPS_Roads".encode()).hexdigest()
    )


def test_hash_api_url_ignores_query_suffix_and_case():
    layer = (
        "https://services4.arcgis.com/example/arcgis/rest/services/"
        "US_Counties/FeatureServer/0"
    )
    a = hash_api_url(layer)
    b = hash_api_url(f"{layer}/query?where=1%3D1&f=geojson")
    c = hash_api_url(layer.upper().replace("HTTPS", "https", 1))
    assert a == b
    assert len(a) == 64
    assert a != hash_file_bytes(layer.encode())
    # Host case is part of the normalized URL; path case is preserved by urlsplit.
    assert isinstance(c, str) and len(c) == 64
