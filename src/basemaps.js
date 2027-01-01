// Basemaps and overlays. Only sources whose terms allow use in a free browser
// tool: see docs/BASEMAPS.md for the license basis of each.
//
// Zoom numbers here are MAP zooms (the number in the address bar and the
// status bar). `native` is the closest map zoom where one image pixel is about
// one screen pixel; closer views enlarge (overzoom) the tiles of the last
// level the server has. `maxzoom` is the source's last TILE level, which for
// 256 px tiles is one more than the map zoom it serves.

import { inVirginia } from './virginia.js';

export const MAX_ZOOM = 21; // overzoom limit for the map
export const OVERZOOM = 3; // levels allowed past a source's native zoom (manual choice)

const USGS_ATTR = 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a> (USDA NAIP), public domain';
const VGIN_ATTR = 'Imagery: <a href="https://vgin.vdem.virginia.gov/pages/cl-vgin-data-usage" target="_blank" rel="noopener">VGIN / VBMP</a>, CC0. General information only; not for design, construction or flood plain determination.';
const VGIN_BASE = 'https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VBMP_Imagery';

export const BASEMAPS = [
  {
    id: 'usgs-imagery-only',
    label: 'USGS aerial (NAIP), fast',
    short: 'USGS NAIP (cached)',
    tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 16, // the cached service stops at level 16 (map zoom 15)
    native: 15,
    res: 'about 2 m',
    attribution: USGS_ATTR,
    note: 'US. Quick cached copy of NAIP, sharp to about zoom 15. Public domain.',
    imagery: true,
  },
  {
    id: 'usgs-naip',
    label: 'USGS NAIP full resolution',
    short: 'USGS NAIP',
    // Full-resolution NAIP (0.6 m in most states) from the USGS image service, drawn per 512 px tile.
    tiles: ['https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpg&f=image'],
    tileSize: 512,
    minzoom: 11,
    maxzoom: 17, // 512 px tiles: tile level = map zoom; 0.6 m is about map zoom 17
    native: 17,
    res: '0.6 m',
    attribution: USGS_ATTR,
    note: 'US. Sharpest US-wide imagery (0.6 m), sharp to about zoom 17. Slower. Public domain.',
    imagery: true,
  },
  {
    id: 'vgin-most-recent',
    label: 'Virginia aerial (VGIN), latest',
    short: 'VGIN latest',
    tiles: [`${VGIN_BASE}/MostRecentImagery_WGS/MapServer/tile/{z}/{y}/{x}`],
    maxzoom: 19, // the cache stops at level 19 (map zoom 18); level 20 tiles return 404
    native: 18,
    res: '30 cm (1 ft)',
    attribution: VGIN_ATTR,
    note: 'Virginia only. Sharpest here: 1 ft, spring flights, sharp to zoom 18. CC0.',
    imagery: true,
    virginia: true,
  },
  {
    id: 'usgs-topo',
    label: 'USGS topo',
    short: 'USGS topo',
    tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 16,
    native: 15,
    res: 'map',
    attribution: 'Map: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>, public domain',
    note: 'US only. Public domain (USGS). Roads, rail and names.',
  },
  {
    id: 'osm-standard',
    label: 'OpenStreetMap',
    short: 'OpenStreetMap',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    maxzoom: 19,
    native: 18,
    res: 'map',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    note: 'Worldwide street map. Light use only, per the OSM tile usage policy.',
  },
  {
    id: 'custom',
    label: 'My own tiles (URL)',
    short: 'My tiles',
    tiles: [],
    maxzoom: 22,
    native: 21,
    res: '',
    attribution: '',
    note: 'An XYZ tile URL with {z}/{x}/{y} (or {y}/{x}), e.g. tiles you host yourself.',
  },
];

// "Best available": picks the sharpest permitted source for the view.
export const AUTO = 'auto';
export const DEFAULT_BASEMAP = AUTO;

// VGIN's per-year flights (VBMP<year>_WGS). Their caches stop at tile level 18
// (map zoom 17), one level short of the latest-imagery cache. Each year covers
// only part of the state (the flights rotate by region).
export function vginYear(year) {
  const y = String(year);
  return {
    id: `vgin-${y}`,
    label: `Virginia aerial (VGIN), ${y}`,
    short: `VGIN ${y}`,
    tiles: [`${VGIN_BASE}/VBMP${y}_WGS/MapServer/tile/{z}/{y}/{x}`],
    maxzoom: 18,
    native: 17,
    res: '30 cm (1 ft)',
    attribution: VGIN_ATTR,
    note: `Virginia, the ${y} spring flight (only part of the state each year). CC0.`,
    imagery: true,
    virginia: true,
    year: y,
  };
}

export function basemapById(id) {
  const m = /^vgin-(\d{4})$/.exec(id || '');
  if (m) return vginYear(m[1]);
  return BASEMAPS.find((b) => b.id === id) || BASEMAPS[0];
}

// Rough outlines of where USDA NAIP is flown: the contiguous US and Hawaii.
export function inNaipArea(lon, lat) {
  if (lon >= -125 && lon <= -66.5 && lat >= 24.3 && lat <= 49.5) return true;
  if (lon >= -160.5 && lon <= -154.5 && lat >= 18.8 && lat <= 22.4) return true;
  return false;
}

// Zoom at which "best available" moves from the fast cached USGS copy to
// full-resolution NAIP (the cached copy is as sharp up to its native zoom 15).
export const NAIP_FROM_ZOOM = 15;
// VGIN only at zooms where the view is mostly Virginia.
export const VGIN_FROM_ZOOM = 9;

// Pick the sharpest permitted basemap id for a view center and zoom.
// year: '' or 'latest' for VGIN's latest imagery, or a 4-digit year.
export function chooseAuto(lon, lat, zoom, year = '') {
  if (zoom >= VGIN_FROM_ZOOM && inVirginia(lon, lat)) {
    return /^\d{4}$/.test(year) ? `vgin-${year}` : 'vgin-most-recent';
  }
  if (zoom >= NAIP_FROM_ZOOM && inNaipArea(lon, lat)) return 'usgs-naip';
  return 'usgs-imagery-only';
}

// Highest map zoom to allow for a basemap: a few levels of enlargement past its native zoom.
export function zoomLimit(b, auto = false) {
  if (auto) return MAX_ZOOM;
  return Math.min(MAX_ZOOM, b.native + OVERZOOM);
}

// How much the view enlarges the source's last level (1 = native or sharper).
export function enlargement(b, zoom) {
  return zoom > b.native ? 2 ** (zoom - b.native) : 1;
}

// VGIN year availability at a point: tile-index layers of both index services.
export function vginYearsUrls(lon, lat) {
  const q = `geometry=${lon.toFixed(5)},${lat.toFixed(5)}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=0`
    + `&mapExtent=${(lon - 0.01).toFixed(5)},${(lat - 0.01).toFixed(5)},${(lon + 0.01).toFixed(5)},${(lat + 0.01).toFixed(5)}`
    + '&imageDisplay=100,100,96&returnGeometry=false&f=json';
  return [
    `${VGIN_BASE}/VBMP_WGS_Tile_Index_All_Years/MapServer/identify?${q}`,
    `${VGIN_BASE}/MostRecentImagery_WGS_Tile_Index/MapServer/identify?${q}`,
  ];
}

// Years from identify responses that have a tile service (VBMP<year>_WGS).
export const VGIN_YEARS = ['2002', '2006', '2007', '2009', '2011', '2012', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2021', '2022', '2023', '2024', '2025', '2026'];
export function yearsFromIdentify(responses) {
  const set = new Set();
  for (const r of responses) {
    for (const hit of (r && r.results) || []) {
      const y = String((hit.attributes && (hit.attributes.Year || hit.attributes.YEAR)) || (/(\d{4})/.exec(hit.layerName || '') || [])[1] || '');
      if (VGIN_YEARS.includes(y)) set.add(y);
    }
  }
  return [...set].sort().reverse();
}

// ---------------- overlays ----------------

// OpenRailwayMap raster tiles (OSM data, ODbL; tiles CC BY-SA 2.0). Light interactive use
// by a public, free page is allowed by its terms; the browser sends the page as referer.
export const RAIL_OVERLAY = {
  id: 'rail',
  tiles: ['https://tiles.openrailwaymap.org/standard/{z}/{x}/{y}.png'],
  tileSize: 256, // the server sends 512 px "retina" images for 256 px tiles
  maxzoom: 19,
  attribution: 'Railways: data <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a>, style <a href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noopener">CC-BY-SA 2.0</a> <a href="https://www.openrailwaymap.org/" target="_blank" rel="noopener">OpenRailwayMap</a>',
};

// USGS The National Map overlays (public domain), drawn per 512 px tile by the
// dynamic map services as transparent PNGs.
const TNM = 'https://carto.nationalmap.gov/arcgis/rest/services';
const TNM_ATTR = 'Labels: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a> (Census TIGER boundaries, roads), public domain';

const outline = (color, width, style = 'esriSLSSolid') => ({ type: 'simple', symbol: { type: 'esriSFS', style: 'esriSFSNull', outline: { type: 'esriSLS', style, color, width } } });
const label = (field, color, size, maxScale = 0, minScale = 0, suffix = '') => ({
  labelExpressionInfo: { expression: `$feature.${field}${suffix ? ` + "${suffix}"` : ''}` },
  labelPlacement: 'esriServerPolygonPlacementAlwaysHorizontal',
  useCodedValues: false,
  minScale,
  maxScale,
  symbol: {
    type: 'esriTS', color, haloColor: [0, 9, 34, 235], haloSize: 2, verticalAlignment: 'middle', horizontalAlignment: 'center',
    font: { family: 'Arial', size, weight: 'bold' },
  },
});
// Map scale of a 512 px tile level z at 96 dpi.
const scaleAt = (z) => Math.round(295828763.8 / 2 ** z);

export const BOUNDARY_LAYERS = [
  { id: 101, source: { type: 'mapLayer', mapLayerId: 21 }, maxScale: 1000000, drawingInfo: { renderer: outline([252, 251, 251, 255], 2.2) } },
  { id: 102, source: { type: 'mapLayer', mapLayerId: 22 }, minScale: 1000000, drawingInfo: { showLabels: true, renderer: outline([252, 251, 251, 255], 2.2), labelingInfo: [label('STATE_NAME', [252, 251, 251, 255], 13, scaleAt(11))] } },
  { id: 103, source: { type: 'mapLayer', mapLayerId: 23 }, minScale: 4700000, drawingInfo: { showLabels: true, renderer: outline([255, 214, 102, 255], 1.6, 'esriSLSDash'), labelingInfo: [label('COUNTY_NAME', [255, 214, 102, 255], 11, scaleAt(15), 0, ' County')] } },
  { id: 104, source: { type: 'mapLayer', mapLayerId: 24 }, minScale: scaleAt(9), drawingInfo: { showLabels: true, renderer: outline([0, 247, 253, 255], 1.2), labelingInfo: [label('PLACE_NAME', [0, 247, 253, 255], 11, scaleAt(16), scaleAt(9))] } },
];

export const LABEL_OVERLAYS = [
  {
    id: 'bounds',
    tiles: [`${TNM}/govunits/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&dpi=96&dynamicLayers=${encodeURIComponent(JSON.stringify(BOUNDARY_LAYERS))}&f=image`],
    tileSize: 512,
    minzoom: 3,
    maxzoom: 17,
    attribution: TNM_ATTR,
  },
  {
    id: 'roads',
    // Interstates, US and state routes (TIGER-based TNM roads) with their shields; no local roads.
    tiles: [`${TNM}/transportation/MapServer/export?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=png32&transparent=true&dpi=96&layers=show:2,3,8,9,16,17,18,29,30,33&f=image`],
    tileSize: 512,
    minzoom: 5,
    maxzoom: 17,
    attribution: TNM_ATTR,
  },
];

// Labels fade at close zoom so they don't hide track. The zoom-interpolated
// stops and the 0-1 user opacity multiplier have to be baked into one
// expression: a style "zoom" expression may only appear as the direct input
// to a top-level "step"/"interpolate" expression, so wrapping this in
// `['*', LABEL_OPACITY, v]` is rejected by MapLibre at paint-property time
// (silently: the property keeps its old value and `map.on('error')` reports
// it). labelOpacityExpr(v) folds v into the stop values instead.
const LABEL_OPACITY_STOPS = [[14, 0.95], [16, 0.75], [18, 0.45], [20, 0.3]];
export const LABEL_OPACITY = ['interpolate', ['linear'], ['zoom'], ...LABEL_OPACITY_STOPS.flat()];
export function labelOpacityExpr(multiplier = 1) {
  return ['interpolate', ['linear'], ['zoom'], ...LABEL_OPACITY_STOPS.flatMap(([z, v]) => [z, v * multiplier])];
}

// ---------------- custom URLs, Google links ----------------

// Validate a user custom tile URL template. Returns an error string or ''.
export function checkTileUrl(url) {
  if (!url) return 'Enter a tile URL.';
  let u;
  try {
    u = new URL(url.replace(/\{[a-z]\}/gi, '0'));
  } catch {
    return 'That is not a valid URL.';
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'The URL must start with https:// or http://.';
  if (!/\{z\}/.test(url) || !/\{x\}/.test(url) || !/\{y\}/.test(url)) return 'The URL needs {z}, {x} and {y} placeholders.';
  if (/google\.|googleapis\.|gstatic\./i.test(u.hostname)) {
    return "Google's tiles may only be used inside Google's own map APIs, so this page can't show them. Use the Google Maps link instead.";
  }
  return '';
}

// Google-style "@lat,lon,Nm" (N = height of the view in meters).
export function googleStyle(lat, lon, meters) {
  return `@${lat.toFixed(7)},${lon.toFixed(7)},${Math.max(1, Math.round(meters))}m`;
}

// Google Maps link (satellite) at the view, in the same "@lat,lon,Nm" form.
export function googleMapsUrl(lat, lon, meters) {
  return `https://www.google.com/maps/${googleStyle(lat, lon, meters)}/data=!3m1!1e3`;
}
