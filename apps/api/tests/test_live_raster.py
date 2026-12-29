import numpy as np
from shapely.geometry import box

from app.services.live_raster import (
    compact_legend,
    encode_rgba_png,
    legend_lookup,
    mask_rgba_outside_geom,
    paint_classes,
    pick_lod,
    tile_misses_mask,
)


def test_class_table_becomes_default_colors():
    table = {
        "features": [
            {
                "attributes": {
                    "Value": 1,
                    "WHRNAME": "Klamath Mixed Conifer",
                    "Red": 0.5,
                    "Green": 0.25,
                    "Blue": 0,
                }
            }
        ]
    }
    legend = compact_legend(table)
    lut, names = legend_lookup(legend)
    assert names[1] == "Klamath Mixed Conifer"
    assert tuple(int(v) for v in lut[1][:3]) == (128, 64, 0)
    painted = paint_classes(np.array([[0, 1], [1, 0]], dtype=np.uint16), lut)
    assert painted[0, 0, 3] == 0
    assert painted[0, 1, 3] == 255
    png = encode_rgba_png(painted)
    assert png.startswith(b"\x89PNG")


def test_pixels_outside_the_study_polygon_are_cleared():
    geom = box(0, 0, 50, 100)
    out = np.zeros((4, 4, 4), dtype=np.uint8)
    out[:, :, 3] = 255
    assert tile_misses_mask(geom, 60, 0, 80, 40)
    mask_rgba_outside_geom(out, geom, 0, 0, 100, 100)
    assert out[0, 0, 3] == 255
    assert out[0, -1, 3] == 0


def test_pick_lod_uses_native_detail_when_zoomed_in():
    lods = [
        {"level": 0, "resolution": 7680},
        {"level": 8, "resolution": 30},
    ]
    assert pick_lod(lods, 20)["level"] == 8
    assert pick_lod(lods, 20000)["level"] == 0
