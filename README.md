# Geospatial Intelligence

A map workspace that runs on your own computer. Choose a study area, bring in map
layers, clip and compare them, then turn the result into a map layout, a document,
slides, or a web page. You work by hand in the browser. No account or API key is needed.

**[See a map made with it](https://isamuthung.github.io/geospatial-studio/)**. That page is
one exported map, not the app. The app needs a server and a database, so you run it yourself.

![The demo project: a map of Los Angeles County beside its workspace](docs/images/workspace.jpg)

## Start

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git.

```
git clone https://github.com/isamuthung/geospatial-studio.git
cd geospatial-studio
docker compose up --build
```

Open <http://localhost:3400>. The first start downloads and builds everything, which
takes several minutes. Later starts take seconds. Your work is kept in Docker volumes,
so it survives `docker compose down`. Adding `-v` deletes it.

**Using Claude Code or another coding agent?** Give it this repository's address and ask it
to run the app. [CLAUDE.md](CLAUDE.md) has the steps, common problems, and what not to delete.

## The demo project

**Los Angeles County Power and Pollution** is there when you first open the app. It
is an ordinary project: change it, break it, or delete it.

It compares power plants and transmission lines with CalEnviroScreen 4.0, which scores
every census tract in California for pollution and for how vulnerable its residents are.
27 of the county's 35 natural gas plants, with 99% of its gas capacity, are in tracts
in the most polluted quarter of the state.

| Tab | What it shows |
| --- | --- |
| Map | The three layers. Power plants are greens and teals, and bigger dots are bigger plants. Lines run from yellow to dark red as voltage rises. Tracts use a two-way color key: pollution one way, vulnerability the other. |
| Layout | A finished page with a title, map, legend, scale bar and chart. Export it as PDF, PNG or JPEG. |

![The demo layout](docs/images/layout.jpg)

To start your own: **Home → New project**, choose a county or a Los Angeles County city
as the study area, then add layers.

## What you can do

- **Study areas.** Any California county or Los Angeles County city is included. Add your
  own boundary file for anywhere else.
- **Catalog.** Add GeoJSON, zipped shapefile, GeoPackage, CSV with coordinates, or an ArcGIS
  feature service. The app reads the file once and stores it.
- **Map.** Style by category, by number, or by two numbers at once. Points colored by
  category can also be sized by a number.
- **Toolbox.** Clip, buffer, dissolve, count features in areas, measure area and length,
  and test how layers overlap.
- **Sheets.** Open a layer as a spreadsheet, use formulas, copy a value from the polygon
  each row falls in, make charts, and export CSV or GeoJSON.
- **Design.** Layouts, documents, slides and storymaps, all using live maps and charts from
  the project.
- **Workflows.** Build a layout once, then run it for several study areas.
- **Share.** Export a storymap or map as a website folder that works on GitHub Pages or
  any static host.

## Limits

- It is for one person. There are no accounts and nothing is shared between people.
- Links to pages the app hosts (`/m/…`, `/s/…`) only open while the app is running and
  only where it can be reached. Export a website to publish something.
- A workflow draws up to 8,000 features per layer on each page and warns you when it
  leaves some out.
- PDFs hold a picture of the page, so their text cannot be selected.
- Raster layers, plug-ins and Research are included but have not been tested in this
  edition. Plug-ins and Research are off by default.
- `xlsx`, which reads Excel files, has two known security problems with no fix on npm.
  Only open spreadsheets you trust.

## Settings

Everything is optional. Copy `.env.example` to `.env`, edit it, and run
`docker compose up --build` again.

| Setting | Use |
| --- | --- |
| `WEB_PORT`, `WEB_URL` | Use another port or address. |
| `APP_PASSWORD` | Ask for a password before anything opens. |
| `NEXT_PUBLIC_CARTO_BASEMAP_API_KEY` | Use CARTO basemaps instead of OpenFreeMap. |
| `CATALOG_ADMIN_UPLOAD_MAX_BYTES` | Largest file you can add. |
| `DB_SHARED_BUFFERS` | Give the database more memory for large layers. |
| `OPENAI_API_KEY` | Let the catalog suggest field names and descriptions. |

**Keep it private.** There is no sign-in, so the app only answers on this computer. To
reach it from elsewhere, [put it on a server](docs/hosting.md) with a password and HTTPS.

**Internet use.** Your data stays on your computer. The app fetches basemap tiles, and
contacts another service only when you use a feature that needs one, such as an
ArcGIS link, place search or stock photos.

## Data included

| Layer | Source |
| --- | --- |
| CalEnviroScreen 4.0 | [California OEHHA](https://oehha.ca.gov/calenviroscreen/report/calenviroscreen-40), 2021 |
| Power plants | [California Energy Commission](https://cecgis-caenergy.opendata.arcgis.com/datasets/4a702cd67be24ae7ab8173423a768e1b_0/) |
| Transmission lines | [California Energy Commission](https://cecgis-caenergy.opendata.arcgis.com/datasets/260b4513acdb4a3a8e4d64e69fc84fee_2/) |
| Counties and cities | [California Department of Tax and Fee Administration](https://gis.data.ca.gov/) |

The layers were cut to Los Angeles County and simplified, so use the originals for
measurements that must be exact. Counties cover the whole state. Basemap: OpenFreeMap,
© OpenStreetMap contributors.

## Development

[How it is built](docs/architecture.md) · [Put it on a server](docs/hosting.md) · [Plug-in contract](docs/PLUGIN_CONTRACT.md)

```
cd apps/web && npm ci && npm test && npx tsc --noEmit
cd apps/api && pip install -r requirements.txt pytest pytest-asyncio && pytest -q
python scripts/smoke.py        # with the app running
```

The demo page is in `site/`. Its map comes from **Map menu → Publish Map → Export as
Website** in the demo project. Pushing a change there updates the page.

## License

[Apache 2.0](LICENSE). The data keeps the terms of the agencies listed above.
