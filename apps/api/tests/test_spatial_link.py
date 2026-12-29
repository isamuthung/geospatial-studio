from app.services.spatial_link import classify_spatial_link

CALFIRE = (
    "https://tiledimageservices2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/"
    "services/biosds1327_cru/ImageServer"
)
CALFIRE_ITEM = (
    "https://www.arcgis.com/home/item.html?id=58f81510e4c14b1da3c64823302f5101#overview"
)


def test_refine_keeps_image_server_ingestable():
    from app.services.spatial_link import _refine_arcgis

    found = classify_spatial_link(CALFIRE)
    refined = _refine_arcgis(
        found,
        {
            "type": "ImageServer",
            "name": "biosds1327_cru",
            "serviceDataType": "esriImageServiceDataTypeThematic",
            "tileInfo": {"format": "LERC2D"},
        },
    )
    assert refined.kind == "image_service"
    assert refined.ingestable is True
    assert refined.fetch == "live"
    assert refined.coverage == "raster"
    assert refined.label == "Live Raster"
    assert "class tiles" in refined.message
    assert refined.normalized_url == found.normalized_url


def test_image_server_starts_as_image():
    found = classify_spatial_link(CALFIRE)
    assert found.ok is True
    assert found.kind == "image_service"
    assert found.fetch == "live"
    assert found.coverage == "image"
    assert found.label == "Image"
    assert found.ingestable is True
    assert "photograph" in found.message


def test_imagery_bounds_read_web_mercator_and_geographic():
    from app.services.live_raster import imagery_bounds

    merc, bounds = imagery_bounds(
        {
            "extent": {
                "xmin": -20037508.34,
                "ymin": -20037508.34,
                "xmax": 20037508.34,
                "ymax": 20037508.34,
                "spatialReference": {"wkid": 102100},
            }
        }
    )
    assert merc is not None and bounds is not None
    assert bounds[0] < -179 and bounds[2] > 179
    merc2, bounds2 = imagery_bounds(
        {
            "extent": {
                "xmin": -120,
                "ymin": 34,
                "xmax": -118,
                "ymax": 36,
                "spatialReference": {"wkid": 4326},
            }
        }
    )
    assert bounds2 == [-120, 34, -118, 36]
    assert merc2 is not None and merc2[0] < merc2[2]


def test_refine_keeps_a_photograph_as_image():
    from app.services.spatial_link import _refine_arcgis

    found = classify_spatial_link(
        "https://naip.arcgis.com/arcgis/rest/services/NAIP/ImageServer"
    )
    refined = _refine_arcgis(
        found,
        {
            "type": "ImageServer",
            "name": "NAIP",
            "serviceDataType": "esriImageServiceDataTypeRGB",
            "tileInfo": {"format": "JPEG"},
        },
    )
    assert refined.coverage == "image"
    assert refined.label == "Image"
    assert refined.ingestable is True


def test_arcgis_item_page_is_recognized():
    found = classify_spatial_link(CALFIRE_ITEM)
    assert found.kind == "agol_item"
    assert found.ingestable is False


def test_feature_layer_stays_downloadable():
    found = classify_spatial_link(
        "https://services.arcgis.com/example/arcgis/rest/services/Counties/FeatureServer/0/query?f=json"
    )
    assert found.kind == "vector_layer"
    assert found.ingestable is True
    assert found.normalized_url.endswith("FeatureServer/0")


def test_feature_root_needs_a_layer_number():
    found = classify_spatial_link(
        "https://services.arcgis.com/example/arcgis/rest/services/Counties/FeatureServer"
    )
    assert found.kind == "feature_service"
    assert found.ingestable is False


def test_vector_tiles_wms_and_xyz_are_live():
    tiles = classify_spatial_link(
        "https://tiles.arcgis.com/tiles/example/arcgis/rest/services/Roads/VectorTileServer"
    )
    assert tiles.kind == "vector_tiles"
    assert tiles.coverage == "vector_tiles"
    assert tiles.ingestable is False
    wms = classify_spatial_link(
        "https://example.com/geoserver/wms?service=WMS&request=GetCapabilities"
    )
    assert wms.kind == "wms"
    assert wms.fetch == "live"
    xyz = classify_spatial_link("https://tiles.example.com/{z}/{x}/{y}.png")
    assert xyz.kind == "xyz"
    assert xyz.ingestable is False


def test_plain_webpage_is_rejected():
    found = classify_spatial_link("https://example.com/about")
    assert found.ok is False
    assert found.ingestable is False
