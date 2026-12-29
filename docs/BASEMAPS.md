# Basemaps and why each is allowed

Trace only shows imagery whose terms allow a free, public browser tool to display it and let people trace from it.

| Id (`traced_on`) | Source | License basis |
| --- | --- | --- |
| `usgs-imagery-only` (default) | [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) `USGSImageryOnly` tile cache (USDA NAIP orthoimagery), cached to level 16; closer views enlarge level 16. | US federal government work: public domain. USGS asks for credit ("USGS The National Map"), shown in the attribution. |
| `usgs-naip` | USGS `USGSNAIPImagery` image service, requested per view as 512 px images (full NAIP resolution, about 0.6 m). Slower. | Public domain (USGS / USDA NAIP). |
| `usgs-topo` | USGS `USGSTopo` tile cache. | Public domain (USGS). |
| `vgin-most-recent` | Virginia Geographic Information Network, VBMP `MostRecentImagery_WGS` (Virginia only, about 1 ft / 30 cm, leaf-off; Warren County is the spring 2026 flight). Tiles stop at zoom 19. Older 3 in town flights (Front Royal 2022) are only in VGIN's downloadable tiles, not in this service. | VGIN's [data usage page](https://vgin.vdem.virginia.gov/pages/cl-vgin-data-usage): orthoimagery REST services are CC0; credit VGIN/VBMP. Per Code of Virginia §54.1-402 C, the attribution says the depiction is for general information only and not for design, construction or flood plain determination. |
| `osm-standard` | OpenStreetMap standard tiles (`tile.openstreetmap.org`). | ODbL data, CC BY-SA tiles, used under the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/): attribution shown, no bulk download or prefetching, interactive light use only. Not the default. |
| `custom` | A tile URL you enter (for tiles you host or have rights to). | Your responsibility. Google tile URLs are refused. |

**No Google Maps or Google Earth imagery.** Google's terms only allow its imagery inside Google's own map APIs and
forbid tracing from it. The status bar has a "Google Maps" link that opens the same spot in Google Maps (official
Maps URLs) for looking only, with a note to trace from the page's own basemaps.

Tiles are fetched straight from these public servers by your browser; Trace has no server and adds no tracking.
