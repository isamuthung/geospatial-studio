"""GDAL identity gray is not a real color table."""

from app.services.raster_color import (
    class_colormap,
    color_for_class,
    colormap_from_color_table,
    usable_colormap,
)


def test_usable_colormap_rejects_identity_gray():
    raw = {i: (i, i, i, 255) for i in range(256)}
    assert usable_colormap(raw) is None


def test_usable_colormap_rejects_empty_and_black():
    assert usable_colormap(None) is None
    assert usable_colormap({0: (0, 0, 0, 255), 1: (0, 0, 0, 0)}) is None


def test_usable_colormap_keeps_real_wui_colors():
    raw = {
        0: (0, 0, 0, 0),
        1: (230, 57, 70, 255),
        2: (255, 190, 11, 255),
    }
    out = usable_colormap(raw)
    assert out is not None
    assert 0 not in out
    assert out[1][0] == 230
    assert out[2][1] == 190


def test_colormap_from_color_table_hex():
    out = colormap_from_color_table(
        [{"value": "1", "color": "#e63946"}, {"value": "2", "color": "#ffbe0b"}]
    )
    assert out is not None
    assert out[1][0] == 0xE6
    assert out[2][2] == 0x0B


def test_class_colormap_skips_zero():
    out = class_colormap([0, 1, 2])
    assert 0 not in out
    assert out[1] == color_for_class(1)
    assert out[2] == color_for_class(2)


def test_color_for_class_is_stable_and_saturated():
    a = color_for_class(10601)
    b = color_for_class(10601)
    other = color_for_class(272)
    assert a == b
    assert a != other
    assert max(a[0], a[1], a[2]) > 80
