# Trace audit — 2027-01-01

Scope: core tracing workflow (pin placement, GeoJSON export, overlay toggles,
overzoom/NAIP fallback), checked with real browser interaction against a
local server and the live site (https://avioweave.github.io/trace/), plus
the existing `live.mjs` / `npm run test:all` checks.

## Fixed: "Labels opacity" slider silently did nothing

`applyLabelOpacity()` (src/app.js) built the labels-roads/labels-bounds
raster-opacity paint value as:

```js
const expr = ['*', LABEL_OPACITY, v];   // LABEL_OPACITY = ['interpolate', ['linear'], ['zoom'], ...]
```

MapLibre's style spec only allows a `"zoom"` expression as the *direct*
input of a top-level `"step"`/`"interpolate"` expression — nesting the whole
interpolate expression inside a `'*'` multiply is invalid. MapLibre rejects
the `setPaintProperty` call for an invalid expression **without throwing**:
the layer silently keeps its old paint value, and the rejection only shows
up later as a message on the map's own `'error'` event — which this app
already surfaces to the user via the bottom status bar as
`Map: layers.labels-roads.paint.raster-opacity: "zoom" expression may only
be used as the input to a top-level "step" or "interpolate" expression.`
(visible briefly on every page load, since `applyLabelOpacity()` runs once
during init).

Net effect for Lewis: dragging "Labels opacity" in the Layers panel had *no
visible effect whatsoever* — confirmed live by reading the layer's actual
paint property before/after moving the slider (it never changed). The
Railways opacity slider was unaffected (it's a plain scalar, no zoom
expression involved).

Fix: `labelOpacityExpr(multiplier)` (src/basemaps.js) now bakes the
multiplier into the interpolate's own stop values instead of wrapping the
whole expression, so `"zoom"` stays the direct top-level input. Verified
live (local server + the fix) that the layer's `raster-opacity` now actually
changes when the slider moves, and the spurious `Map: ...` error no longer
fires on load. Added a unit test (labelOpacityExpr structure/scaling) and a
browser-test assertion (moving the slider actually changes the rendered
paint property) so this can't regress silently again.

Commit: see `src/basemaps.js` (`labelOpacityExpr`), `src/app.js`
(`applyLabelOpacity`), `test/unit/store-geo.test.js`,
`test/browser/imagery.test.js`.

## Checked and working (no changes needed)

Verified by hand in a real browser (local `npm run serve` + the live site),
not just by reading the source:

- **Pin / shape placement**: Point (P), Line (L) tools via real mouse clicks
  and keyboard shortcuts — vertices land at the clicked map coordinates,
  `Enter` finishes a line, snapping to an existing vertex works.
- **GeoJSON export**: `exportObject()` / Copy JSON produce a valid
  `FeatureCollection` with `avioweave_trace: 1`, `kind`, `source`, `date`,
  `traced_on` per feature; passes `validateCollection`.
- **Overlay toggles**: Labels and Railways are on by default (Lewis's
  standing call); toggling them in the quick bar and the Layers panel hides/
  shows the layer without dropping it; Railways opacity slider applies
  correctly.
- **Overzoom / NAIP fallback**: "Best available" picks `vgin-most-recent`
  inside Virginia at the example spot, overzooms past VGIN's native cache
  (z19) without requesting tiles above it, and falls back to full-resolution
  NAIP (`usgs-naip`) outside Virginia (Bailey Yard, NE) — matches
  `live.mjs`'s own checks, re-verified live.
- **Location parsing ("Go to")**: a full Google Maps link
  (`.../@lat,lon,3571m/...`) parses to the right center.
- No console errors or map `'error'` events during any of the above once the
  fix above is applied.

## Needs Lewis's product input (not changed)

Nothing found in this pass needs his call — the one real bug found had an
unambiguous fix (restore the slider's documented behavior). If a future
audit turns up a genuine product-judgment question (e.g. a default value,
a UX tradeoff), it belongs here rather than being silently decided.
