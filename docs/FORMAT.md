# AvioWeave Trace export format, version 1

AvioWeave Trace saves and exports a plain [GeoJSON](https://datatracker.ietf.org/doc/html/rfc7946)
`FeatureCollection` (WGS 84 longitude/latitude, coordinates rounded to 7 decimals, about 1 cm). Any GIS tool can
open it. It is the observer input for the rail manual corrections described in avioweave/terrain's
[docs/FORMAT-rail.md](https://github.com/avioweave/terrain/blob/main/docs/FORMAT-rail.md): a person marks what they
see on public aerial imagery, and the rail layer build reviews those marks against the detected track graph.

## File

```json
{
  "type": "FeatureCollection",
  "avioweave_trace": 1,
  "name": "Riverside yard check",
  "exported": "2026-12-29T21:04:11.512Z",
  "features": [
    {
      "type": "Feature",
      "id": "0f6d3c1e-5b0a-4c3e-9f55-0b8f5f8c2a91",
      "geometry": { "type": "LineString", "coordinates": [[-100.8467, 41.1507], [-100.8402, 41.1497]] },
      "properties": {
        "kind": "track",
        "tracks": 2,
        "usage": "active",
        "note": "Main line, two tracks",
        "confidence": "high",
        "source": "observer",
        "observer": "Lewis",
        "date": "2026-12-29",
        "traced_on": "usgs-imagery-only"
      }
    }
  ]
}
```

| Top-level field | Required | Meaning |
| --- | --- | --- |
| `type` | yes | Always `"FeatureCollection"`. |
| `avioweave_trace` | yes | Format version, `1`. A reader refuses versions it doesn't know. |
| `name` | no | Project name in Trace. |
| `exported` | no | When the file was written (ISO 8601 date-time, UTC). |
| `features` | yes | The shapes. |

Each feature has a string `id` (a UUID, stable across edits, so two exports can be compared feature by feature), a
`Point`, `LineString` or `Polygon` geometry, and these properties:

## Properties on every feature

| Property | Required | Values |
| --- | --- | --- |
| `kind` | yes | `track`, `switch`, `bumper`, `crossing`, `bridge`, `yard`, `road`, `tunnel`, `junction`, `building`, `note` (see below for the geometry each allows). |
| `source` | yes | Always `"observer"` (a person traced it). |
| `date` | yes | The day the shape was drawn, `YYYY-MM-DD` (local date, set automatically). |
| `note` | no | Free text. |
| `confidence` | no | `low`, `medium` or `high`. |
| `observer` | no | Who traced it (free text, from "Your name for new shapes" or typed per feature). |
| `traced_on` | no | The basemap that was on screen when the shape was drawn, set automatically: `usgs-imagery-only`, `usgs-naip`, `usgs-topo`, `vgin-most-recent`, `vgin-YYYY` (a specific VGIN flight year, e.g. `vgin-2022`), `osm-standard` or `custom`. Lowercase letters, digits, `.`, `_`, `-`. |

Shapes must be traced from the page's own basemaps (USGS and state imagery). The "Google Maps" link in the status
bar opens the same spot for looking only; Google's terms don't allow copying shapes from its imagery.

## Kinds

| `kind` | Geometry | Extra properties (all optional) |
| --- | --- | --- |
| `track` | LineString | `tracks`: whole number 1-20, tracks side by side along this line. `usage`: `active`, `light`, `disused` or `unknown` (new tracks start as `unknown`). `gauge`: free-text note (standard, narrow...). |
| `switch` | Point | `hand`: `left`, `right`, `wye`, `crossover`, `unknown` (which way the diverging route goes, looking from the points). |
| `bumper` | Point | None. End of track / bumping post. |
| `road` | LineString | `road_class`: `motorway`, `primary`, `secondary`, `tertiary`, `residential`, `service`, `track`, `unknown`. `lanes`: 1-16. `oneway`: `true` when one-way in the drawing direction (omitted when not). |
| `crossing` | Point | `grade`: `level` (at grade) or `grade_separated`, or `unknown`. |
| `bridge` | LineString or Point | `carries`: `rail`, `road`, `path`, `other`. `over`: `water`, `road`, `rail`, `valley`, `other`. |
| `tunnel` | LineString or Point | `carries`: `rail`, `road`, `path`, `other`. |
| `junction` | Point | `name`: free text. |
| `yard` | Polygon | `name`: free text. `tracks`: approximate count, 1-200. |
| `building` | Polygon or Point | `use`: free text (station, engine house...). |
| `note` | Point, LineString or Polygon | None; use `note`. |

Empty values are left out of the file. Readers should ignore properties they don't know.

## Reading files from elsewhere

Trace's importer accepts this format, any plain GeoJSON `FeatureCollection`, a single `Feature`, or a list of
features. A feature without a valid `kind` for its geometry becomes `track` (lines), `yard` (areas) or `note`
(points), keeping the old kind in `note`; missing `source`/`date` are filled in; invalid optional values are dropped.
Features with broken geometry are skipped, and the page says how many.

## Checking a file

`src/schema.js` has `validateCollection(fc)` (no browser needed):

```js
import { validateCollection } from './src/schema.js';
const problems = validateCollection(JSON.parse(text)); // [] when valid
```
