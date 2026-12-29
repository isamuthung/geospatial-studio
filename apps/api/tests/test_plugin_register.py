"""A manifest supplies the catalog identity. A bad id is refused."""

import pytest

from app.plugins.manifest import ManifestError, parse_manifest
from app.routers.plugins import identity_from_manifest
from tests.test_plugin_manifest import _manifest


def test_manifest_becomes_the_catalog_entry():
    manifest = parse_manifest(
        _manifest(
            contract_version="0.2.0",
            id="canopy-profile",
            name="Canopy Profile",
            description="A generic profile.",
            version="0.2.1",
        )
    )
    identity = identity_from_manifest(manifest, "https://plugins.example/canopy")
    assert identity["slug"] == "canopy-profile"
    assert identity["name"] == "Canopy Profile"
    assert identity["description"] == "A generic profile."
    assert identity["version"] == "0.2.1"
    assert identity["default_base_url"] == "https://plugins.example/canopy"


def test_manifest_id_must_be_a_slug():
    manifest = parse_manifest(_manifest(id="has a space"))
    with pytest.raises(ManifestError, match="plug-in id"):
        identity_from_manifest(manifest, "http://localhost:8100")
