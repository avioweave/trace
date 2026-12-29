// Basemaps. Only sources whose terms allow use in a free browser tool:
// see docs/BASEMAPS.md for the license basis of each.

export const BASEMAPS = [
  {
    id: 'usgs-imagery-only',
    label: 'USGS aerial (NAIP)',
    tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 16, // the cached service stops at level 16; closer views enlarge it
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a> (USDA NAIP), public domain',
    note: 'US only. Public domain (USGS / USDA NAIP).',
  },
  {
    id: 'usgs-naip',
    label: 'USGS NAIP full resolution',
    // Full-resolution NAIP (0.6 m) from the USGS image service, drawn per view. Slower; some tiles may time out.
    tiles: ['https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=512,512&format=jpg&f=image'],
    minzoom: 12,
    maxzoom: 19,
    attribution: 'Imagery: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a> (USDA NAIP), public domain',
    note: 'US only, sharper when zoomed in close, but slower. Public domain.',
  },
  {
    id: 'usgs-topo',
    label: 'USGS topo',
    tiles: ['https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 16,
    attribution: 'Map: <a href="https://www.usgs.gov/programs/national-geospatial-program/national-map" target="_blank" rel="noopener">USGS The National Map</a>, public domain',
    note: 'US only. Public domain (USGS). Roads, rail and names.',
  },
  {
    id: 'vgin-most-recent',
    label: 'Virginia aerial (VGIN)',
    tiles: ['https://vginmaps.vdem.virginia.gov/arcgis/rest/services/VBMP_Imagery/MostRecentImagery_WGS/MapServer/tile/{z}/{y}/{x}'],
    maxzoom: 19, // the cache stops at level 19 (about 0.23 m here); level 20 tiles return 404, so closer views enlarge 19
    attribution: 'Imagery: <a href="https://vgin.vdem.virginia.gov/pages/cl-vgin-data-usage" target="_blank" rel="noopener">VGIN / VBMP</a>, CC0. General information only; not for design, construction or flood plain determination.',
    note: 'Virginia only, sharper (about 1 ft). CC0 (VGIN data usage page).',
  },
  {
    id: 'osm-standard',
    label: 'OpenStreetMap',
    tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
    maxzoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
    note: 'Worldwide street map. Light use only, per the OSM tile usage policy.',
  },
  {
    id: 'custom',
    label: 'My own tiles (URL)',
    tiles: [],
    maxzoom: 22,
    attribution: '',
    note: 'An XYZ tile URL with {z}/{x}/{y} (or {y}/{x}), e.g. tiles you host yourself.',
  },
];

export const DEFAULT_BASEMAP = 'usgs-imagery-only';

export function basemapById(id) {
  return BASEMAPS.find((b) => b.id === id) || BASEMAPS[0];
}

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

// Google Maps URL (official Maps URLs API) for comparison at the view center.
export function googleMapsUrl(lat, lon, zoom) {
  const z = Math.max(1, Math.min(21, Math.round(zoom)));
  return `https://www.google.com/maps/@?api=1&map_action=map&center=${lat.toFixed(6)},${lon.toFixed(6)}&zoom=${z}&basemap=satellite`;
}
