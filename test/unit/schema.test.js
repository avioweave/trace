import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KINDS, KIND_NAMES, FORMAT_VERSION, makeFeature, validateFeature, validateCollection,
  buildExport, parseImport, kindsForGeometry,
} from '../../src/schema.js';

const line = { type: 'LineString', coordinates: [[-78.1, 38.9], [-78.09, 38.91], [-78.08, 38.915]] };
const point = { type: 'Point', coordinates: [-78.1, 38.9] };
const poly = { type: 'Polygon', coordinates: [[[-78.1, 38.9], [-78.09, 38.9], [-78.09, 38.91], [-78.1, 38.9]]] };

test('kinds match the rail manual-corrections list', () => {
  assert.deepEqual(KIND_NAMES.slice().sort(), ['bridge', 'building', 'bumper', 'crossing', 'junction', 'note', 'road', 'switch', 'track', 'tunnel', 'yard']);
  assert.ok(kindsForGeometry('LineString').includes('track'));
  assert.ok(!kindsForGeometry('Point').includes('track'));
  assert.deepEqual(KINDS.track.fields.find((f) => f.key === 'usage').options.slice().sort(), ['active', 'disused', 'light', 'unknown']);
});

test('a fresh feature is valid', () => {
  const f = makeFeature(line, 'track', { tracks: 2, usage: 'active', traced_on: 'usgs-imagery-only' });
  assert.deepEqual(validateFeature(f), []);
  assert.equal(f.properties.source, 'observer');
  assert.match(f.properties.date, /^\d{4}-\d{2}-\d{2}$/);
});

test('validation catches bad values', () => {
  const bad = makeFeature(point, 'track');
  assert.ok(validateFeature(bad).some((e) => e.includes("can't be a Point")));
  const f = makeFeature(line, 'track', { tracks: 0, usage: 'busy', confidence: 'sure', traced_on: 'Google Earth' });
  const errs = validateFeature(f).join('\n');
  assert.match(errs, /tracks/);
  assert.match(errs, /usage/);
  assert.match(errs, /confidence/);
  assert.match(errs, /traced_on/);
  const open = makeFeature({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] }, 'yard');
  assert.ok(validateFeature(open).some((e) => e.includes('not closed')));
  const nosrc = makeFeature(point, 'note');
  nosrc.properties.source = 'osm';
  assert.ok(validateFeature(nosrc).some((e) => e.includes('source')));
});

test('export -> import round trip is identical', () => {
  const features = [
    makeFeature(line, 'track', { tracks: 2, usage: 'light', gauge: 'standard', note: 'two main tracks', confidence: 'high', observer: 'Tester', traced_on: 'usgs-imagery-only' }),
    makeFeature(point, 'crossing', { grade: 'level', confidence: 'medium' }),
    makeFeature(point, 'switch', { hand: 'left' }),
    makeFeature(line, 'road', { road_class: 'secondary', lanes: 2, oneway: true }),
    makeFeature(line, 'bridge', { carries: 'rail', over: 'water' }),
    makeFeature(poly, 'yard', { name: 'Test yard', tracks: 6 }),
  ];
  const out = buildExport(features, { name: 'Round trip', exported: '2026-12-29T00:00:00.000Z' });
  assert.equal(out.avioweave_trace, FORMAT_VERSION);
  assert.equal(out.type, 'FeatureCollection');
  assert.deepEqual(validateCollection(out), []);
  const text = JSON.stringify(out);
  const back = parseImport(text);
  assert.equal(back.skipped.length, 0);
  assert.equal(back.fixed, 0);
  assert.equal(back.name, 'Round trip');
  const again = buildExport(back.features, { name: 'Round trip', exported: '2026-12-29T00:00:00.000Z' });
  assert.deepEqual(again, out);
});

test('export drops empty values and keeps key order', () => {
  const f = makeFeature(line, 'road', { road_class: '', lanes: undefined, oneway: false, note: '' });
  const p = buildExport([f]).features[0].properties;
  assert.deepEqual(Object.keys(p), ['kind', 'source', 'date']);
});

test('import fills in plain GeoJSON and skips broken features', () => {
  const plain = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: line, properties: { highway: 'service' } },
      { type: 'Feature', geometry: point, properties: { kind: 'track' } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0]] }, properties: {} },
      { type: 'Feature', geometry: line, properties: { kind: 'track', tracks: 'two', confidence: 2 } },
    ],
  };
  const r = parseImport(plain);
  assert.equal(r.features.length, 3);
  assert.equal(r.skipped.length, 1);
  assert.equal(r.fixed, 3);
  assert.equal(r.features[0].properties.kind, 'track');
  assert.equal(r.features[1].properties.kind, 'note');
  assert.equal(r.features[2].properties.tracks, undefined);
  for (const f of r.features) assert.deepEqual(validateFeature(f), []);
});

test('import refuses other versions and non-JSON', () => {
  assert.throws(() => parseImport('{"type":"FeatureCollection","avioweave_trace":99,"features":[]}'), /version 99/);
  assert.throws(() => parseImport('not json'), /not valid JSON/);
  assert.throws(() => parseImport(''), /empty/);
  assert.throws(() => parseImport('{"a":1}'), /FeatureCollection/);
});
