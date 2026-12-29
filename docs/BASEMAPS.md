# Basemaps and why each is allowed

Trace only shows imagery whose terms allow a free, public browser tool to display it and let people trace from it.
By default Trace picks **the sharpest allowed imagery for the view** ("Best available"): Virginia's VGIN inside
Virginia, full-resolution USGS NAIP elsewhere in the US once zoomed in, and the fast USGS cache when zoomed out or
outside the US-imagery area. Pick a basemap yourself and it is remembered per project.

| Id (`traced_on`) | Source | License basis |
| --- | --- | --- |
| `usgs-imagery-only` | [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) `USGSImageryOnly` tile cache (USDA NAIP orthoimagery). Cache ends at tile level 16 (map zoom 15); closer views enlarge that level. Shown when zoomed out, or outside the US NAIP/Virginia area. | US federal government work: public domain. USGS asks for credit ("USGS The National Map"), shown in the attribution. |
| `usgs-naip` | USGS `USGSNAIPImagery` image service, requested per view as 512 px images (full NAIP resolution, about 0.6 m). Native up to about zoom 17. Slower than the cache. Chosen by "Best available" once zoomed in (zoom 15+), anywhere in the US NAIP area. | Public domain (USGS / USDA NAIP). |
| `vgin-most-recent` (**"Best available" inside Virginia**) | Virginia Geographic Information Network, VBMP `MostRecentImagery_WGS` (Virginia only, about 1 ft / 30 cm). Its cache stops at tile level 19 (map zoom 18); closer views enlarge that level (up to zoom 21). Chosen automatically once a view is mostly in Virginia at zoom 9 or closer. | VGIN's [data usage page](https://vgin.vdem.virginia.gov/pages/cl-vgin-data-usage): orthoimagery REST services are CC0; credit VGIN/VBMP. Per Code of Virginia §54.1-402 C, the attribution says the depiction is for general information only and not for design, construction or flood plain determination. |
| `vgin-YYYY` | A specific VGIN spring flight year (VBMP`YYYY`_WGS; not every year exists, and each covers only part of the state — the flights rotate by region). Caches stop at tile level 18 (map zoom 17), one level short of the latest-imagery service. The "Virginia flight" picker (Layers, inside Virginia at zoom 9+) lists the years actually available at the current spot, fetched from VGIN's tile-index identify services. An older flight can show track under trees that a newer leaf-on flight hides. | Same VGIN CC0 basis as above. |
| `usgs-topo` | USGS `USGSTopo` tile cache. | Public domain (USGS). |
| `osm-standard` | OpenStreetMap standard tiles (`tile.openstreetmap.org`). | ODbL data, CC BY-SA tiles, used under the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/): attribution shown, no bulk download or prefetching, interactive light use only. Not chosen automatically. |
| `custom` | A tile URL you enter (for tiles you host or have rights to). | Your responsibility. Google tile URLs are refused. |

**No Google Maps or Google Earth imagery or tiles.** Google's terms only allow its imagery inside Google's own map
APIs and forbid tracing from it. The status bar has a **Google Maps** link and a **Copy @link** button that open or
copy the same spot as a Google-style `@lat,lon,Nm` link, for looking only; "Go to" and pasting on the map read the
same style of link (and Trace's own `#zoom/lat/lon` links, and DMS) but never fetch anything from Google — only the
numbers in the text are used.

## Overzoom and image detail

Every basemap can be enlarged past its own sharpest (native) level, up to map zoom 21, so you can zoom in further
than the imagery's real detail when that helps (the badge over the map says how much, e.g. "enlarged 2.8×"; the
**Sharpest** button jumps back to the native level). Layers → Image detail has brightness, contrast, a sharpen
filter (an unsharp mask re-encoded client-side, see `src/imagery.js`), grayscale, and "crisp pixels" (nearest-
neighbor resampling instead of smoothing when enlarged — useful for telling individual source pixels apart).
Layers → Compare swipes or fades the current basemap against a second one (any basemap, or a VGIN year) to spot
differences; swipe only shows the drawing on the near side, which is fine since it's a look-only comparison.

## Overlays

- **Place labels** (on by default, fading out at close zoom so they don't hide track): state, county and town
  outlines and names, and major roads (interstates, US and state routes) with their shields, from USGS The National
  Map's `govunits` and `transportation` dynamic map services. Public domain, same USGS credit as above.
- **Railways** (on by default, per Lewis's call): [OpenRailwayMap](https://www.openrailwaymap.org/) standard-style
  tiles, drawn over OpenStreetMap data. This is OpenStreetMap's own mapping, not the photo underneath — trace what
  the image shows, use this layer only as a cross-check. Data © OpenStreetMap contributors (ODbL), tile style
  CC BY-SA 2.0; attribution is always shown when the layer is on. Per OpenRailwayMap's usage terms this is light,
  interactive use by a public, free page: tiles load only for the current view as you pan and zoom, with no bulk
  prefetching or caching ahead of need.

Tiles are fetched straight from these public servers by your browser; Trace has no server and adds no tracking.
