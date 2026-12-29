# How it is built

```
browser ── web (Next.js, port 3400) ── api (FastAPI) ── db (PostGIS)
                                           └────────── redis
```

| Folder | Contents |
| --- | --- |
| `apps/web` | The interface, and a thin layer of `/api` routes that pass requests to the API. |
| `apps/api` | Projects, catalog, import, clipping, analysis, exports. |
| `apps/api/app/seed` | The bundled data and the demo project. |
| `examples/plugins` | A small working plug-in. |
| `scripts` | `smoke.py` checks an install. `benchmark.py` times the layer endpoints. |

## Who can use it

There is no sign-in. `apps/web/src/middleware.ts` guards every request: it refuses
addresses it does not know, refuses changes that come from another web site, and asks for
`APP_PASSWORD` when one is set. The API publishes no port and treats every caller as the
one local user, so do not expose it.

## From file to map

1. **Import.** A source is read once into PostGIS at full detail.
2. **Clip.** Adding it to a project keeps what falls in the study area, cut at the boundary.
3. **Draw.** Small layers go to the browser as simplified GeoJSON. Large ones are drawn
   from tiles. Clips, exports and measurements use full detail.

Layer responses are compressed, cached in Redis and answered with "not changed" when the
browser already has them.

## The workspace

Tabs, cards, styles and layouts are one JSON document per project, saved a moment after
each change. Use `updateSnapshot` in `WorkspaceShell.tsx` to change it. It runs your
function once, records undo and schedules the save.

## First start

`app/standalone.py` updates the database schema. If the catalog is empty, it loads the
bundled sources and creates the demo project. Neither step needs the internet.

To change the demo, edit the project in the app, then save it back to the repository:

```
docker compose exec api python -m app.demo_project --export "Los Angeles County Power and Pollution"
docker compose cp api:/app/app/seed/demo/project.json apps/api/app/seed/demo/project.json
```
