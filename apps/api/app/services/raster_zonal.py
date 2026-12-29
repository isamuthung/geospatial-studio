"""Zonal stats stay in the raster CRS. Raster-to-raster warps use the analysis CRS.

Polygons are transformed into the grid. The grid is not warped onto the polygons.
Categorical rasters resample with nearest neighbor so class codes stay intact.
"""

from __future__ import annotations

import numpy as np


def resampling_for_kind(kind: str | None):
    from rasterio.enums import Resampling

    if (kind or "").strip().lower() == "continuous":
        return Resampling.bilinear
    return Resampling.nearest


def infer_raster_kind(src) -> str:
    """Integer grids with 256 or fewer values are categorical. Everything else is continuous."""
    dtype = str(src.dtypes[0]) if src.dtypes else ""
    if not dtype.startswith(("int", "uint")):
        return "continuous"
    nodata = src.nodata
    seen: set[int] = set()
    windows = list(src.block_windows(1))
    if not windows:
        windows = [(None, None)]
    for _index, window in windows:
        arr = src.read(1, window=window) if window is not None else src.read(1)
        if nodata is not None:
            arr = arr[arr != nodata]
        if getattr(arr, "size", 0) == 0:
            continue
        for value in np.unique(arr):
            if value is None:
                continue
            try:
                seen.add(int(value))
            except (TypeError, ValueError):
                return "continuous"
            if len(seen) > 256:
                return "continuous"
    return "categorical"


def zonal_mean(src, polygon_geojson: dict) -> float:
    """Mean of band 1. The polygon is EPSG:4326 and is transformed into the raster CRS."""
    from rasterio.mask import mask
    from rasterio.warp import transform_geom

    if src.crs is None:
        raise ValueError("Define the CRS on the GeoTIFF before upload.")
    geom = transform_geom("EPSG:4326", src.crs, polygon_geojson)
    covered, _transform = mask(src, [geom], crop=True, indexes=1, filled=False)
    data = covered[0] if getattr(covered, "ndim", 1) > 2 else covered
    if isinstance(data, np.ma.MaskedArray):
        values = data.compressed()
    else:
        values = np.asarray(data).ravel()
    nodata = src.nodata
    if nodata is not None:
        values = values[values != nodata]
    values = values[np.isfinite(values)]
    if values.size == 0:
        raise ValueError("The polygon does not cover any raster cells.")
    return float(np.mean(values))


def zonal_class_counts(src, polygon_geojson: dict) -> dict[int, int]:
    """Class histogram in the raster CRS. Values are the source codes, not interpolated."""
    from rasterio.mask import mask
    from rasterio.warp import transform_geom

    if src.crs is None:
        raise ValueError("Define the CRS on the GeoTIFF before upload.")
    geom = transform_geom("EPSG:4326", src.crs, polygon_geojson)
    covered, _transform = mask(src, [geom], crop=True, indexes=1, filled=False)
    data = covered[0] if getattr(covered, "ndim", 1) > 2 else covered
    if isinstance(data, np.ma.MaskedArray):
        values = data.compressed()
    else:
        values = np.asarray(data).ravel()
    nodata = src.nodata
    if nodata is not None:
        values = values[values != nodata]
    values = values[np.isfinite(values)]
    if values.size == 0:
        return {}
    codes = np.rint(values).astype(np.int64)
    uniq, freq = np.unique(codes, return_counts=True)
    return {int(code): int(count) for code, count in zip(uniq.tolist(), freq.tolist())}


def warp_band_values(src, dst_epsg: int, kind: str | None) -> np.ndarray:
    """Resample band 1 onto dst_epsg. Categorical uses nearest; continuous uses bilinear."""
    from rasterio.warp import Resampling, calculate_default_transform, reproject

    if src.crs is None:
        raise ValueError("Define the CRS on the GeoTIFF before upload.")
    resampling = resampling_for_kind(kind)
    if resampling != Resampling.nearest and (kind or "").strip().lower() != "continuous":
        resampling = Resampling.nearest
    dst_crs = f"EPSG:{int(dst_epsg)}"
    transform, width, height = calculate_default_transform(
        src.crs, dst_crs, src.width, src.height, *src.bounds
    )
    # Pixels the warp does not cover must not become a new class (often 0).
    outside = np.float64(src.nodata) if src.nodata is not None else np.float64(-1.0e32)
    destination = np.full((height, width), outside, dtype="float64")
    reproject(
        source=src.read(1),
        destination=destination,
        src_transform=src.transform,
        src_crs=src.crs,
        dst_transform=transform,
        dst_crs=dst_crs,
        resampling=resampling,
        src_nodata=src.nodata,
        dst_nodata=float(outside),
    )
    if src.nodata is None:
        destination[destination == outside] = np.nan
    return destination


def _output_nodata(src):
    """A nodata value for a warped copy so empty pixels are not a new class."""
    if src.nodata is not None:
        return src.nodata
    dtype = np.dtype(src.dtypes[0]) if src.dtypes else np.dtype("float32")
    if np.issubdtype(dtype, np.floating):
        return -9999.0
    info = np.iinfo(dtype)
    sample = src.read(
        1,
        out_shape=(1, min(src.height, 256), min(src.width, 256)),
    )
    present = {int(value) for value in np.unique(sample) if np.isfinite(value)}
    for candidate in (int(info.min), int(info.max)):
        if candidate not in present:
            return candidate
    return None


def warp_dataset_bytes(src, dst_epsg: int, kind: str | None) -> bytes:
    """Write a GeoTIFF of src warped to dst_epsg with the resampling for this raster kind."""
    import rasterio
    from rasterio.io import MemoryFile
    from rasterio.warp import calculate_default_transform, reproject

    if src.crs is None:
        raise ValueError("Define the CRS on the GeoTIFF before upload.")
    resampling = resampling_for_kind(kind)
    dst_crs = f"EPSG:{int(dst_epsg)}"
    transform, width, height = calculate_default_transform(
        src.crs, dst_crs, src.width, src.height, *src.bounds
    )
    nodata = _output_nodata(src)
    profile = src.profile.copy()
    profile.update(
        driver="GTiff",
        crs=dst_crs,
        transform=transform,
        width=width,
        height=height,
        compress="deflate",
    )
    if nodata is not None:
        profile["nodata"] = nodata
    with MemoryFile() as mem:
        with mem.open(**profile) as dst:
            for index in range(1, src.count + 1):
                reproject(
                    source=rasterio.band(src, index),
                    destination=rasterio.band(dst, index),
                    resampling=resampling,
                    src_nodata=src.nodata,
                    dst_nodata=nodata,
                )
        return bytes(mem.read())


def native_epsg(src) -> int | None:
    if src.crs is None:
        return None
    try:
        code = src.crs.to_epsg()
    except Exception:
        return None
    return int(code) if code else None
