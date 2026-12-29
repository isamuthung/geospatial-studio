"""NWS Forecast helpers — mocked HTTP, no live weather.gov calls."""

from datetime import UTC, datetime

import httpx
import pytest

from app.services.nws_forecast import (
    convert_temperature_f,
    convert_wind_mph,
    expand_valid_time,
    fetch_point_forecast,
    rows_from_gridpoint,
    sample_study_points,
)


BOX = {
    "type": "Polygon",
    "coordinates": [
        [
            [-118.20, 34.10],
            [-118.00, 34.10],
            [-118.00, 34.25],
            [-118.20, 34.25],
            [-118.20, 34.10],
        ]
    ],
}


def test_expand_valid_time_covers_each_hour():
    hours = expand_valid_time("2025-01-07T18:00:00+00:00/PT3H")
    assert [h.isoformat() for h in hours] == [
        "2025-01-07T18:00:00+00:00",
        "2025-01-07T19:00:00+00:00",
        "2025-01-07T20:00:00+00:00",
    ]


def test_unit_conversions_are_explicit():
    assert convert_temperature_f(0.0, "wmoUnit:degC") == 32.0
    assert convert_temperature_f(20.0, "wmoUnit:degC") == 68.0
    assert convert_wind_mph(16.09344, "wmoUnit:km_h-1") == pytest.approx(10.0, rel=1e-3)
    assert convert_wind_mph(10.0, "wmoUnit:meter_second-1") == pytest.approx(22.37, rel=1e-2)


def test_sample_points_include_centroid_and_respect_cap():
    points = sample_study_points(BOX, spacing_km=5.0, max_points=25)
    assert points
    assert len(points) <= 25
    # Centroid roughly in the middle
    lon, lat = points[0]
    assert -118.20 < lon < -118.00
    assert 34.10 < lat < 34.25


def test_sample_points_farthest_covers_large_bbox_corners():
    """Cap must not strand NE corners when the grid is denser than max_points."""
    large = {
        "type": "Polygon",
        "coordinates": [
            [
                [-118.95, 33.70],
                [-117.65, 33.70],
                [-117.65, 34.82],
                [-118.95, 34.82],
                [-118.95, 33.70],
            ]
        ],
    }
    points = sample_study_points(large, spacing_km=5.0, max_points=25)
    assert len(points) == 25
    lats = [lat for _, lat in points]
    lons = [lon for lon, _ in points]
    assert max(lats) > 34.40
    assert max(lons) > -117.90  # NE corner reached, not only a SW→NE diagonal
    assert min(lons) < -118.70


def test_rows_from_gridpoint_expand_and_convert():
    fetched = datetime(2025, 1, 7, 18, 0, tzinfo=UTC)
    props = {
        "temperature": {
            "uom": "wmoUnit:degC",
            "values": [{"validTime": "2025-01-07T18:00:00+00:00/PT2H", "value": 10}],
        },
        "windSpeed": {
            "uom": "wmoUnit:km_h-1",
            "values": [{"validTime": "2025-01-07T18:00:00+00:00/PT2H", "value": 32.18688}],
        },
        "windGust": {
            "uom": "wmoUnit:km_h-1",
            "values": [{"validTime": "2025-01-07T18:00:00+00:00/PT2H", "value": 48.28032}],
        },
        "windDirection": {
            "uom": "wmoUnit:degree_(angle)",
            "values": [{"validTime": "2025-01-07T18:00:00+00:00/PT2H", "value": 45}],
        },
        "relativeHumidity": {
            "uom": "wmoUnit:percent",
            "values": [{"validTime": "2025-01-07T18:00:00+00:00/PT2H", "value": 22}],
        },
    }
    rows = rows_from_gridpoint(
        lon=-118.1,
        lat=34.18,
        grid_id="LOX/140,44",
        grid_props=props,
        fetched_at=fetched,
        hours=48,
    )
    assert len(rows) == 2
    first = rows[0]["properties"]
    assert first["valid_time"] == "2025-01-07T18:00:00Z"
    assert first["temperature_f"] == 50.0
    assert first["wind_speed_mph"] == pytest.approx(20.0, rel=1e-3)
    assert first["wind_gust_mph"] == pytest.approx(30.0, rel=1e-3)
    assert first["wind_from_deg"] == 45
    assert first["relative_humidity_pct"] == 22
    assert first["nws_grid_id"] == "LOX/140,44"
    assert first["fetched_at"].startswith("2025-01-07T18:00:00")


def test_fetch_point_forecast_uses_mock_transport():
    import asyncio

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        assert "GeospatialIntelligence" in request.headers.get("User-Agent", "")
        if path.startswith("/points/"):
            return httpx.Response(
                200,
                json={
                    "properties": {
                        "gridId": "LOX",
                        "gridX": 140,
                        "gridY": 44,
                        "forecastGridData": "https://api.weather.gov/gridpoints/LOX/140,44",
                    }
                },
            )
        if path == "/gridpoints/LOX/140,44":
            return httpx.Response(
                200,
                json={
                    "properties": {
                        "temperature": {
                            "uom": "wmoUnit:degC",
                            "values": [
                                {
                                    "validTime": "2025-01-07T18:00:00+00:00/PT1H",
                                    "value": 15,
                                }
                            ],
                        },
                        "windSpeed": {
                            "uom": "wmoUnit:km_h-1",
                            "values": [
                                {
                                    "validTime": "2025-01-07T18:00:00+00:00/PT1H",
                                    "value": 40,
                                }
                            ],
                        },
                        "windGust": {"uom": "wmoUnit:km_h-1", "values": []},
                        "windDirection": {
                            "uom": "wmoUnit:degree_(angle)",
                            "values": [
                                {
                                    "validTime": "2025-01-07T18:00:00+00:00/PT1H",
                                    "value": 30,
                                }
                            ],
                        },
                        "relativeHumidity": {
                            "uom": "wmoUnit:percent",
                            "values": [
                                {
                                    "validTime": "2025-01-07T18:00:00+00:00/PT1H",
                                    "value": 18,
                                }
                            ],
                        },
                    }
                },
            )
        return httpx.Response(404, json={"detail": "missing"})

    async def run() -> None:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(
            transport=transport,
            headers={"User-Agent": "GeospatialIntelligence/1.0 (test)"},
        ) as client:
            grid_id, rows = await fetch_point_forecast(
                client,
                -118.1,
                34.18,
                fetched_at=datetime(2025, 1, 7, 18, 0, tzinfo=UTC),
                hours=48,
            )
        assert grid_id == "LOX/140,44"
        assert rows
        assert rows[0]["properties"]["temperature_f"] == 59.0

    asyncio.run(run())