# Plugin Contract — v0.6.0

This document is the single source of truth for how the geospatial platform ("the platform") and an
external plugin ("the plugin") talk to each other. A copy lives in **both** repositories:

- Platform repo: `docs/PLUGIN_CONTRACT.md`
- Plugin repo: `PLUGIN_CONTRACT.md`

Neither side may rely on anything this document does not state. To change behavior, change this
document first (bump the version), then update both codebases.

---

## 1. Roles

| Role | Responsibilities |
|---|---|
| **Platform** | Stores and clips data. Registers plugins. Renders the configuration form from the plugin's manifest. Exports inputs to files. Calls the plugin. Polls for status. Ingests outputs as project layers. Displays, styles, exports, and publishes results. |
| **Plugin** | Declares what it needs (manifest). Validates inputs. Computes. Writes outputs in the formats below. Never calls the platform. Never reads the platform's database. |

All requests go **one way**: platform → plugin. The plugin holds no platform credentials.

---

## 2. Versioning

- `contract_version` follows semantic versioning (`MAJOR.MINOR.PATCH`). This document is `0.6.0`.
- Every manifest and every job request carries `contract_version`.
- The platform refuses a plugin whose manifest has a different MAJOR version, and shows a clear message.
- MINOR versions may add optional fields and new values of enumerated fields (parameter types, output
  kinds). Both sides must ignore unknown fields.
- While MAJOR is 0, a MINOR bump may also relax a requirement (make a field optional). Versions 0.2.0 to
  0.6.0 do only that: everything valid under 0.1.1 is still valid. A plugin should accept requests carrying any
  `contract_version` with its own MAJOR.

---

## 3. Transport and authentication

- HTTP/1.1, JSON bodies (`Content-Type: application/json`), UTF-8.
- The plugin is reached at a **base URL** registered in the platform (for example `http://localhost:8100`).
- Every request except `GET /health` must include:

  ```
  Authorization: Bearer <PLUGIN_SHARED_SECRET>
  ```

- The plugin compares the secret in constant time (`hmac.compare_digest`) and returns `401` with error
  code `AUTH` if it is missing or wrong.
- The platform stores the secret encrypted at rest. The plugin reads it from the environment variable
  `PLUGIN_SHARED_SECRET`. The secret never appears in logs, URLs, or job folders.

---

## 4. Endpoints

| Method & path | Auth | Purpose | Success |
|---|---|---|---|
| `GET /health` | No | Liveness check | `200 {"status":"ok","plugin_id":"...","version":"..."}` |
| `GET /manifest` | Yes | Describe slots, parameters, outputs | `200 <Manifest>` |
| `POST /validate` | Yes | Fast preflight on a job request; no computation | `200 <ValidationReport>` |
| `POST /jobs` | Yes | Start a job | `202 {"job_id":"..."}` |
| `GET /jobs/{job_id}` | Yes | Job status and, when finished, outputs | `200 <JobStatus>` |
| `POST /jobs/{job_id}/cancel` | Yes | Request cancellation (best effort) | `202 {"job_id":"...","state":"cancelling"}` |
| `POST /profiles/suggest` (0.5.0, optional) | Yes | Suggest a profile for a layer added to an `any` slot (section 5.5) | `200 <ProfileSuggestion>` |

- `POST /validate` must return within 60 seconds.
- `POST /jobs` returns immediately; work happens in the background.
- The plugin keeps job status for at least 24 hours after a job finishes.
- Unknown `job_id` → `404` with error code `NOT_FOUND`.
- `POST /profiles/suggest` is optional: a plugin without it answers `404` (any body). It must return within 5
  seconds. The manifest lists it in `capabilities` (section 5) when the plugin has it.

---

## 5. Manifest

```json
{
  "contract_version": "0.6.0",
  "id": "wildfire-parcel-profile",
  "name": "Wildfire Parcel Profile",
  "version": "0.2.0",
  "description": "Wildfire-relevant attributes for every parcel and neighborhood.",
  "inputs": [ <Slot>, ... ],
  "parameters": [ <Parameter>, ... ],
  "outputs": [ <Output>, ... ],
  "icon": <Icon>,
  "ui": <UiHints>,
  "capabilities": ["profiles_suggest"]
}
```

- `id`, `name`, `description` and `version` identify the plugin. The platform shows them when a plugin is
  added by URL.
- `id` is stable across versions: the platform keys registrations by it.
- `model` is **optional** (since 0.2.0). A plugin that runs a trained model may describe it as
  `{"version": "...", "trained_on": "...", "validation_summary": "..."}`. A plugin without a model omits the
  field. Consumers treat a missing `model` and `"model": null` the same.
- `capabilities` (0.5.0, optional): optional features the plugin implements. Known value: `profiles_suggest`
  (`POST /profiles/suggest`, section 5.5). Unknown values are ignored.
- `icon` and `ui` are **optional** UI hints (since 0.3.0, section 5.4). A manifest without them is complete; a
  platform that does not understand them ignores them and renders the form as in 0.2.0.

### 5.1 Slot

```json
{
  "key": "parcels",
  "label": "Parcels",
  "description": "Parcels to score. One output row per parcel.",
  "kind": "vector",
  "geometry": "polygon",
  "required": true,
  "multiple": false,
  "is_target": true,
  "context_radius_m": 0,
  "field_roles": [
    {
      "key": "parcel_id",
      "label": "Parcel ID",
      "type": "string",
      "required": true,
      "suggest": ["APN", "AIN", "PARCEL_ID", "parcel_id"]
    }
  ],
  "raster": null
}
```

| Field | Meaning |
|---|---|
| `key` | Stable identifier, `snake_case`. Used in requests and folder names. |
| `kind` | `vector`, `raster`, or `any` (0.5.0: a list of layers of any kind, each with a profile; section 5.1.1). |
| `geometry` | Vectors only: `polygon`, `line`, or `point`. Multi-part geometries of the same family are accepted. |
| `required` | If `true`, the platform must not start a job without it. |
| `multiple` | If `true`, the user may assign several layers to the slot (for example several treatment layers). |
| `is_target` | Exactly one slot per manifest has `is_target: true`. Its features define the clip extent for all other slots (section 8) and the rows of the main output. |
| `context_radius_m` | How far around the target extent this slot's data is needed, in meters. `null` means "do not clip; send the whole study area." |
| `field_roles` | Vectors only. Fields the plugin needs, by meaning. Empty list means geometry only. |
| `raster` | Rasters only: expectations used for validation (below). |
| `short_label` | Optional (0.3.0): at most 24 characters, for compact rows (form rows, tab lists). `label` remains the full name and `description` the long text the platform shows behind an info icon. |
| `profiles` | `any` slots only (0.5.0): the profiles a layer can be read with (section 5.1.1). |
| `reserved_prefixes` | `any` slots only (0.5.0, optional): prefixes the plugin uses itself; entries may not use them. |

**Field role** `type` is one of `string`, `integer`, `number`, `date`, `year`, `category`.
For `category` roles the manifest lists allowed canonical values:

```json
{
  "key": "hazard_class",
  "label": "Hazard class",
  "type": "category",
  "required": true,
  "categories": ["Moderate", "High", "Very High"],
  "suggest": ["FHSZ_Description", "HAZ_CLASS", "FHSZ"]
}
```

The user maps each distinct source value to one canonical value (or to "ignore") in the platform form.
`suggest` lists likely field names; the platform pre-selects the first case-insensitive match but the
user must be able to change it.

**Raster expectations:**

```json
"raster": {
  "raster_kind": "categorical",
  "units": "code",
  "code_scheme": "NLCD",
  "valid_codes": [11,12,21,22,23,24,31,41,42,43,52,71,81,82,90,95],
  "min": null,
  "max": null
}
```

or, for continuous rasters:

```json
"raster": { "raster_kind": "continuous", "units": "percent", "min": 0, "max": 100 }
```

### 5.1.1 Slots of kind `any` and profiles (0.5.0)

A slot of kind `any` is a **list of layers**: the user adds any number of vector layers (any geometry) or
rasters, and picks for each a **profile**, which says how the plugin reads that layer and which attributes it
makes of it. It has `multiple: true`, `geometry: null`, `raster: null`, an empty `field_roles` (roles belong to
profiles) and a non-empty `profiles` list. `context_radius_m` is the default clip radius of its entries.

```json
{
  "key": "layers", "label": "Layers", "kind": "any", "required": false, "multiple": true, "is_target": false,
  "context_radius_m": 1000, "geometry": null, "raster": null, "field_roles": [],
  "description": "Add any layer; each becomes a set of attributes per parcel.",
  "reserved_prefixes": ["bldg"],
  "profiles": [
    { "id": "dated_points", "label": "Dated points", "short_label": "Dated Points",
      "help": "Ignitions or incidents with a date: density and years since the newest.",
      "accepts": ["point"], "fallback_for": [], "default_prefix": "ign", "context_radius_m": 5000,
      "field_roles": [ { "key": "date", "label": "Date", "type": "date", "required": true,
                         "suggest": ["DISCOVERY_DATE", "DATE"] } ],
      "parameters": [ { "key": "radii_m", "label": "Radii (m)", "type": "int_list", "default": [2000],
                        "min": 10, "max": 5000 } ] }
  ]
}
```

**Profile** fields:

| Field | Meaning |
|---|---|
| `id` | `snake_case`, unique within the slot. |
| `label`, `short_label`, `help` | Display: full name, at most 24 characters, long text. `short_label` and `help` are optional. |
| `accepts` | Layer kinds the profile reads: `raster_continuous`, `raster_categorical`, `polygon`, `line`, `point` (non-empty). |
| `fallback_for` | Kinds (a subset of `accepts`) for which this is the **fallback** profile: the one the platform picks when it has no better suggestion. Across the slot's profiles, every kind that any profile accepts has **exactly one** fallback. |
| `field_roles` | As for slots (section 5.1), for vector layers read with this profile. |
| `parameters` | As in section 5.2, with keys **local to the profile**. `group` and `depends_on` are not used; `visible_when` may reference parameters of the same profile only. |
| `context_radius_m` | Optional: the clip radius of an entry with this profile (meters; `null` = the whole study area). Absent = the slot's. Radius parameters of the profile should not exceed it. |
| `default_prefix` | Optional: a prefix to propose for an entry with this profile (it still has to be unique). |

**Rasters:** whether a raster is continuous or categorical is a property of the profile, not of the file; the
platform offers a raster every profile that accepts `raster_continuous` or `raster_categorical`, and a vector
layer the profiles that accept its geometry.

**The form:** the platform shows the slot as a list. For each layer: a profile picker (profiles that accept the
layer's kind, the suggested one preselected), a prefix box, the chosen profile's field roles and value maps,
and its parameters (rendered like section 5.2, inside the layer's row). UI hints (section 5.4) place the slot
like any other; they do not place profile parameters.

**Prefixes.** Each entry has a `prefix` matching `^[a-z][a-z0-9_]{0,15}$`, unique among the request's entries,
and not one of the slot's `reserved_prefixes`. The plugin names the entry's output columns with it
(`<prefix>_<metric>…`). Without a suggestion, the platform derives a prefix from the layer's name:

1. lower-case it; replace every run of characters other than `a–z` and `0–9` by one `_`;
2. drop leading characters until the first letter, and leading and trailing `_`; if nothing is left, use `layer`;
3. cut to 16 characters (and drop a trailing `_`);
4. if the result is taken or reserved, append `_2`, `_3`, … (cutting the base so the whole stays at most 16
   characters) until it is free.

### 5.2 Parameter

```json
{
  "key": "hex_resolution",
  "label": "Neighborhood size (H3 resolution)",
  "type": "enum",
  "default": 8,
  "options": [7, 8, 9],
  "help": "8 ≈ 0.7 km² per cell."
}
```

`type` is one of `integer`, `number`, `string`, `boolean`, `enum`, `int_list`, `enum_list`.
Optional keys: `min`, `max`, `options` (required for `enum` and `enum_list`), `help`, `group`, `depends_on`,
`short_label` (0.3.0: at most 24 characters, for compact rows; `label` stays the full name and `help` the long
text behind an info icon), `visible_when` (0.4.0, below).

| Type | Value in the request | Rules |
|---|---|---|
| `enum` | one option value | `default` is one of `options` |
| `int_list` | list of integers | `min` / `max` apply to each item |
| `enum_list` (0.2.0) | list of option values (a multi-select) | `default` is a list of option values. The value lists distinct options, in any order; an empty list is allowed unless `help` says otherwise. The plugin rejects any other value with `BAD_REQUEST` |

Display and dependency keys (0.2.0, optional):

| Key | Meaning |
|---|---|
| `group` | Where the platform shows the parameter. If it equals a slot key, the parameter is shown with that slot; otherwise it names a section ("Neighborhoods", "Output"), and parameters with the same `group` are shown together in manifest order. No `group` = the general section. |
| `depends_on` | A slot key from this manifest's `inputs`. While that slot has no input assigned, the platform **hides** the parameter and **omits** it from the request. |
| `visible_when` (0.4.0) | A condition on **another parameter's current value**, or a list of conditions that must **all** hold. While it is false, the platform **hides** the parameter and **omits** it from the request, exactly as for `depends_on`. |

**Conditions** (`visible_when`, 0.4.0, optional). Each condition names one parameter and exactly one test:

| Condition | True when the referenced parameter's value… | Referenced types |
|---|---|---|
| `{"param": "<key>", "equals": <value>}` | equals the value | any type except `int_list` and `enum_list` |
| `{"param": "<key>", "in": [<values>]}` | is one of the values | any type except `int_list` and `enum_list` |
| `{"param": "<key>", "includes": <value>}` | (a list) contains the value | `enum_list` |

- **Hidden parameters cascade.** A condition on a parameter that is itself hidden (by `depends_on` or by its own
  `visible_when`) is false, so the platform evaluates the conditions in dependency order and hides everything
  downstream of a hidden parameter.
- The plugin treats a parameter whose condition is false like one whose `depends_on` slot is empty: it takes its
  **default**, and a value sent anyway is ignored without an error (section 6). It evaluates the conditions on
  the request's values (defaults filled in), in the same dependency order.
- **Rules** (checked by the plugin and the contract test): the referenced parameter exists and is not the
  parameter itself; the test fits its type and the value(s) are valid values for it (`includes`: one of its
  `options`); the references form no cycle (following `visible_when` from parameter to parameter never comes back
  to where it started).

```json
{
  "key": "hex_resolution",
  "label": "Neighborhood size (H3 resolution)",
  "type": "enum",
  "default": 8,
  "options": [7, 8, 9],
  "visible_when": [ { "param": "output_neighborhoods", "equals": true }, { "param": "units", "includes": "hex" } ]
}
```

```json
{
  "key": "tree_canopy_radii_m",
  "label": "Canopy radii (m)",
  "type": "int_list",
  "default": [30, 100],
  "min": 10,
  "max": 1000,
  "group": "tree_canopy",
  "depends_on": "tree_canopy",
  "help": "Up to 1,000 m: the data is clipped to 1,000 m around the parcels."
}
```

```json
{
  "key": "units",
  "label": "Neighborhood units",
  "type": "enum_list",
  "default": ["hex"],
  "options": ["hex", "areas", "clusters"],
  "group": "Neighborhoods"
}
```

### 5.3 Output

```json
{ "key": "parcel_profile", "kind": "vector", "geometry": "polygon", "description": "One row per target feature." }
```

`kind` is `vector`, `report`, `bundle` (a zip such as a static results site), or `raster` (0.2.0: a
GeoTIFF, section 10).

- **Optional keys:** a `raster` output may carry `label` and `units`, the defaults for what the job status
  reports.
- **Bundle metadata** (0.4.0, optional): a `bundle` output may carry `bundle`, an object describing what the zip
  holds (named `bundle` because `kind` is taken):

  ```json
  { "key": "site", "kind": "bundle", "description": "Static results site (site.zip).",
    "bundle": { "kind": "site", "entry": "index.html", "contains_property_data": true } }
  ```

  | Key | Meaning |
  |---|---|
  | `kind` | `site` (a static website: HTML, scripts and data, no server code) or `file` (anything else, for download only) |
  | `entry` | `site` only: the page to open, a relative path inside the zip with forward slashes (`index.html`) |
  | `contains_property_data` | In the manifest: whether a run **can** put property-level data (one record per parcel or other target feature) in the bundle. In the job status (section 9): whether **this run's** bundle does |

  Unknown `kind` values are treated as `file`. The job status entry of each bundle repeats these keys with this
  run's values (section 9).
- **Outputs are possibilities, not promises.** A run produces the subset its inputs and parameters call for,
  and the job status lists what was produced.

### 5.4 UI hints (0.3.0, optional; extended in 0.4.0)

Declarative hints that the platform renders generically: no plugin-specific code on the platform side.
Everything here is optional and changes only **how** the form looks, never what is sent: the request
(section 6) is the same with or without hints. A platform that does not understand a hint ignores it.

#### Icon

```json
"icon": { "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\">…</svg>", "accent": "#E4572E" }
```

- Exactly one of `svg` (inline SVG markup) or `png_base64` (a base64-encoded PNG), at most **32 KB**
  (32,768 bytes of the string).
- **Self-contained:** no external references (privacy and content security policy). An SVG must not contain
  `<script>`, `<foreignObject>`, event-handler attributes (`on…=`), or `href` / `xlink:href` / `url(…)` values
  other than same-document fragments (`#id`). The `xmlns` namespace declaration is allowed.
- `accent` (optional): a hex color `#RRGGBB` the platform may use for headers and highlights.
- The platform shows the icon in plugin lists and form headers.

#### `ui`

```json
"ui": {
  "tabs": [
    { "id": "inputs", "label": "Inputs", "columns": 1,
      "content": [ { "slots": "required" }, { "section": "Optional data", "content": [ { "slots": "optional" } ] } ] },
    { "id": "neighborhoods", "label": "Neighborhoods", "description": "How parcels are summarized.",
      "content": [ { "parameters": ["mode", "units", "hex_resolution"] } ] },
    { "id": "attributes", "label": "Attributes", "content": [ { "groups": ["buildings", "elevation"] } ] }
  ],
  "presets": [
    { "id": "standard", "label": "Standard", "description": "The defaults.", "parameters": {} },
    { "id": "quick", "label": "Quick", "description": "Fewer columns.", "parameters": { "percentiles": false } }
  ],
  "widgets": { "mode": "radio", "units": "chips", "percentiles": "toggle" }
}
```

**Tabs** (`tabs`, ordered; the first is the default tab): `{id, label, description?, columns?, content}`.

- `id`: unique within the manifest, `snake_case`. `label`: shown on the tab. `description`: optional text under
  the tab label.
- `columns`: `1` or `2` (optional; the platform defaults to 2 columns for parameters and 1 for slots).
- `content`: an ordered list of **items**, each an object with exactly one of these keys:

| Item | Places |
|---|---|
| `{"slots": "required"}` / `{"slots": "optional"}` | every slot with `required: true` / `false` that no other item places |
| `{"slots": [slot keys]}` | those slots, in that order |
| `{"parameters": [parameter keys]}` | those parameters, in that order |
| `{"groups": [group names or slot keys]}` | every parameter whose `group` matches and that no `parameters` item places, as one titled section per group (a slot key's section is titled with the slot's `short_label` or `label`) |
| `{"section": "Title", "content": [items]}` | a titled section holding items (one level: a section's items are not sections) |
| `{"presets": true}` (0.4.0) | the preset picker (`ui.presets`), at this position. At most once across all tabs. If no tab holds it and there are presets, the platform shows the picker in its own "Presets" tab (first). A platform that does not know the item ignores it and shows the picker where it did before |

- **Placement:** every slot and every parameter appears in **at most one** place across all tabs. Explicit
  placements (`slots` lists, `parameters`) take precedence over `slots: "required" | "optional"` and over
  `groups`. Anything not placed goes to a platform default tab "More" (shown last, only when it has content).
- Parameters keep their behavior wherever they are placed: `depends_on` still hides them while their slot is
  empty (section 5.2), and an empty section or tab is not shown.
- Unknown item kinds, and unknown keys, are ignored by the platform (forward compatibility).

**Presets** (`presets`, ordered): `{id, label, description, parameters}`.

- Choosing a preset sets every listed parameter to its value and every other parameter to its default, so a
  preset with empty `parameters` restores the defaults. A preset `"standard"` with empty `parameters` is
  recommended as the first preset.
- Values must be valid for their parameter definitions (type, `options`, `min` / `max`, distinct `enum_list`
  items), and keys must be parameters of this manifest. A preset may set a parameter whose `depends_on` slot is
  empty; the platform still omits it from the request.
- The user can change any value after choosing a preset; the platform may show which preset, if any, matches the
  current values.

**Widgets** (`widgets`): `{parameter key: widget}`, hints only.

| Widget | For |
|---|---|
| `select` | `enum` |
| `radio` | `enum` (few options) |
| `chips` | `enum_list` |
| `toggle` | `boolean` |
| `card_toggle` (0.4.0) | `boolean`: a large selectable card showing the parameter's `short_label` (or `label`) and its `help`. Parameters with this widget placed next to each other are shown as a row of cards. Falls back to `toggle` |
| `slider` | `integer` or `number` with both `min` and `max` |
| `number` | `integer` or `number` |

An unknown widget, or one that does not fit the parameter's type, falls back to the type's default widget.

**Checks (plugin side, and in the contract test):** every referenced slot, parameter and group exists; no slot or
parameter is placed twice; tab and preset `id`s are unique; sections are not nested; preset values are valid;
widgets fit their parameter types; `short_label` is at most 24 characters; the icon has one image, is at most
32 KB, is self-contained, and `accent` is `#RRGGBB`. Since 0.4.0 also: `visible_when` conditions follow the rules
of section 5.2 (no unknown or self references, tests that fit the type, valid values, no cycles); a `presets`
item is `true`, appears at most once, and only when there are presets; `bundle` metadata has a known shape (an
`entry` for a `site`, a relative path).

### 5.5 Profile suggestions (0.5.0, optional)

`POST /profiles/suggest` proposes a profile for a layer the user adds to an `any` slot. The platform calls it
when the layer is added; when the plugin has no such endpoint (`404`), fails, or does not answer within 5
seconds, the platform uses the slot's fallback profile for the layer's kind and derives the prefix itself
(section 5.1.1). The user can change everything afterwards.

The request holds **metadata only**, never features, geometries or pixels:

```json
{
  "slot": "layers",
  "name": "SRA FHSZ 2024",
  "kind": "vector",
  "geometry": "polygon",
  "fields": [ { "name": "FHSZ_Description", "type": "string" }, { "name": "SRA", "type": "string" } ],
  "raster": null,
  "sample_values": { "FHSZ_Description": ["Very High", "High", "Moderate"] },
  "taken_prefixes": ["canopy"]
}
```

| Key | Meaning |
|---|---|
| `slot` | The `any` slot's key. |
| `name` | The layer's display name. |
| `kind` | `raster` or `vector`. |
| `geometry` | Vectors: `polygon`, `line` or `point`; `null` for rasters. |
| `fields` | Vectors: `[{name, type}]`, `type` one of `string`, `integer`, `number`, `date`, `boolean`, `other`. |
| `raster` | Rasters: `{dtype, nodata, min, max, band_count, crs}` (`crs` as `EPSG:<code>` or WKT; any may be `null`). |
| `sample_values` | Optional: up to **5** string fields, each with up to **50** distinct values (each at most 100 characters). For rasters, the key `"band_1"` may hold up to 50 distinct pixel values (numbers). |
| `taken_prefixes` | Optional: prefixes already used by the request's other entries. |

Anything larger is rejected with `BAD_REQUEST`. The response (`200`):

```json
{
  "profile": "hazard_classes",
  "confidence": 0.9,
  "prefix": "hazard",
  "field_map": { "hazard_class": "FHSZ_Description" },
  "value_map": { "hazard_class": { "Very High": "Very High", "High": "High", "Moderate": "Moderate" } },
  "options": {},
  "reasons": ["name mentions FHSZ", "field FHSZ_Description"],
  "alternatives": [ { "profile": "polygon_fields", "confidence": 0.3 } ]
}
```

- `profile` accepts the layer's kind; `confidence` is 0–1; `prefix` follows section 5.1.1 and avoids
  `taken_prefixes` and the reserved prefixes.
- `field_map` and `value_map` use the profile's roles and the request's field names and sample values.
- `options` (optional) are profile parameter values to preset; `reasons` (optional) are short human-readable
  explanations.
- `alternatives` lists other profiles that accept the kind, by decreasing confidence (possibly empty).
- The plugin treats the request like any other: it logs no names, fields or values (section 14).

---

## 6. Job request

The same body is sent to `POST /validate` and `POST /jobs`.

```json
{
  "contract_version": "0.6.0",
  "run_id": "run_8f3c2a",
  "inputs": {
    "parcels": [
      {
        "path": "run_8f3c2a/inputs/parcels/0.gpkg",
        "layer": "data",
        "source": { "platform_layer_id": "lyr_123", "catalog_source_id": null, "name": "LA hazard-zone parcels" },
        "field_map": { "parcel_id": "APN" },
        "value_map": {}
      }
    ],
    "hazard_zones": [
      {
        "path": "run_8f3c2a/inputs/hazard_zones/0.gpkg",
        "layer": "data",
        "source": { "platform_layer_id": null, "catalog_source_id": "cat_88", "name": "SRA FHSZ 2024" },
        "citation": { "title": "Fire Hazard Severity Zones in State Responsibility Areas", "publisher": "CAL FIRE",
                      "year": 2024, "url": "https://osfm.fire.ca.gov/what-we-do/community-wildfire-preparedness-and-mitigation/fire-hazard-severity-zones",
                      "accessed": "2026-11-20", "license": "Public domain" },
        "field_map": { "hazard_class": "FHSZ_Description" },
        "value_map": { "hazard_class": { "Very High": "Very High", "VH": "Very High", "High": "High" } }
      }
    ],
    "elevation": [
      {
        "path": "run_8f3c2a/inputs/elevation/0.tif",
        "layer": null,
        "source": { "platform_layer_id": null, "catalog_source_id": "cat_12", "name": "USGS 1/3 arc-second DEM" },
        "field_map": {},
        "value_map": {}
      }
    ]
  },
  "parameters": { "hex_resolution": 8, "aggregate": "hex", "units": ["hex", "areas"] },
  "context": { "project_name": "LA County wildfire demo", "study_area_name": "La Cañada Flintridge",
               "run_label": "Inspection planning, November 2026" }
}
```

Rules:

- Every slot value is a **list**, even when `multiple` is `false` (then the list has at most one entry).
- Empty optional slots are omitted or sent as `[]`.
- **`context`** (0.6.0, optional, request level): where the job comes from on the platform, sent with every job
  (`POST /validate` and `POST /jobs`). An object with optional string keys:

  | Key | Meaning |
  |---|---|
  | `project_name` | The platform project the run belongs to |
  | `study_area_name` | The study area's display name (e.g. "La Cañada Flintridge") |
  | `run_label` | A short label the user gave the run (e.g. "Inspection planning, November 2026") |

  Plugins **must not require it**; a missing key means "unknown". A `context` that is not an object, and keys that
  are not non-empty strings, are ignored (no error). Plugins may show these names in their outputs (report covers,
  titles) and must not log them (section 14). They never change what is computed.
- `run_id` must match `^[A-Za-z0-9_-]{1,64}$` (it becomes a folder name). Anything else is rejected
  with `BAD_REQUEST`.
- `path` is **relative to the jobs root** (section 7). Never absolute.
- Request paths are always relative with forward slashes (`"run_x/inputs/parcels/0.gpkg"`), on every
  operating system. Backslashes and drive letters (`C:`) are rejected with `PATH`.
- `field_map` maps role key → source field name. Missing optional roles are omitted.
- **`citation`** (0.6.0, optional, on any entry of any slot): where the layer comes from, for the plugin's
  reports and data-source lists. An object with optional keys:

  | Key | Meaning |
  |---|---|
  | `title` | The dataset's title (e.g. "Fire Hazard Severity Zones in State Responsibility Areas") |
  | `publisher` | Who publishes it (an agency or organization) |
  | `year` | Publication year (integer or string); or `version` when the dataset is versioned rather than dated |
  | `version` | Version label (e.g. "2.1", "LF 2023") |
  | `url` | Where it can be found (HTTPS) |
  | `accessed` | When the platform obtained it, ISO 8601 date (`YYYY-MM-DD`) |
  | `license` | License or terms (e.g. "Public domain", "CC BY 4.0") |

  The platform fills what it knows (from its catalog, or what the user entered) and omits the rest. Plugins
  **must not require it**: when `citation` is absent, or a key is missing, they fall back to `source.name` (the
  layer name). A `citation` that is not an object, or keys of the wrong type, are ignored (no error). Plugins never
  fetch the `url` (section 14).
- **Entries of an `any` slot** (0.5.0) also carry:
  - `profile`: the id of one of the slot's profiles that accepts the layer's kind (required);
  - `prefix`: the entry's column prefix (required; rules in section 5.1.1);
  - `options`: `{parameter key: value}` for the profile's parameters (optional; missing keys take their
    defaults, parameters whose `visible_when` is false are omitted). The plugin validates them against the
    profile's parameters like top-level parameters (`BAD_REQUEST` for invalid values; unknown keys are ignored
    with a warning);
  - `field_map` and `value_map` refer to the **profile's** field roles.

  ```json
  "layers": [
    { "path": "run_8f3c2a/inputs/layers/0.tif", "layer": null,
      "source": { "platform_layer_id": null, "catalog_source_id": "cat_31", "name": "NLCD Tree Canopy Cover" },
      "profile": "tree_canopy", "prefix": "canopy", "options": { "radii_m": [30, 100] },
      "field_map": {}, "value_map": {} },
    { "path": "run_8f3c2a/inputs/layers/1.gpkg", "layer": "data",
      "source": { "platform_layer_id": "lyr_9", "catalog_source_id": null, "name": "FPA-FOD ignitions" },
      "profile": "dated_points", "prefix": "ign", "options": {},
      "field_map": { "date": "DISCOVERY_DATE" }, "value_map": {} }
  ]
  ```

- **Clipping an `any` slot:** each entry is clipped with its profile's `context_radius_m` (section 5.1.1), or the
  slot's when the profile has none.
- **Errors for entries:** an unknown profile, an invalid, duplicate or reserved prefix, or invalid options →
  `BAD_REQUEST`; a profile that does not accept the layer's kind → `INPUT_KIND` (both with `slot` set and
  `details.entry` = the entry's index).
- `value_map` maps role key → { source value (as string) → canonical value or `"__ignore__"` }.
- `parameters` contains every parameter except those whose `depends_on` slot is empty (0.2.0) and those whose
  `visible_when` is false (0.4.0). The platform fills defaults for anything the user did not change.
- **The plugin is lenient about parameters.**
  - A missing parameter takes its default.
  - A parameter sent although its `depends_on` slot is empty, or although its `visible_when` is false (0.4.0),
    is ignored; it takes its default and produces no error.
  - An unknown parameter is ignored, with a warning.

---

## 7. Files and the jobs folder

### 7.1 Local mode (v0.1 — the only mode implemented now)

Both sides are configured with an environment variable `PLUGIN_JOBS_ROOT` pointing to the **same
directory** (when the plugin runs in a container, the host folder is mounted there; the two absolute
paths may differ, which is why requests use relative paths).

```
{PLUGIN_JOBS_ROOT}/
└── {run_id}/
    ├── request.json            # written by platform (copy of the job request)
    ├── inputs/
    │   └── {slot_key}/
    │       ├── 0.gpkg           # vector input, one layer named "data"
    │       └── 0.tif            # raster input
    ├── outputs/                # written by plugin only
    │   ├── result.gpkg
    │   ├── report.json
    │   ├── site.zip            # optional bundle
    │   └── <key>.tif           # optional raster outputs (0.2.0)
    └── status.json             # written by plugin; mirrors GET /jobs/{id}
```

- The platform creates `{run_id}/` and `inputs/`. The plugin creates `outputs/` and `status.json`.
- The platform deletes run folders older than 7 days (configurable).

### 7.2 Input formats

| Kind | Format | Requirements |
|---|---|---|
| Vector | GeoPackage, single layer named `data` | CRS defined (platform exports EPSG:4326). Geometry column present. Field names exactly as in the source. |
| Raster | GeoTIFF (tiled, compressed) | CRS defined. NoData defined. **Native grid preserved: no resampling, no reprojection.** Single band unless the slot says otherwise. |

### 7.3 Remote mode (planned, v0.2 — do not implement yet)

`path` is replaced by `url` (a presigned HTTPS GET URL to object storage), and outputs are uploaded to
presigned PUT URLs supplied in the request. The plugin only accepts URLs whose host is on an allowlist
set by `PLUGIN_ALLOWED_URL_HOSTS`.

---

## 8. Clipping and coverage

- **The platform clips.** For each non-target slot, it computes the bounding box of all target features,
  expands it by that slot's `context_radius_m` (in meters, using the project's analysis CRS), and
  clips the input to that box. `null` radius → clip to the project study area instead.
- Vector clipping keeps whole features that intersect the box (features are not cut).
- Raster clipping takes the window of the native grid covering the box (no resampling).
- There is **no feature-count cap** on plugin exports (the normal 50,000-feature export cap does not apply).
- **The plugin checks coverage.** In validation it confirms each raster covers the target extent plus the
  slot's radius. Target features too close to a data edge are reported as warnings with counts.

---

## 9. Job status

```json
{
  "job_id": "job_41aa",
  "run_id": "run_8f3c2a",
  "state": "running",
  "phase": "computing_features",
  "progress": 0.42,
  "message": "Computing vegetation features (120,000 / 284,000 parcels)",
  "started_at": "2026-11-14T18:02:11Z",
  "finished_at": null,
  "warnings": [],
  "error": null,
  "outputs": null
}
```

- `state`: `queued` → `running` → one of `succeeded`, `failed`, `cancelled`.
- `progress`: 0.0–1.0, monotonic non-decreasing.
- `phase`: plugin-defined short identifier; `message` is human-readable.
- On `succeeded`, `outputs` is:

```json
"outputs": {
  "result": { "path": "run_8f3c2a/outputs/result.gpkg", "layers": ["parcel_profile", "hex_summary"] },
  "report": { "path": "run_8f3c2a/outputs/report.json" },
  "bundles": [ { "key": "site", "path": "run_8f3c2a/outputs/site.zip", "label": "Results site",
                  "kind": "site", "entry": "index.html", "contains_property_data": false } ],
  "rasters": [ { "key": "canopy_change", "path": "run_8f3c2a/outputs/canopy_change.tif",
                 "label": "Canopy change 2019–2024", "units": "percent points" } ]
}
```

- **`rasters`** (0.2.0, optional): one entry per raster output produced, each
  `{key, path, label, units}`.
  - `key` is a manifest output of kind `raster`.
  - `units` may be `null` for unitless or categorical rasters.
  - Missing, or `[]`, when the run produced no rasters.
- **`bundles`** is `[]` when there are none. Each entry may carry the bundle metadata of section 5.3 (0.4.0):
  `kind`, `entry` and `contains_property_data`, with this run's values.
  - The platform **may host** a bundle of kind `site` (serve it and open `entry`), behind its own access controls.
  - A bundle with `contains_property_data: true` **stays private** to the project: the platform must not publish
    it or make it reachable outside its access controls unless the user explicitly chooses to share it, and it
    should say that it holds property-level data. A bundle **without** `contains_property_data` is treated as if
    it were `true`.
  - A bundle without `kind` is a `file`: offered for download only.

- On `failed`, `error` is an Error object (section 12).
- The platform polls every 2 seconds and stops when `state` is terminal.

---

## 10. Outputs

- **`result.gpkg`** contains one GeoPackage layer per `vector` output produced in this run, plus a
  non-spatial table `run_report`: a single row holding the report JSON in a text column `report_json`.
- All vector outputs are **EPSG:4326**.
- **The main output layer** is the one built from the target slot. **When it is produced**, it has exactly
  one row per input target feature, in any order, keyed by the target's ID role (`parcel_id` for this
  plugin). Features that could not be processed are kept with `scored = false` and a `skip_reason`.
- **Runs without a main layer.** A plugin may offer a run configuration that produces no main layer, such
  as a summaries-only run for privacy (0.2.0). `outputs.result.layers` then lists only the layers produced.
- **Raster outputs (0.2.0):** one GeoTIFF per raster output, at `outputs/<key>.tif`.
  - CRS and NoData are defined; it is tiled and compressed.
  - It has a single band unless report.json documents more.
  - It is listed in `outputs.rasters` and documented in report.json `rasters`.
- Field names: lowercase `snake_case`, ≤ 63 characters, ASCII.
- Every field of every output layer is documented in `report.json` → `fields`.

---

## 11. Run report (`report.json`)

```json
{
  "contract_version": "0.6.0",
  "plugin_id": "wildfire-parcel-profile",
  "plugin_version": "0.2.0",
  "run_id": "run_8f3c2a",
  "started_at": "...",
  "finished_at": "...",
  "inputs_used": {
    "parcels": [ { "name": "LA hazard-zone parcels", "platform_layer_id": "lyr_123", "catalog_source_id": null, "feature_count": 284113 } ]
  },
  "inputs_missing": ["utility_threat"],
  "parameters": { "hex_resolution": 8 },
  "counts": { "targets": 284113, "scored": 279550, "skipped": 4563 },
  "skip_reasons": { "no_building": 4210, "outside_raster_coverage": 353 },
  "warnings": [ { "code": "EDGE_PROXIMITY", "message": "...", "count": 120 } ],
  "fields": {
    "parcel_profile": [
      { "name": "canopy_mean_100m", "type": "number", "units": "percent", "group": "tree_canopy",
        "description": "Mean tree canopy cover within 100 m of the analysis point." }
    ]
  },
  "rasters": {
    "canopy_change": { "band": "canopy_change", "units": "percent points", "nodata": -9999,
                       "description": "Tree canopy 2024 minus 2019." }
  },
  "style_hints": [
    { "layer": "parcel_profile", "type": "graduated", "field": "canopy_mean_100m", "classes": 5, "ramp": "YlGn" },
    { "layer": "hex_summary", "type": "graduated", "field": "n_parcels", "classes": 5, "ramp": "YlOrRd" }
  ],
  "timings_s": { "validate": 3.1, "features": 410.2, "score": 22.5, "write": 18.0 }
}
```

The platform renders the report generically (counts, warnings, metrics, fields, rasters). It never
needs plugin-specific code to display it.

**Optional keys (0.2.0; 0.6.0):**

- `model_version` and `metrics` may be omitted: a plugin without a model has neither. Consumers treat a
  missing key and `null` the same.
- `rasters` documents each raster output produced, keyed like `outputs.rasters`:
  `{band, units, nodata, description}`. `band` is the band name, and `units` may be `null`. It is omitted
  when no raster was produced.
- Each `inputs_used` entry may repeat the request entry's `citation` (0.6.0), with only the keys that were given.
- `context` (0.6.0) may repeat the request's `context`, with only the keys that were given; omitted when none.

---

## 12. Errors

```json
{ "code": "FIELD_ROLE", "message": "Field 'YEAR_' mapped to 'fire_year' contains values outside 1878–2026.",
  "slot": "fire_history", "details": { "bad_values_sample": ["0", "9999"] } }
```

| Code | Meaning |
|---|---|
| `AUTH` | Missing or wrong secret |
| `BAD_REQUEST` | Malformed JSON or schema violation |
| `CONTRACT_VERSION` | Incompatible contract version |
| `NOT_FOUND` | Unknown job |
| `INPUT_MISSING` | Required slot or file missing |
| `INPUT_KIND` | Wrong kind or geometry for the slot |
| `CRS_MISSING` | Input has no CRS |
| `FIELD_ROLE` | Required role unmapped, field missing, or invalid values |
| `VALUE_RANGE` | Raster values or codes outside expectations |
| `COVERAGE` | Raster does not cover the target extent |
| `PATH` | Path escapes the jobs root or does not exist |
| `TOO_LARGE` | Input exceeds limits |
| `TIMEOUT` | Run exceeded the time limit |
| `CANCELLED` | Cancelled by request |
| `INTERNAL` | Unexpected plugin error (details logged by the plugin) |

HTTP status: `400` for request/validation errors, `401` for `AUTH`, `404` for `NOT_FOUND`,
`409` for `CONTRACT_VERSION`, `500` for `INTERNAL`. Job-time failures are reported through
`GET /jobs/{id}` with `state: failed`, not through HTTP errors.

`ValidationReport` (from `POST /validate`):

```json
{ "ok": false,
  "slots": { "parcels": { "status": "ok", "messages": [] },
             "elevation": { "status": "error", "messages": ["Raster has no CRS."] },
             "utility_threat": { "status": "skipped", "messages": ["Optional slot empty; related columns will be omitted."] } },
  "errors": [ <Error>, ... ],
  "warnings": [ ... ] }
```

Slot `status` is `ok`, `warning`, `error`, or `skipped`.

---

## 13. Limits (defaults; configurable by environment variables on the plugin)

| Limit | Default | Env var |
|---|---|---|
| Max total input size per run | 20 GB | `PLUGIN_MAX_INPUT_BYTES` |
| Max target features | 2,000,000 | `PLUGIN_MAX_TARGETS` |
| Max run time | 4 hours | `PLUGIN_MAX_RUNTIME_S` |
| Concurrent jobs | 1 (others queue) | `PLUGIN_MAX_CONCURRENT` |

---

## 14. Security rules

1. Bearer secret on every request except `/health`; constant-time comparison.
2. **Path confinement:** the plugin resolves every path with `realpath` and rejects (`PATH`) any path not
   inside `PLUGIN_JOBS_ROOT/{run_id}/`.
3. The plugin never makes outbound network requests during a job in local mode.
4. The plugin never executes code or SQL supplied in a request.
5. Logs contain IDs, counts, and timings only — never secrets, file contents, or attribute values.
6. The plugin runs as a non-root user in its container.
7. On the hosted deployment, the plugin is a private service reachable only from the platform API.

---

## 15. Conformance

- The plugin repo provides **mock mode** (`PLUGIN_MODE=mock`): same endpoints and manifest, but jobs
  return correctly shaped outputs with synthetic values within seconds. The platform is built and
  tested against mock mode.
- The plugin repo provides a **contract test**: `python tools/contract_test.py --base-url URL --secret S --jobs-root PATH`
  It writes small fixture inputs into a run folder, calls every endpoint, and checks every response,
  status transition, output layer, field documentation, and error case against this document.
  It must pass against both mock mode and real mode.

---

## 16. Changing this contract

1. Edit this file in the plugin repo; bump `contract_version`.
2. Copy it to the platform repo (`docs/PLUGIN_CONTRACT.md`).
3. Update the contract test, then both codebases, until the contract test passes against mock and real modes.

---

## 17. Changelog

| Version | Change |
|---|---|
| 0.6.0 | Additive only; manifests, requests and outputs valid under 0.5.x stay valid. **Requests (section 6):** an optional `citation` object on every input entry (`title`, `publisher`, `year` or `version`, `url`, `accessed`, `license`); plugins must not require it and fall back to the layer name. An optional request-level `context` object (`project_name`, `study_area_name`, `run_label`), sent by the platform with every job; plugins must not require it, may show it in outputs, and never log it. **Run report (section 11):** `inputs_used` entries may repeat the citation, and `context` may repeat the request's context. |
| 0.5.0 | Additive only; manifests, requests and outputs valid under 0.4.0 stay valid. **Slots (section 5.1.1):** kind `any`, a list of layers of any kind, each read with one of the slot's `profiles` (`accepts`, `fallback_for` with exactly one fallback per kind, per-profile `field_roles` and `parameters`, optional `context_radius_m` and `default_prefix`); optional `reserved_prefixes`; a prefix rule the platform can apply itself. **Requests (section 6):** entries of an `any` slot carry `profile`, `prefix` and `options`. **Endpoint (section 5.5):** optional `POST /profiles/suggest` (metadata only) returning a profile, confidence, prefix, field and value maps, options and alternatives; the platform falls back to the fallback profile when it is missing or fails. **Manifest:** optional `capabilities` (`profiles_suggest`). |
| 0.4.0 | Additive only; manifests, requests and outputs valid under 0.3.0 stay valid, and a platform that ignores the new keys works as before. **Parameters (section 5.2):** optional `visible_when`, a condition (`equals`, `in`, or `includes` for `enum_list`) or a list of conditions on other parameters; a hidden parameter is omitted from the request and takes its default in the plugin, and hiding cascades; no cycles. **UI hints (section 5.4):** a `{"presets": true}` tab item for the preset picker (otherwise the platform shows its own Presets tab); widget `card_toggle` for booleans. **Bundles (sections 5.3, 9):** optional metadata `kind` (`site` / `file`), `entry` and `contains_property_data` on bundle outputs and on `outputs.bundles` entries; the platform may host `site` bundles and keeps bundles with property data (or without the flag) private unless the user explicitly shares them. |
| 0.3.0 | Additive only; manifests, requests and outputs valid under 0.2.0 stay valid, and a platform that ignores the new keys works as before. **Manifest (section 5.4):** optional `icon` (`svg` or `png_base64`, at most 32 KB, self-contained; optional `accent` `#RRGGBB`) and optional `ui` hints: ordered `tabs` of content items (`slots`, `parameters`, `groups`, one-level `section`), each slot and parameter placed at most once and the rest in a default "More" tab; `presets` of parameter values; `widgets` hints with fallbacks; per-tab `columns`. **Slots and parameters:** optional `short_label` (at most 24 characters). |
| 0.2.0 | Additive and relaxing only; requests and outputs valid under 0.1.1 stay valid. **Parameters:** new type `enum_list`; optional `group` and `depends_on`; section 6 omits parameters whose `depends_on` slot is empty, and the plugin is lenient about missing, irrelevant and unknown parameters. **Outputs:** new kind `raster` (GeoTIFF `outputs/<key>.tif`; JobStatus `outputs.rasters` `[{key, path, label, units}]`; report.json `rasters` `{band, units, nodata, description}`). **Optional:** manifest `model`, report.json `model_version` and `metrics`. Section 10: the main layer is required only when produced. Section 2: the MINOR-bump rule while MAJOR is 0. |
| 0.1.1 | Section 6: `run_id` format `^[A-Za-z0-9_-]{1,64}$`; request paths are relative with forward slashes only (backslashes and drive letters rejected with `PATH`). Clarifications only; no shape changes. |
| 0.1.0 | Initial version. |
