"""Classify a pasted geospatial link before catalog ingest.

Numbered FeatureServer and vector MapServer layers are downloaded.
ImageServer, vector tiles, WMS, WMTS, and XYZ templates are live references.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit, urlunsplit

from app.services.safe_http import safe_get

_ARCGIS_SERVICES = {
    "featureserver",
    "mapserver",
    "imageserver",
    "vectortileserver",
    "sceneserver",
    "wmsserver",
}


@dataclass(frozen=True)
class SpatialLink:
    ok: bool
    kind: str
    fetch: str
    coverage: str
    label: str
    message: str
    normalized_url: str
    ingestable: bool

    def as_dict(self) -> dict[str, object]:
        return {
            "ok": self.ok,
            "kind": self.kind,
            "fetch": self.fetch,
            "coverage": self.coverage,
            "label": self.label,
            "message": self.message,
            "normalizedUrl": self.normalized_url,
            "ingestable": self.ingestable,
        }


def _link(
    *,
    kind: str,
    fetch: str,
    coverage: str,
    label: str,
    message: str,
    normalized_url: str,
    ingestable: bool,
    ok: bool = True,
) -> SpatialLink:
    return SpatialLink(
        ok=ok,
        kind=kind,
        fetch=fetch,
        coverage=coverage,
        label=label,
        message=message,
        normalized_url=normalized_url,
        ingestable=ingestable,
    )


def _reject(message: str, url: str = "", kind: str = "unknown") -> SpatialLink:
    return _link(
        kind=kind,
        fetch="none",
        coverage="unknown",
        label="Link",
        message=message,
        normalized_url=url,
        ingestable=False,
        ok=False,
    )


def _clean_url(raw: str) -> str:
    parsed = urlsplit(raw.strip().rstrip("\\"))
    path = parsed.path.rstrip("/")
    lower = path.lower()
    for suffix in ("/query", "/exportimage", "/tile"):
        if lower.endswith(suffix):
            path = path[: -len(suffix)]
            lower = path.lower()
    return urlunsplit((parsed.scheme, parsed.netloc, path, parsed.query, ""))


def _arcgis_service(path: str) -> tuple[str, str | None] | None:
    parts = [part for part in path.split("/") if part]
    for index in range(len(parts) - 1, -1, -1):
        name = parts[index].lower()
        if name not in _ARCGIS_SERVICES:
            continue
        nxt = parts[index + 1] if index + 1 < len(parts) else ""
        layer = nxt if nxt.isdigit() else None
        return name, layer
    return None


def classify_spatial_link(raw: str) -> SpatialLink:
    value = (raw or "").strip()
    if not value:
        return _reject("Paste A Layer Link Or Drop A File", kind="empty")
    parsed = urlsplit(value)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        if "://" in value:
            return _reject("The Link Must Start With https://")
        return _reject("That Link Is Not A Valid Web Address")
    cleaned = _clean_url(value)
    cleaned_parsed = urlsplit(cleaned)
    path = cleaned_parsed.path
    query = parse_qs(cleaned_parsed.query)
    item_ids = query.get("id") or []
    if path.lower().endswith("/home/item.html") and item_ids and item_ids[0].strip():
        return _link(
            kind="agol_item",
            fetch="live",
            coverage="unknown",
            label="ArcGIS Item",
            message=(
                "ArcGIS Online item page. The catalog reads the service behind this item. "
                "Feature layers can be ingested. Image and tile services stay live and are not downloaded."
            ),
            normalized_url=cleaned.split("#", 1)[0],
            ingestable=False,
        )
    service = _arcgis_service(path)
    base = urlunsplit((cleaned_parsed.scheme, cleaned_parsed.netloc, path, "", ""))
    if service:
        name, layer = service
        if name == "imageserver":
            return _link(
                kind="image_service",
                fetch="live",
                coverage="image",
                label="Image",
                message=(
                    "ArcGIS ImageServer. A photograph is saved as Image and drawn on the map. "
                    "A class grid is saved as Raster. The pixels stay on the service."
                ),
                normalized_url=base,
                ingestable=True,
            )
        if name == "vectortileserver":
            return _link(
                kind="vector_tiles",
                fetch="live",
                coverage="vector_tiles",
                label="Vector Tiles",
                message=(
                    "ArcGIS vector tiles. Tiles and style are fetched while you pan and zoom. "
                    "They are not copied into the catalog as features."
                ),
                normalized_url=base,
                ingestable=False,
            )
        if name == "sceneserver":
            return _link(
                kind="scene_service",
                fetch="live",
                coverage="unknown",
                label="Scene",
                message="ArcGIS scene service. It is a live 3D service, not a feature layer to download.",
                normalized_url=base,
                ingestable=False,
            )
        if name == "wmsserver":
            return _link(
                kind="wms",
                fetch="live",
                coverage="raster",
                label="WMS",
                message="ArcGIS WMS. Map images are fetched as you zoom. The features are not downloaded.",
                normalized_url=base,
                ingestable=False,
            )
        if name == "featureserver" and layer:
            return _link(
                kind="vector_layer",
                fetch="download",
                coverage="vector",
                label="FeatureServer",
                message=(
                    "ArcGIS feature layer. Features are downloaded into the catalog, "
                    "then clipped to a study area."
                ),
                normalized_url=base,
                ingestable=True,
            )
        if name == "featureserver":
            return _link(
                kind="feature_service",
                fetch="download",
                coverage="vector",
                label="FeatureServer",
                message=(
                    "This is a FeatureServer root. Paste a layer link that ends in "
                    "FeatureServer/0 (or another layer number) to ingest features."
                ),
                normalized_url=base,
                ingestable=False,
            )
        if name == "mapserver" and layer:
            return _link(
                kind="map_layer",
                fetch="download",
                coverage="vector",
                label="MapServer",
                message=(
                    "ArcGIS map layer. Vector layers are downloaded. A raster-only layer "
                    "is kept as a live image and is not ingested as features."
                ),
                normalized_url=base,
                ingestable=True,
            )
        return _link(
            kind="map_service",
            fetch="live",
            coverage="unknown",
            label="MapServer",
            message=(
                "This is a MapServer root. Paste a layer link that ends in "
                "MapServer/0 (or another layer number)."
            ),
            normalized_url=base,
            ingestable=False,
        )
    lower_path = path.lower()
    blob = f"{path} {cleaned_parsed.query}".lower()
    if lower_path.endswith(".geojson") or "f=geojson" in blob:
        return _link(
            kind="geojson",
            fetch="file",
            coverage="vector",
            label="GeoJSON",
            message=(
                "GeoJSON link. Upload the file, or paste a FeatureServer or MapServer "
                "layer to ingest through the catalog."
            ),
            normalized_url=base,
            ingestable=False,
        )
    if lower_path.endswith(".tif") or lower_path.endswith(".tiff"):
        return _link(
            kind="geotiff",
            fetch="file",
            coverage="raster",
            label="GeoTIFF",
            message=(
                "Remote GeoTIFF. Upload the file to ingest it as raster coverage. "
                "A link is not fetched as tiles."
            ),
            normalized_url=base,
            ingestable=False,
        )
    if lower_path.endswith(".csv"):
        return _link(
            kind="csv",
            fetch="file",
            coverage="table",
            label="CSV",
            message="CSV link. Upload the file and choose the latitude and longitude columns.",
            normalized_url=base,
            ingestable=False,
        )
    if re.search(r"service=wms\b", blob) or "/wms" in lower_path:
        return _link(
            kind="wms",
            fetch="live",
            coverage="raster",
            label="WMS",
            message="WMS. Map images are fetched as you zoom. Features are not downloaded.",
            normalized_url=cleaned.split("#", 1)[0],
            ingestable=False,
        )
    if "wmts" in blob:
        return _link(
            kind="wmts",
            fetch="live",
            coverage="raster",
            label="WMTS",
            message="WMTS tile service. Tiles are fetched as you zoom. They are not downloaded as features.",
            normalized_url=cleaned.split("#", 1)[0],
            ingestable=False,
        )
    if re.search(r"\{z\}", value, re.I) and re.search(r"\{x\}", value, re.I) and re.search(r"\{y\}", value, re.I):
        return _link(
            kind="xyz",
            fetch="live",
            coverage="raster",
            label="XYZ Tiles",
            message="XYZ tile template. Tiles are fetched as you zoom. They are not downloaded into the catalog.",
            normalized_url=value.strip(),
            ingestable=False,
        )
    return _reject(
        "Paste An ArcGIS FeatureServer, MapServer, ImageServer, Or Vector Tile Link, Or A WMS, WMTS, Or XYZ Template",
        cleaned,
    )


def _refine_arcgis(found: SpatialLink, metadata: dict) -> SpatialLink:
    title = str(metadata.get("name") or metadata.get("mapName") or "").strip()
    label = found.label
    message = found.message
    kind = found.kind
    fetch = found.fetch
    coverage = found.coverage
    ingestable = found.ingestable
    service_type = str(metadata.get("type") or "")
    geom = str(metadata.get("geometryType") or "")
    if service_type == "ImageServer" or kind == "image_service":
        tile = metadata.get("tileInfo") if isinstance(metadata.get("tileInfo"), dict) else {}
        fmt = str(tile.get("format") or "")
        extra = ""
        if "LERC" in fmt.upper():
            extra = " The cache is LERC raster tiles, not PNG pictures and not vector tiles."
        elif fmt:
            extra = f" Tile format is {fmt}."
        thematic = "Thematic" in str(metadata.get("serviceDataType") or "")
        if thematic:
            extra += " Pixel values are class codes."
            message = (
                "ArcGIS ImageServer. Saved as a live raster catalog layer. "
                "The map fetches class tiles as you zoom and paints the service colors. "
                "The grid is not downloaded, and these are not vector tiles."
                + extra
            )
            coverage = "raster"
            label = "Live Raster"
        else:
            message = (
                "ArcGIS ImageServer. Saved as an Image layer. "
                "The map requests a georeferenced picture for each tile and can fade it. "
                "The pixels stay on the service."
                + extra
            )
            coverage = "image"
            label = "Image"
        kind = "image_service"
        fetch = "live"
        ingestable = True
    elif geom.startswith("esriGeometry"):
        kind = "vector_layer"
        fetch = "download"
        coverage = "vector"
        ingestable = True
        label = "FeatureServer" if found.kind == "vector_layer" else "MapServer"
        message = (
            f"ArcGIS {label} ({geom.removeprefix('esriGeometry')}). "
            "Features are downloaded into the catalog, then clipped to a study area."
        )
    elif found.kind == "map_layer":
        kind = "map_image"
        fetch = "live"
        coverage = "raster"
        label = "Map Image"
        ingestable = False
        message = (
            "This MapServer layer has no vector geometry. It draws as a live image, "
            "not a downloaded feature layer."
        )
    if title and title.lower() not in message.lower():
        message = f"{title}. {message}"
    return _link(
        kind=kind,
        fetch=fetch,
        coverage=coverage,
        label=label,
        message=message,
        normalized_url=found.normalized_url,
        ingestable=ingestable,
    )


async def _read_json(url: str) -> dict:
    response = await safe_get(
        url,
        max_bytes=1_000_000,
        timeout_seconds=20.0,
        accept="application/json",
    )
    if response.status_code >= 400:
        raise ValueError(f"Link returned HTTP {response.status_code}")
    try:
        payload = response.json()
    except ValueError as exc:
        raise ValueError("Link did not return JSON metadata") from exc
    if not isinstance(payload, dict):
        raise ValueError("Link did not return JSON metadata")
    if isinstance(payload.get("error"), dict):
        detail = str(payload["error"].get("message") or "").strip()
        raise ValueError(detail or "The service rejected this link")
    return payload


async def resolve_linked_service(raw: str) -> SpatialLink:
    """Follow an ArcGIS item page to the service it points at.

    A direct ImageServer or FeatureServer link is returned as classified.
    """

    found = classify_spatial_link(raw)
    if found.kind != "agol_item":
        return found
    return await inspect_spatial_link(raw)


async def inspect_spatial_link(raw: str, *, depth: int = 0) -> SpatialLink:
    found = classify_spatial_link(raw)
    if not found.ok or depth > 2:
        return found
    try:
        if found.kind == "agol_item":
            parsed = urlsplit(found.normalized_url)
            item_id = (parse_qs(parsed.query).get("id") or [""])[0].strip()
            if not item_id:
                return found
            meta = await _read_json(
                f"https://www.arcgis.com/sharing/rest/content/items/{item_id}?f=json"
            )
            service = str(meta.get("url") or "").strip()
            title = str(meta.get("title") or "").strip()
            if not service:
                return found
            nested = await inspect_spatial_link(service, depth=depth + 1)
            message = nested.message if not title else f"{title}. {nested.message}"
            return _link(
                kind=nested.kind,
                fetch=nested.fetch,
                coverage=nested.coverage,
                label=nested.label,
                message=message,
                normalized_url=nested.normalized_url or service,
                ingestable=nested.ingestable,
            )
        if found.kind in {
            "image_service",
            "vector_tiles",
            "scene_service",
            "vector_layer",
            "map_layer",
            "feature_service",
            "map_service",
        }:
            meta = await _read_json(f"{found.normalized_url}?f=json")
            return _refine_arcgis(found, meta)
    except ValueError as exc:
        return _link(
            kind=found.kind,
            fetch=found.fetch,
            coverage=found.coverage,
            label=found.label,
            message=f"{found.message} The service did not respond: {exc}",
            normalized_url=found.normalized_url,
            ingestable=found.ingestable,
        )
    return found
