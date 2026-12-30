<a href="https://avioweave.github.io/"><img src="https://avioweave.github.io/brand/avioweave-icon-rounded.svg" width="32" alt="AvioWeave"></a>

# AvioWeave Trace

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


<picture>
  <source media="(max-width: 640px)" srcset="docs/social-preview-640.jpg">
  <img src="docs/social-preview.jpg" alt="AvioWeave Trace: map roads and rails from above" width="640">
</picture>


A drawing aid for maps. Open a public-domain aerial photo, trace where tracks and roads really go, mark switches,
crossings, bridges and junctions, then copy the result as JSON and paste it into a chat or an issue for review.
Part of the AvioWeave family of browser-based flight simulator tools: these traces are how a person corrects the
rail and road layers that [AvioWeave Terrain](https://github.com/avioweave/terrain) detects from imagery.

**See the family together:** [AvioWeave Sim](https://github.com/avioweave/sim) is a browser sim where you drive and fly a real county (Warren County, Virginia). Live demo: https://avioweave.github.io/sim/ All AvioWeave libraries: https://github.com/avioweave and https://avioweave.github.io/

**Live: <https://avioweave.github.io/trace/>** (works in any current desktop browser; folder saving needs Chrome or Edge).

![Trace over Bailey Yard, North Platte, Nebraska: a main line, a service road, a yard area and a note, with the track's properties in the side panel](docs/screenshot-720.jpg)

No server, no account, no tracking. Your drawings stay in your browser until you export them.

## What it does

- **Basemaps you may trace from — automatic "Best available":** Virginia's VGIN imagery (CC0, sharpest, 1 ft)
  inside Virginia, full-resolution USGS NAIP elsewhere in the US once zoomed in, the fast USGS cache otherwise. The
  badge over the map names the source and lets you zoom to its sharpest level or overzoom past it (up to zoom 21).
  Pick a basemap yourself (USGS topo, OpenStreetMap, a VGIN flight year, or your own tile URL) and it's remembered
  per project. No Google tiles: their terms forbid it. A **Google Maps** link and **Copy @link** open or copy the
  same spot as a Google-style link for looking only; each new shape records the basemap it was traced on
  (`traced_on`). Details: [docs/BASEMAPS.md](docs/BASEMAPS.md).
- **Image detail and compare:** brightness, contrast, a sharpen filter, grayscale, crisp (nearest-neighbor) pixels
  when enlarged, and a swipe or fade compare against a second basemap or VGIN year.
- **Overlays:** place labels (states, counties, towns, major roads with shields; USGS, public domain, on by
  default, fading at close zoom) and railways ([OpenRailwayMap](https://www.openrailwaymap.org/) over OpenStreetMap
  data, on by default — a cross-check, not the photo, so trace what the image shows).
- **Draw** points (P), lines (L) and areas (A). New points snap to corners and lines of your drawing and of
  reference layers (Alt/Option places freely). Drag handles to move points, drag a middle handle to add one, Delete
  removes one. Split (S) and join (J) lines, reverse (R) a line's direction, undo/redo every step (Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z).
- **Properties per shape:** a type (track, switch/turnout, bumper, road, crossing, bridge, tunnel, junction, yard,
  building, note) with its own fields (tracks side by side, usage, gauge; road class, lanes, one-way; level or
  grade-separated crossing; what a bridge carries and crosses...), a note, confidence, observer name, and the date
  (automatic).
- **Go to a place:** type `lat, lon`, degrees/minutes/seconds, Google's `@lat,lon,3571m` / `@lat,lon,17z`, a whole
  Google Maps link, or one of Trace's own `#zoom/lat/lon` links — or paste any of those anywhere on the map
  (Ctrl/Cmd+V). Only the numbers are read; nothing is fetched from Google.
- **Measure** (M) distance and bearing; click the coordinates in the status bar to copy `lat, lon`.
- **Reference layers** (read-only): add any GeoJSON or PMTiles file or URL (for example the AvioWeave rail graph or
  map cells), toggle each, color by `kind` or one color, and trace corrections against them.
- **Projects** autosave to the browser (IndexedDB); keep as many named projects as you like.
- **Export / import:** download a `.geojson` file, copy the JSON to the clipboard, show it for manual copying, paste
  JSON, open files, or drop them on the map.
- **Collapsible panel:** hide it (\\, or the Hide button) for a full-width map; on narrow screens it starts hidden
  and floats over the map when shown.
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
npm test               # unit tests: schema, GeoJSON round trip, IndexedDB, geometry, basemaps, location parsing
npm run test:browser   # headless Chromium: draw/edit/export, imagery and overlays (needs network for tiles)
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
| `src/basemaps.js` | Basemap list, "Best available", overzoom, overlays (railways, place labels), Google-style links |
| `src/geo.js` | Distance, bearing, geometry edits, and parsing a location (lat/lon, DMS, Google/Trace links) |
| `src/virginia.js` | Virginia outline, for choosing VGIN imagery automatically |
| `src/imagery.js` | Client-side tile sharpening (unsharp mask) |
| `vendor/` | [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 5.24.2 and [PMTiles](https://github.com/protomaps/PMTiles) 4.5.0, both BSD-3-Clause (license files beside them) |

## License

MIT, see [LICENSE](LICENSE). Vendored libraries keep their own BSD-3-Clause licenses (`vendor/*/LICENSE*`).
Imagery belongs to its providers; see [docs/BASEMAPS.md](docs/BASEMAPS.md).
