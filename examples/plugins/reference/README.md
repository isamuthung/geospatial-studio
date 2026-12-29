# Area nearest point

A small FastAPI plug-in for contract 0.2.0. It is a reference for the platform,
not a product analysis.

It measures any polygon layer and, when a point layer is also assigned, the
distance from each polygon to the nearest point. Outputs are a polygon layer
(`area_km2`, `perimeter_km`, `nearest_point_m`), a report, and one GeoTIFF of
distance to those points.

Slots:

- **Areas** — any polygon layer. This is the target. The optional field role is `name_field`.
- **Points** — an optional point layer. Geometry only.

Parameters:

- `measures` — an `enum_list` (area, perimeter, nearest), in the Measures section.
- `ring_distances_m` — an `int_list`, shown with Points. It is hidden, and left
  out of the request, until Points has a layer. Cells farther than the largest
  ring are empty on the raster.

## Run it on port 8200

Use the same jobs folder as the platform, and the same secret you will type
into the plug-in form. The platform API virtualenv already has the libraries
this process imports.

From `apps/api` on Windows:

```powershell
$env:PLUGIN_JOBS_ROOT = "C:\plugin-jobs"
$env:PLUGIN_SHARED_SECRET = "choose-a-secret"
.\.venv\Scripts\python.exe -m uvicorn app:app --app-dir ..\..\examples\plugins\reference --host 127.0.0.1 --port 8200
```

`GET http://127.0.0.1:8200/health` returns `{"status":"ok","plugin_id":"area-nearest-point",...}`
with no secret. Every other route requires `Authorization: Bearer <secret>`.

## Register it

This reference plug-in (`area-nearest-point`) is **archived** in the platform catalog so it does not appear under Home → Plug-Ins. Keep this folder as a developer template. To try a live plug-in in the app, run a non-archived service and use **Home → Plug-Ins → Add plug-in by URL**.

- Base URL: `http://localhost:8200`
- Secret: the same value as `PLUGIN_SHARED_SECRET`

The platform reads the name, description, and version from `GET /manifest`.
No platform code change is required for this plug-in.
