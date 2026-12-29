// Geometry helpers (no DOM, no map): distance, bearing, line split/join,
// nearest point on a segment, lat/lon parsing.

const R = 6371008.8; // mean Earth radius, meters
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

// Great-circle distance in meters between [lon, lat] positions.
export function distance(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

// Initial true bearing from a to b, degrees 0..360.
export function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function pathLength(coords) {
  let m = 0;
  for (let i = 1; i < coords.length; i++) m += distance(coords[i - 1], coords[i]);
  return m;
}

export function formatDistance(m) {
  const ft = m * 3.28084;
  const metric = m < 1000 ? `${m.toFixed(m < 10 ? 1 : 0)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
  const imperial = ft < 5280 ? `${ft.toFixed(0)} ft` : `${(ft / 5280).toFixed(2)} mi`;
  return `${metric} (${imperial})`;
}

export function formatBearing(b) {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return `${b.toFixed(1)}° ${names[Math.round(b / 22.5) % 16]}`;
}

export function formatLatLon(lat, lon, digits = 6) {
  return `${lat.toFixed(digits)}, ${lon.toFixed(digits)}`;
}

// Parse "38.9, -78.2", "38.9 -78.2", "38.9N 78.2W", or a Google Maps URL with
// "@lat,lon". Returns {lat, lon} or null.
export function parseLatLon(text) {
  if (typeof text !== 'string') return null;
  let t = text.trim();
  const at = t.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (at) t = `${at[1]}, ${at[2]}`;
  const q = t.match(/[?&](?:q|query|center|ll)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
  if (q) t = `${q[1]}, ${q[2]}`;
  const m = t.match(/^\s*(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?\s*$/i);
  if (!m) return null;
  let lat = parseFloat(m[1]);
  let lon = parseFloat(m[3]);
  if (m[2] && m[2].toUpperCase() === 'S') lat = -Math.abs(lat);
  if (m[4] && m[4].toUpperCase() === 'W') lon = -Math.abs(lon);
  if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
  return { lat, lon };
}

// Closest point to p on segment a-b in a flat 2D space (screen pixels).
// Returns {x, y, t, d}.
export function closestOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + t * dx;
  const y = a.y + t * dy;
  return { x, y, t, d: Math.hypot(p.x - x, p.y - y) };
}

// Split a LineString's coordinates at an interior vertex index.
// Returns [first, second] coordinate arrays (the split vertex is in both) or null.
export function splitCoords(coords, index) {
  if (!Array.isArray(coords) || index <= 0 || index >= coords.length - 1) return null;
  return [coords.slice(0, index + 1), coords.slice(index)];
}

// Join two LineStrings at their closest pair of ends. If the ends coincide the
// shared vertex is kept once. Returns {coords, gap} (gap in meters).
export function joinCoords(a, b) {
  const ends = [
    { a: 'end', b: 'start', d: distance(a[a.length - 1], b[0]) },
    { a: 'end', b: 'end', d: distance(a[a.length - 1], b[b.length - 1]) },
    { a: 'start', b: 'start', d: distance(a[0], b[0]) },
    { a: 'start', b: 'end', d: distance(a[0], b[b.length - 1]) },
  ].sort((x, y) => x.d - y.d)[0];
  const A = ends.a === 'end' ? a.slice() : a.slice().reverse();
  const B = ends.b === 'start' ? b.slice() : b.slice().reverse();
  const same = A[A.length - 1][0] === B[0][0] && A[A.length - 1][1] === B[0][1];
  return { coords: same ? A.concat(B.slice(1)) : A.concat(B), gap: ends.d };
}

// Vertex list of a geometry as [{coord, path}] where path addresses it:
// Point -> [], LineString -> [i], Polygon -> [ring, i] (closing vertex omitted).
export function vertices(geom) {
  if (geom.type === 'Point') return [{ coord: geom.coordinates, path: [] }];
  if (geom.type === 'LineString') return geom.coordinates.map((c, i) => ({ coord: c, path: [i] }));
  if (geom.type === 'Polygon') {
    const out = [];
    geom.coordinates.forEach((ring, r) => ring.slice(0, -1).forEach((c, i) => out.push({ coord: c, path: [r, i] })));
    return out;
  }
  return [];
}

// Segments as [{a, b, path}] where path is the index of the segment's first vertex.
export function segments(geom) {
  const out = [];
  if (geom.type === 'LineString') {
    const c = geom.coordinates;
    for (let i = 1; i < c.length; i++) out.push({ a: c[i - 1], b: c[i], path: [i - 1] });
  } else if (geom.type === 'Polygon') {
    geom.coordinates.forEach((ring, r) => {
      for (let i = 1; i < ring.length; i++) out.push({ a: ring[i - 1], b: ring[i], path: [r, i - 1] });
    });
  }
  return out;
}

// Return a new geometry with the vertex at `path` moved to `coord`.
export function moveVertex(geom, path, coord) {
  const g = JSON.parse(JSON.stringify(geom));
  if (g.type === 'Point') g.coordinates = coord.slice();
  else if (g.type === 'LineString') g.coordinates[path[0]] = coord.slice();
  else if (g.type === 'Polygon') {
    const ring = g.coordinates[path[0]];
    ring[path[1]] = coord.slice();
    if (path[1] === 0) ring[ring.length - 1] = coord.slice();
  }
  return g;
}

// Insert a vertex after segment start index (path from segments()).
export function insertVertex(geom, segPath, coord) {
  const g = JSON.parse(JSON.stringify(geom));
  if (g.type === 'LineString') g.coordinates.splice(segPath[0] + 1, 0, coord.slice());
  else if (g.type === 'Polygon') g.coordinates[segPath[0]].splice(segPath[1] + 1, 0, coord.slice());
  return g;
}

// Remove a vertex; returns null when the geometry would become invalid.
export function removeVertex(geom, path) {
  const g = JSON.parse(JSON.stringify(geom));
  if (g.type === 'LineString') {
    if (g.coordinates.length <= 2) return null;
    g.coordinates.splice(path[0], 1);
  } else if (g.type === 'Polygon') {
    const ring = g.coordinates[path[0]];
    if (ring.length <= 4) return null;
    ring.splice(path[1], 1);
    if (path[1] === 0) ring[ring.length - 1] = ring[0].slice();
  } else return null;
  return g;
}

export function bbox(features) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const f of features) {
    for (const v of vertices(f.geometry)) {
      minX = Math.min(minX, v.coord[0]); maxX = Math.max(maxX, v.coord[0]);
      minY = Math.min(minY, v.coord[1]); maxY = Math.max(maxY, v.coord[1]);
    }
  }
  return minX === Infinity ? null : [minX, minY, maxX, maxY];
}
