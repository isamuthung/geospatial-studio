"""Raster XYZ tile helpers (PR 3)."""

import pytest

from app.services.raster_tiles import (
    TILE_SIZE,
    render_window_tile_from_path,
    render_window_tile_png,
    tile_bounds_3857,
)


def test_tile_bounds_z0_is_web_mercator_world():
    minx, miny, maxx, maxy = tile_bounds_3857(0, 0, 0)
    assert minx < -20000000
    assert maxx > 20000000
    assert miny < -20000000
    assert maxy > 20000000


def test_tile_size_constant():
    assert TILE_SIZE == 256


def test_empty_tile_png_is_a_decodable_image():
    import struct
    import zlib

    from app.services.raster_tiles import _EMPTY_PNG

    data = _EMPTY_PNG
    assert data.startswith(b"\x89PNG\r\n\x1a\n")
    index = 8
    saw_iend = False
    while index + 8 <= len(data):
        length = struct.unpack(">I", data[index : index + 4])[0]
        tag = data[index + 4 : index + 8]
        chunk = data[index + 8 : index + 8 + length]
        crc = data[index + 8 + length : index + 12 + length]
        assert len(crc) == 4
        assert struct.unpack(">I", crc)[0] == zlib.crc32(tag + chunk) & 0xFFFFFFFF
        if tag == b"IDAT":
            assert zlib.decompress(chunk) == b"\x00\x00\x00\x00\x00"
        if tag == b"IEND":
            saw_iend = True
        index += 12 + length
    assert saw_iend
    assert index == len(data)


def test_render_from_path_matches_bytes(tmp_path):
    raw = _window_tif()
    path = tmp_path / "window.tif"
    path.write_bytes(raw)
    from_bytes = render_window_tile_png(raw, 1, 0, 0)
    from_path = render_window_tile_from_path(path, 1, 0, 0)
    assert from_bytes == from_path
    assert from_path[:8] == b"\x89PNG\r\n\x1a\n"


def _window_tif(*, colormap=None, rgb=False) -> bytes:
    np = pytest.importorskip("numpy")
    rasterio = pytest.importorskip("rasterio")
    from rasterio.io import MemoryFile
    from rasterio.transform import from_bounds

    minx, miny, maxx, maxy = tile_bounds_3857(1, 0, 0)
    transform = from_bounds(minx, miny, maxx, maxy, 64, 64)
    if rgb:
        data = np.zeros((3, 64, 64), dtype="uint8")
        data[0, 10:20, 10:30] = 220
        data[1, 30:50, 20:50] = 200
        data[2, 30:50, 20:50] = 40
        count = 3
    else:
        data = np.zeros((64, 64), dtype="uint8")
        data[10:20, 10:30] = 1
        data[30:50, 20:50] = 2
        count = 1
    profile = dict(
        driver="GTiff",
        height=64,
        width=64,
        count=count,
        dtype="uint8",
        crs="EPSG:3857",
        transform=transform,
    )
    with MemoryFile() as mem:
        with mem.open(**profile) as dst:
            if rgb:
                dst.write(data)
            else:
                dst.write(data, 1)
                if colormap:
                    dst.write_colormap(1, colormap)
        return bytes(mem.read())


def _read_png(png: bytes):
    rasterio = pytest.importorskip("rasterio")
    from rasterio.io import MemoryFile

    with MemoryFile(png) as mem:
        with mem.open() as src:
            return src.read()


def test_classified_raster_is_not_a_black_rectangle():
    png = render_window_tile_png(_window_tif(), 1, 0, 0)
    bands = _read_png(png)
    assert bands.shape[0] >= 3
    red, green, blue, alpha = bands[0], bands[1], bands[2], bands[3]
    painted = alpha > 0
    assert painted.any()
    # Background 0 stays transparent — not an opaque dark box.
    assert (~painted).any()
    # Class pixels are saturated, not identity-gray (value 1 → rgb 1,1,1).
    assert (red[painted] > 40).any()
    colorful = (red.astype(int) - green.astype(int)) ** 2 + (
        green.astype(int) - blue.astype(int)
    ) ** 2
    assert (colorful[painted] > 200).any()


def test_identity_colormap_is_ignored():
    identity = {i: (i, i, i, 255) for i in range(256)}
    png = render_window_tile_png(_window_tif(colormap=identity), 1, 0, 0)
    bands = _read_png(png)
    painted = bands[3] > 0
    assert painted.any()
    assert (bands[0][painted] > 40).any()


def test_real_colormap_is_honored():
    cmap = {
        1: (255, 0, 0, 255),
        2: (0, 255, 0, 255),
    }
    png = render_window_tile_png(_window_tif(colormap=cmap), 1, 0, 0)
    bands = _read_png(png)
    red, green, blue, alpha = bands[0], bands[1], bands[2], bands[3]
    assert ((red > 200) & (green < 40) & (blue < 40) & (alpha > 0)).any()
    assert ((green > 200) & (red < 40) & (blue < 40) & (alpha > 0)).any()


def test_wide_view_paints_when_close_up_is_blank():
    """A coarse tile is empty in Close-Up and a color average in Wide View."""
    np = pytest.importorskip("numpy")
    rasterio = pytest.importorskip("rasterio")
    from rasterio.io import MemoryFile
    from rasterio.transform import from_bounds

    from app.services.raster_tiles import _EMPTY_PNG

    minx, miny, maxx, maxy = tile_bounds_3857(8, 40, 100)
    cx = (minx + maxx) / 2
    cy = (miny + maxy) / 2
    half = 64 * 30.0
    transform = from_bounds(cx - half, cy - half, cx + half, cy + half, 128, 128)
    data = np.zeros((128, 128), dtype="uint8")
    data[20:70, 20:80] = 1
    data[70:110, 40:100] = 2
    profile = dict(
        driver="GTiff",
        height=128,
        width=128,
        count=1,
        dtype="uint8",
        crs="EPSG:3857",
        transform=transform,
    )
    with MemoryFile() as mem:
        with mem.open(**profile) as dst:
            dst.write(data, 1)
            dst.write_colormap(1, {1: (220, 30, 30, 255), 2: (30, 160, 60, 255)})
        raw = bytes(mem.read())
    close = render_window_tile_png(raw, 8, 40, 100)
    wide = render_window_tile_png(raw, 8, 40, 100, mode="wide")
    assert close == _EMPTY_PNG
    bands = _read_png(wide)
    assert bands.shape[-1] == 256
    assert (bands[3] > 0).any()
    assert (bands[0] > 80).any() or (bands[1] > 80).any()


def test_rgb_raster_keeps_band_color():
    png = render_window_tile_png(_window_tif(rgb=True), 1, 0, 0)
    bands = _read_png(png)
    red, green, blue, alpha = bands[0], bands[1], bands[2], bands[3]
    assert ((red > 180) & (green < 40) & (alpha > 0)).any()
    assert ((green > 150) & (blue < 80) & (alpha > 0)).any()


def test_many_class_codes_are_colorful_not_gray():
    np = pytest.importorskip("numpy")
    rasterio = pytest.importorskip("rasterio")
    from rasterio.io import MemoryFile
    from rasterio.transform import from_bounds

    minx, miny, maxx, maxy = tile_bounds_3857(1, 0, 0)
    data = np.zeros((64, 64), dtype="uint16")
    for i in range(80):
        data.flat[i] = i + 1
    data[20:40, 20:40] = 10601
    with MemoryFile() as mem:
        with mem.open(
            driver="GTiff",
            height=64,
            width=64,
            count=1,
            dtype="uint16",
            crs="EPSG:3857",
            transform=from_bounds(minx, miny, maxx, maxy, 64, 64),
        ) as dst:
            dst.write(data, 1)
        raw = bytes(mem.read())
    png = render_window_tile_png(raw, 1, 0, 0)
    bands = _read_png(png)
    red, green, blue, alpha = bands[0], bands[1], bands[2], bands[3]
    painted = alpha > 0
    assert painted.any()
    assert (~painted).any()
    colorful = (red.astype(int) - green.astype(int)) ** 2 + (
        green.astype(int) - blue.astype(int)
    ) ** 2
    assert (colorful[painted] > 200).any()


def test_fuel_family_ramp_paints_grass_codes():
    np = pytest.importorskip("numpy")
    rasterio = pytest.importorskip("rasterio")
    from rasterio.io import MemoryFile
    from rasterio.transform import from_bounds

    minx, miny, maxx, maxy = tile_bounds_3857(1, 0, 0)
    data = np.full((64, 64), 101, dtype="uint8")
    with MemoryFile() as mem:
        with mem.open(
            driver="GTiff",
            height=64,
            width=64,
            count=1,
            dtype="uint8",
            crs="EPSG:3857",
            transform=from_bounds(minx, miny, maxx, maxy, 64, 64),
        ) as dst:
            dst.write(data, 1)
        raw = bytes(mem.read())
    png = render_window_tile_png(raw, 1, 0, 0, ramp="fuel-family")
    bands = _read_png(png)
    painted = bands[3] > 200
    assert painted.any()
    assert int(bands[0][painted].mean()) == 214
    assert int(bands[1][painted].mean()) == 196
    assert int(bands[2][painted].mean()) == 74


def test_terrain_ramp_is_green_low_and_white_high():
    np = pytest.importorskip("numpy")
    from app.services.raster_tiles import _apply_terrain_ramp

    low_r, low_g, _low_b = _apply_terrain_ramp(np.array([[0]], dtype="uint8"))
    high_r, high_g, high_b = _apply_terrain_ramp(np.array([[255]], dtype="uint8"))
    assert int(low_g[0, 0]) > int(low_r[0, 0])
    assert int(high_r[0, 0]) > 200
    assert int(high_g[0, 0]) > 200
    assert int(high_b[0, 0]) > 200
