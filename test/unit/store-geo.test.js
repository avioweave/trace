import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Store, uniqueName, fileNameFor } from '../../src/store.js';
import { History } from '../../src/history.js';
import { makeFeature } from '../../src/schema.js';
import {
  distance, bearing, parseLatLon, splitCoords, joinCoords, closestOnSegment, moveVertex, removeVertex, insertVertex,
} from '../../src/geo.js';
import { checkTileUrl, googleMapsUrl, BASEMAPS, DEFAULT_BASEMAP } from '../../src/basemaps.js';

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
  assert.equal(DEFAULT_BASEMAP, 'usgs-imagery-only');
  assert.equal(checkTileUrl('https://example.org/{z}/{x}/{y}.png'), '');
  assert.match(checkTileUrl('https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'), /Google/);
  assert.match(checkTileUrl('https://example.org/tiles.png'), /placeholders/);
  assert.match(checkTileUrl('ftp://x/{z}/{x}/{y}'), /https/);
  assert.equal(googleMapsUrl(38.9, -78.2, 15.6), 'https://www.google.com/maps/@?api=1&map_action=map&center=38.900000,-78.200000&zoom=16&basemap=satellite');
});
