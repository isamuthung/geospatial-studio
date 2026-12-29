"""A plug-in run's inputs stay when they are not on the map board."""

from types import SimpleNamespace

from app.services.workspace import layers_board_cleanup_would_drop


def test_plugin_inputs_missing_from_the_board_are_kept():
    parcels = "94a62b42-7da2-44c5-bae2-1e9fe5a9b0c9"
    buildings = "99b208a3-6169-4cc5-84fd-f1a52be99cdb"
    layers = [
        SimpleNamespace(
            id=parcels,
            status="clipped",
            catalog_source_id="la-parcels",
            layer_key=None,
            dimension=None,
            feature_count=2558,
        ),
        SimpleNamespace(
            id=buildings,
            status="clipped",
            catalog_source_id=None,
            layer_key=f"service:microsoft-buildings:{parcels}",
            dimension="service",
            feature_count=2394,
        ),
        SimpleNamespace(
            id="elevation",
            status="staged",
            catalog_source_id="dem",
            layer_key=None,
            dimension=None,
            feature_count=0,
        ),
        SimpleNamespace(
            id="canopy",
            status="staged",
            catalog_source_id="canopy",
            layer_key=None,
            dimension=None,
            feature_count=0,
        ),
        SimpleNamespace(
            id="land-cover",
            status="staged",
            catalog_source_id="land-cover",
            layer_key=None,
            dimension=None,
            feature_count=0,
        ),
        SimpleNamespace(
            id="scores",
            status="clipped",
            catalog_source_id=None,
            layer_key="plugin:example:parcel_profile:run_1",
            dimension="plugin",
            feature_count=2558,
        ),
    ]
    # The run put only the result layer on the map.
    dropped = layers_board_cleanup_would_drop(layers, {"scores"})
    assert dropped == []
