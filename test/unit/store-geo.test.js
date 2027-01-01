import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Store, uniqueName, fileNameFor } from '../../src/store.js';
import { History } from '../../src/history.js';
import { makeFeature } from '../../src/schema.js';
import {
  distance, bearing, parseLatLon, parseLocation, splitCoords, joinCoords, closestOnSegment, moveVertex, removeVertex, insertVertex,
} from '../../src/geo.js';
import {
  checkTileUrl, googleMapsUrl, googleStyle, BASEMAPS, DEFAULT_BASEMAP, AUTO, chooseAuto, zoomLimit, enlargement,
  LABEL_OPACITY, labelOpacityExpr,
} from '../../src/basemaps.js';
import { inVirginia } from '../../src/virginia.js';
import { unsharp } from '../../src/imagery.js';

test('IndexedDB: save, list, load and delete projects and refs', async () => {
  const store = new Store(new IDBFactory());
  const features = [makeFeature({ type: 'Point', coordinates: [-78, 39] }, 'note', { note: 'hello' })];
  const a = await store.saveProject({ id: 'a', name: 'Bravo', features });
  await store.saveProject({ id: 'b', name: 'alpha', features: [] });
  assert.ok(a.created && a.updated);
  const list = await store.listProjects();
  assert.deepEqual(list.map((p) => p.name), ['alpha', 'Bravo']);
  assert.equal(list[1].count, 1);
  const back = await store.getProject('a');
  assert.deepEqual(back.features, features);
  await store.saveRef({ id: 'r1', projectId: 'a', name: 'rail', type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  await store.saveRef({ id: 'r2', projectId: 'b', name: 'other', type: 'geojson' });
  assert.equal((await store.listRefs('a')).length, 1);
  await store.setKV('k', { x: 1 });
  assert.deepEqual(await store.getKV('k'), { x: 1 });
  await store.deleteProject('a');
  assert.equal(await store.getProject('a'), undefined);
  assert.equal((await store.listRefs('a')).length, 0);
  assert.equal((await store.listRefs('b')).length, 1);
  store.close();
  // Reopen: data persists.
  const again = new Store(store.idb);
  assert.deepEqual((await again.listProjects()).map((p) => p.id), ['b']);
});

test('project names and file names', () => {
  assert.equal(uniqueName('Untitled', ['untitled', 'Untitled 2']), 'Untitled 3');
  assert.equal(uniqueName('Yard', []), 'Yard');
  assert.equal(fileNameFor('a/b:c'), 'a-b-c.geojson');
  assert.equal(fileNameFor(''), 'trace.geojson');
});

test('history undo/redo', () => {
  const h = new History();
  let s = [1];
  h.push(s, 'add 2'); s = [1, 2];
  h.push(s, 'add 3'); s = [1, 2, 3];
  let r = h.undo(s); s = r.state;
  assert.deepEqual(s, [1, 2]);
  assert.equal(r.label, 'add 3');
  r = h.redo(s); s = r.state;
  assert.deepEqual(s, [1, 2, 3]);
  h.undo(s);
  h.push([9], 'new');
  assert.equal(h.canRedo(), false);
});

test('distance and bearing', () => {
  const d = distance([0, 0], [0, 1]);
  assert.ok(Math.abs(d - 111195) < 50, String(d));
  assert.ok(Math.abs(bearing([0, 0], [1, 0]) - 90) < 1e-6);
  assert.ok(Math.abs(bearing([0, 0], [0, -1]) - 180) < 1e-6);
});

test('parse lat, lon', () => {
  assert.deepEqual(parseLatLon('38.9, -78.2'), { lat: 38.9, lon: -78.2 });
  assert.deepEqual(parseLatLon('38.9 -78.2'), { lat: 38.9, lon: -78.2 });
  assert.deepEqual(parseLatLon('38.9N 78.2W'), { lat: 38.9, lon: -78.2 });
  assert.deepEqual(parseLatLon('https://www.google.com/maps/@38.91,-78.19,15z'), { lat: 38.91, lon: -78.19 });
  assert.equal(parseLatLon('91, 0'), null);
  assert.equal(parseLatLon('hello'), null);
});

test('split, join, vertex edits', () => {
  const c = [[0, 0], [1, 0], [2, 0], [3, 0]];
  const [a, b] = splitCoords(c, 2);
  assert.deepEqual(a, [[0, 0], [1, 0], [2, 0]]);
  assert.deepEqual(b, [[2, 0], [3, 0]]);
  assert.equal(splitCoords(c, 0), null);
  assert.equal(splitCoords(c, 3), null);
  assert.deepEqual(joinCoords(a, b).coords, c);
  assert.deepEqual(joinCoords(b, a).coords, [[3, 0], [2, 0], [1, 0], [0, 0]]);
  const j = joinCoords([[0, 0], [1, 0]], [[0, 1], [0, 0.0001]]);
  assert.deepEqual(j.coords[0], [1, 0]);
  const poly = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] };
  const moved = moveVertex(poly, [0, 0], [-1, -1]);
  assert.deepEqual(moved.coordinates[0][0], [-1, -1]);
  assert.deepEqual(moved.coordinates[0][4], [-1, -1]);
  const less = removeVertex(poly, [0, 0]);
  assert.deepEqual(less.coordinates[0], [[1, 0], [1, 1], [0, 1], [1, 0]]);
  assert.equal(removeVertex(less, [0, 0]), null);
  const more = insertVertex({ type: 'LineString', coordinates: [[0, 0], [2, 0]] }, [0], [1, 0]);
  assert.deepEqual(more.coordinates, [[0, 0], [1, 0], [2, 0]]);
  const s = closestOnSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.deepEqual([s.x, s.y, s.d], [5, 0, 5]);
});

test('basemaps: no Google, custom URL checks, Google Maps link', () => {
  for (const b of BASEMAPS) for (const t of b.tiles) assert.doesNotMatch(t, /google/i);
  assert.equal(DEFAULT_BASEMAP, AUTO);
  assert.equal(checkTileUrl('https://example.org/{z}/{x}/{y}.png'), '');
  assert.match(checkTileUrl('https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'), /Google/);
  assert.match(checkTileUrl('https://example.org/tiles.png'), /placeholders/);
  assert.match(checkTileUrl('ftp://x/{z}/{x}/{y}'), /https/);
  assert.equal(googleStyle(38.9399904, -78.2134339, 3571), '@38.9399904,-78.2134339,3571m');
  assert.equal(googleMapsUrl(38.9, -78.2, 3571), 'https://www.google.com/maps/@38.9000000,-78.2000000,3571m/data=!3m1!1e3');
});

test('parseLocation: Google-style, Trace, DMS, full URLs', () => {
  assert.deepEqual(parseLocation('@38.9399904,-78.2134339,3571m'), { lat: 38.9399904, lon: -78.2134339, meters: 3571 });
  assert.deepEqual(parseLocation('@38.9,-78.2,17z'), { lat: 38.9, lon: -78.2, zoom: 16 });
  const full = parseLocation('https://www.google.com/maps/@38.9399904,-78.2134339,3571m/data=!3m1!1e3?entry=ttu');
  assert.equal(full.lat, 38.9399904);
  assert.equal(full.lon, -78.2134339);
  assert.equal(full.meters, 3571);
  assert.deepEqual(parseLocation('#16.06/38.943345/-78.188974'), { lat: 38.943345, lon: -78.188974, zoom: 16.06 });
  assert.deepEqual(parseLocation('https://avioweave.github.io/trace/#16.06/38.943345/-78.188974'), { lat: 38.943345, lon: -78.188974, zoom: 16.06 });
  const dms = parseLocation(`38\u00b056'23.9"N, 78\u00b012'48"W`);
  assert.ok(Math.abs(dms.lat - 38.93997) < 1e-3);
  assert.ok(Math.abs(dms.lon - (-78.21333)) < 1e-3);
  assert.deepEqual(parseLocation('38.9, -78.2'), { lat: 38.9, lon: -78.2 });
  assert.equal(parseLocation('not a place'), null);
});

test('chooseAuto and inVirginia', () => {
  // Front Royal, VA: VGIN at zoom 9+, else USGS.
  assert.equal(chooseAuto(-78.19, 38.94, 16), 'vgin-most-recent');
  assert.equal(chooseAuto(-78.19, 38.94, 16, '2022'), 'vgin-2022');
  assert.equal(chooseAuto(-78.19, 38.94, 5), 'usgs-imagery-only');
  // Bailey Yard, NE: outside Virginia, NAIP once zoomed in.
  assert.equal(chooseAuto(-100.84, 41.15, 16), 'usgs-naip');
  assert.equal(chooseAuto(-100.84, 41.15, 10), 'usgs-imagery-only');
  assert.ok(inVirginia(-78.19, 38.94));
  assert.ok(!inVirginia(-100.84, 41.15));
  assert.ok(!inVirginia(-77.0, 40.5)); // Pennsylvania, just over the line
});

test('zoomLimit and enlargement', () => {
  const b = BASEMAPS.find((x) => x.id === 'vgin-most-recent');
  assert.equal(zoomLimit(b, false), b.native + 3);
  assert.equal(enlargement(b, b.native), 1);
  assert.equal(enlargement(b, b.native + 1.5), 2 ** 1.5);
  const cached = BASEMAPS.find((x) => x.id === 'usgs-imagery-only'); // native zoom far below MAX_ZOOM
  assert.ok(zoomLimit(cached, true) > zoomLimit(cached, false));
});

test('unsharp mask sharpens edges without changing a flat field', () => {
  const flat = new Uint8ClampedArray(4 * 4 * 4).fill(128);
  for (let i = 3; i < flat.length; i += 4) flat[i] = 255;
  const before = flat.slice();
  unsharp(flat, 4, 4, 1.2);
  assert.deepEqual(flat, before, 'a flat field is unchanged by the unsharp mask');
  const edge = new Uint8ClampedArray(4 * 4 * 4).fill(0);
  for (let y = 0; y < 4; y++) for (let x = 2; x < 4; x++) { const i = (y * 4 + x) * 4; edge[i] = edge[i + 1] = edge[i + 2] = 255; edge[i + 3] = 255; }
  unsharp(edge, 4, 4, 1.2);
  const mid = (1 * 4 + 2) * 4; // left edge of the bright column, after sharpening
  assert.ok(edge[mid] > 255 - 1 || edge[mid] === 255, 'sharpened edge pixel stays clamped at the bright side');
});

test('labelOpacityExpr keeps "zoom" as a top-level interpolate input (style spec)', () => {
  // Regression: an earlier version applied the labels-opacity slider as
  // ['*', LABEL_OPACITY, v], nesting the zoom-interpolated LABEL_OPACITY
  // expression inside a '*' operator. MapLibre's style spec requires a
  // "zoom" expression to be the direct input of a top-level "step" or
  // "interpolate" expression; nesting it like that is invalid and MapLibre
  // rejects the setPaintProperty call silently (the old value is kept, and
  // the rejection only surfaces later via the map's own 'error' event) -- so
  // the labels-opacity slider had no visible effect at all.
  const full = labelOpacityExpr(1);
  assert.deepEqual(full, LABEL_OPACITY, 'multiplier of 1 matches the unscaled default');
  assert.equal(full[0], 'interpolate', '"zoom" stays the direct input of a top-level interpolate');
  assert.deepEqual(full[2], ['zoom']);

  const half = labelOpacityExpr(0.5);
  assert.equal(half[0], 'interpolate');
  assert.deepEqual(half[2], ['zoom']);
  // Stop values (every other entry after the zoom input) are scaled, not the
  // structure wrapped in another operator.
  const fullValues = full.slice(3).filter((_, i) => i % 2 === 1);
  const halfValues = half.slice(3).filter((_, i) => i % 2 === 1);
  assert.deepEqual(halfValues, fullValues.map((v) => v * 0.5));
});
