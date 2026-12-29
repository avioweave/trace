<a href="https://avioweave.github.io/"><img src="https://avioweave.github.io/brand/avioweave-icon-rounded.svg" width="32" alt="AvioWeave"></a>

# AvioWeave Trace

A drawing aid for maps. Open a public-domain aerial photo, trace where tracks and roads really go, mark switches,
crossings, bridges and junctions, then copy the result as JSON and paste it into a chat or an issue for review.
Part of the AvioWeave family of browser-based flight simulator tools: these traces are how a person corrects the
rail and road layers that [AvioWeave Terrain](https://github.com/avioweave/terrain) detects from imagery.

**See the family together:** [AvioWeave Sim](https://github.com/avioweave/sim) is a browser sim where you drive and fly a real county (Warren County, Virginia). Live demo: https://avioweave.github.io/sim/ All AvioWeave libraries: https://github.com/avioweave and https://avioweave.github.io/

**Live: <https://avioweave.github.io/trace/>** (works in any current desktop browser; folder saving needs Chrome or Edge).

![Trace over Bailey Yard, North Platte, Nebraska: a main line, a service road, a yard area and a note, with the track's properties in the side panel](docs/screenshot-720.jpg)

No server, no account, no tracking. Your drawings stay in your browser until you export them.

## What it does

- **Basemaps you may trace from:** USGS aerial imagery (NAIP, public domain) by default, full-resolution USGS NAIP,
  USGS topo, Virginia's VGIN imagery (CC0, sharper, Virginia only), OpenStreetMap (light use), or your own tile URL.
  No Google tiles: their terms forbid it. A **Google Maps** link opens the same spot for looking only, and each new
  shape records the basemap it was traced on (`traced_on`). Details: [docs/BASEMAPS.md](docs/BASEMAPS.md).
- **Draw** points (P), lines (L) and areas (A). New points snap to corners and lines of your drawing and of
  reference layers (Alt/Option places freely). Drag handles to move points, drag a middle handle to add one, Delete
  removes one. Split (S) and join (J) lines, reverse (R) a line's direction, undo/redo every step (Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z).
- **Properties per shape:** a type (track, switch/turnout, bumper, road, crossing, bridge, tunnel, junction, yard,
  building, note) with its own fields (tracks side by side, usage, gauge; road class, lanes, one-way; level or
  grade-separated crossing; what a bridge carries and crosses...), a note, confidence, observer name, and the date
  (automatic).
- **Measure** (M) distance and bearing; click the coordinates in the status bar to copy `lat, lon`; type a position
  (or paste a Google Maps link) in **Go to**. The address bar keeps the view (`#zoom/lat/lon`), so a link shows
  someone the same spot.
- **Reference layers** (read-only): add any GeoJSON or PMTiles file or URL (for example the AvioWeave rail graph or
  map cells), toggle each, color by `kind` or one color, and trace corrections against them.
- **Projects** autosave to the browser (IndexedDB); keep as many named projects as you like.
- **Export / import:** download a `.geojson` file, copy the JSON to the clipboard, show it for manual copying, paste
  JSON, open files, or drop them on the map.
- **Folder (USB drive):** in Chrome and Edge, Files → Folder → Choose folder… lets you save projects to a folder
  (such as a shared USB drive) and open them from it on another computer. Safari and Firefox can't open folders, so
  there you download the file and use Open file… instead.

Dark and light themes; works with a trackpad or a mouse. Press **?** in the page for all shortcuts.

## Format

Exports are GeoJSON `FeatureCollection`s with `"avioweave_trace": 1` at the top and per-feature properties `kind`,
`source: "observer"`, `date`, and optional `note`, `confidence`, `observer`, `traced_on`, plus fields per kind (for
tracks, `tracks` and `usage`: active, light, disused or unknown). See [docs/FORMAT.md](docs/FORMAT.md). It is the
observer input for the rail manual corrections in avioweave/terrain's
[docs/FORMAT-rail.md](https://github.com/avioweave/terrain/blob/main/docs/FORMAT-rail.md).

## Privacy

- The page has no default home location: it opens on a view of the whole US (or your last view, kept in your
  browser), and the demo and this repository contain no one's data.
- No analytics, no cookies, nothing uploaded. Map tiles come straight from the public servers listed above.
- Projects live in this browser's IndexedDB; clearing site data deletes them, so export anything you want to keep.

## Developing

Plain JavaScript modules, no build step. Serve the folder and open it:

```sh
npm install            # test tools only (fake-indexeddb, playwright)
npm run serve          # http://127.0.0.1:6180/
npm test               # unit tests: schema, GeoJSON round trip, IndexedDB, geometry
npm run test:browser   # headless Chromium: draw, edit, export, re-import, reload (needs network for tiles)
```

`node test/browser/screenshot.mjs` remakes the README screenshot; `test/browser/dogfood.mjs` walks through the
editing gestures and saves screenshots in `test-output/`.

| Path | What |
| --- | --- |
| `index.html`, `app.css` | The page |
| `src/app.js` | Panels, storage, import/export, keyboard |
| `src/editor.js` | Drawing modes, snapping, vertex editing, undo |
| `src/schema.js` | Kinds, fields, validation, export/import |
| `src/store.js` | IndexedDB projects and reference layers |
| `src/refs.js` | GeoJSON / PMTiles reference layers |
| `src/folder.js` | Folder access (File System Access API) and downloads |
| `src/basemaps.js` | Basemap list and the Google Maps link |
| `vendor/` | [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.24.2 and [PMTiles](https://github.com/protomaps/PMTiles) 4.5.0, both BSD-3-Clause (license files beside them) |

## License

MIT, see [LICENSE](LICENSE). Vendored libraries keep their own BSD-3-Clause licenses (`vendor/*/LICENSE*`).
Imagery belongs to its providers; see [docs/BASEMAPS.md](docs/BASEMAPS.md).
