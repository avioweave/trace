// AvioWeave Trace export format: a GeoJSON FeatureCollection with a top-level
// `avioweave_trace` version and per-feature observer properties.
// Documented in docs/FORMAT.md. No DOM use here, so Node tests import it too.

export const FORMAT_VERSION = 1;

export const CONFIDENCE = ['low', 'medium', 'high'];

// Each kind: label, the geometry types it may use, and its extra fields.
// Field types: int (whole number >= 0), text, enum (with options), bool.
export const KINDS = {
  track: {
    label: 'Track',
    geometry: ['LineString'],
    fields: [
      { key: 'tracks', label: 'Tracks side by side', type: 'int', min: 1, max: 20 },
      { key: 'usage', label: 'Usage', type: 'enum', options: ['unknown', 'active', 'light', 'disused'] },
      { key: 'gauge', label: 'Gauge note', type: 'text', hint: 'e.g. standard, narrow, unknown' },
    ],
  },
  switch: {
    label: 'Switch / turnout',
    geometry: ['Point'],
    fields: [
      { key: 'hand', label: 'Diverges to', type: 'enum', options: ['', 'left', 'right', 'wye', 'crossover', 'unknown'] },
    ],
  },
  bumper: {
    label: 'Bumper / end of track',
    geometry: ['Point'],
    fields: [],
  },
  road: {
    label: 'Road',
    geometry: ['LineString'],
    fields: [
      { key: 'road_class', label: 'Class', type: 'enum', options: ['', 'motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'track', 'unknown'] },
      { key: 'lanes', label: 'Lanes', type: 'int', min: 1, max: 16 },
      { key: 'oneway', label: 'One-way (in drawing direction)', type: 'bool' },
    ],
  },
  crossing: {
    label: 'Crossing',
    geometry: ['Point'],
    fields: [
      { key: 'grade', label: 'Grade', type: 'enum', options: ['', 'level', 'grade_separated', 'unknown'] },
    ],
  },
  bridge: {
    label: 'Bridge',
    geometry: ['LineString', 'Point'],
    fields: [
      { key: 'carries', label: 'Carries', type: 'enum', options: ['', 'rail', 'road', 'path', 'other'] },
      { key: 'over', label: 'Over', type: 'enum', options: ['', 'water', 'road', 'rail', 'valley', 'other'] },
    ],
  },
  tunnel: {
    label: 'Tunnel',
    geometry: ['LineString', 'Point'],
    fields: [
      { key: 'carries', label: 'Carries', type: 'enum', options: ['', 'rail', 'road', 'path', 'other'] },
    ],
  },
  junction: {
    label: 'Junction',
    geometry: ['Point'],
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
    ],
  },
  yard: {
    label: 'Yard',
    geometry: ['Polygon'],
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'tracks', label: 'Tracks (approx.)', type: 'int', min: 1, max: 200 },
    ],
  },
  building: {
    label: 'Building',
    geometry: ['Polygon', 'Point'],
    fields: [
      { key: 'use', label: 'Use', type: 'text', hint: 'e.g. station, engine house, hangar' },
    ],
  },
  note: {
    label: 'Note',
    geometry: ['Point', 'LineString', 'Polygon'],
    fields: [],
  },
};

export const KIND_NAMES = Object.keys(KINDS);

// Properties every feature carries. `source` is always "observer".
export const COMMON_KEYS = ['kind', 'note', 'confidence', 'source', 'observer', 'date', 'traced_on'];

// Map colors per kind (shared by the editor and reference-layer styling).
export const KIND_COLORS = {
  track: '#ff5a36',
  switch: '#ffd400',
  bumper: '#ff2bd6',
  road: '#36c3ff',
  crossing: '#ffffff',
  bridge: '#b678ff',
  tunnel: '#8a8a8a',
  junction: '#00e08a',
  yard: '#ff9f1c',
  building: '#c8c8c8',
  note: '#00f7fd',
};

export function kindsForGeometry(type) {
  return KIND_NAMES.filter((k) => KINDS[k].geometry.includes(type));
}

export function defaultKindForGeometry(type) {
  return { Point: 'note', LineString: 'track', Polygon: 'yard' }[type] || 'note';
}

export function todayISO(now = new Date()) {
  // Local calendar date as YYYY-MM-DD.
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function newId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'f-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function makeFeature(geometry, kind, extra = {}) {
  const props = { kind, source: 'observer', date: todayISO(), ...extra };
  return { type: 'Feature', id: newId(), geometry, properties: props };
}

function isNum(n) {
  return typeof n === 'number' && Number.isFinite(n);
}

function validPosition(p) {
  return Array.isArray(p) && p.length >= 2 && isNum(p[0]) && isNum(p[1]) &&
    p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
}

export function validateGeometry(g) {
  const errs = [];
  if (!g || typeof g !== 'object') return ['missing geometry'];
  if (g.type === 'Point') {
    if (!validPosition(g.coordinates)) errs.push('Point needs [lon, lat]');
  } else if (g.type === 'LineString') {
    if (!Array.isArray(g.coordinates) || g.coordinates.length < 2) errs.push('LineString needs 2+ positions');
    else if (!g.coordinates.every(validPosition)) errs.push('LineString has a bad position');
  } else if (g.type === 'Polygon') {
    const rings = g.coordinates;
    if (!Array.isArray(rings) || rings.length < 1) errs.push('Polygon needs a ring');
    else {
      for (const r of rings) {
        if (!Array.isArray(r) || r.length < 4) { errs.push('Polygon ring needs 4+ positions (closed)'); break; }
        if (!r.every(validPosition)) { errs.push('Polygon ring has a bad position'); break; }
        const a = r[0];
        const b = r[r.length - 1];
        if (a[0] !== b[0] || a[1] !== b[1]) { errs.push('Polygon ring is not closed'); break; }
      }
    }
  } else {
    errs.push(`unsupported geometry type ${g.type}`);
  }
  return errs;
}

// Returns a list of problems (empty = valid).
export function validateFeature(f) {
  const errs = [];
  if (!f || f.type !== 'Feature') return ['not a GeoJSON Feature'];
  const p = f.properties;
  if (!p || typeof p !== 'object') return ['missing properties'];
  const def = KINDS[p.kind];
  if (!def) errs.push(`unknown kind "${p.kind}"`);
  errs.push(...validateGeometry(f.geometry));
  if (def && f.geometry && !def.geometry.includes(f.geometry.type)) {
    errs.push(`kind "${p.kind}" can't be a ${f.geometry.type} (allowed: ${def.geometry.join(', ')})`);
  }
  if (p.source !== 'observer') errs.push('source must be "observer"');
  if (typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(p.date) || Number.isNaN(Date.parse(p.date))) {
    errs.push('date must be an ISO date (YYYY-MM-DD)');
  }
  if (p.confidence !== undefined && !CONFIDENCE.includes(p.confidence)) {
    errs.push(`confidence must be one of ${CONFIDENCE.join(', ')}`);
  }
  for (const k of ['note', 'observer']) {
    if (p[k] !== undefined && typeof p[k] !== 'string') errs.push(`${k} must be text`);
  }
  if (p.traced_on !== undefined && (typeof p.traced_on !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(p.traced_on))) {
    errs.push('traced_on must be a basemap id (lowercase letters, digits, . _ -)');
  }
  if (def) {
    for (const fd of def.fields) {
      const v = p[fd.key];
      if (v === undefined) continue;
      if (fd.type === 'int' && !(Number.isInteger(v) && v >= (fd.min ?? 0) && v <= (fd.max ?? Infinity))) {
        errs.push(`${fd.key} must be a whole number${fd.min !== undefined ? ` from ${fd.min} to ${fd.max}` : ''}`);
      }
      if (fd.type === 'text' && typeof v !== 'string') errs.push(`${fd.key} must be text`);
      if (fd.type === 'bool' && typeof v !== 'boolean') errs.push(`${fd.key} must be true or false`);
      if (fd.type === 'enum' && (typeof v !== 'string' || !fd.options.includes(v) || v === '')) {
        errs.push(`${fd.key} must be one of ${fd.options.filter(Boolean).join(', ')}`);
      }
    }
  }
  return errs;
}

export function validateCollection(fc) {
  const problems = [];
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    return [{ index: -1, errors: ['not a GeoJSON FeatureCollection'] }];
  }
  if (fc.avioweave_trace !== undefined && fc.avioweave_trace !== FORMAT_VERSION) {
    problems.push({ index: -1, errors: [`avioweave_trace version ${fc.avioweave_trace} is not supported (this page reads ${FORMAT_VERSION})`] });
  }
  fc.features.forEach((f, i) => {
    const e = validateFeature(f);
    if (e.length) problems.push({ index: i, id: f && f.id, errors: e });
  });
  return problems;
}

// Drop empty values so exports stay small and stable.
export function cleanProperties(p) {
  const out = {};
  const def = KINDS[p.kind];
  const order = ['kind', ...(def ? def.fields.map((f) => f.key) : []), 'note', 'confidence', 'source', 'observer', 'date', 'traced_on'];
  const keys = [...new Set([...order, ...Object.keys(p)])];
  for (const k of keys) {
    const v = p[k];
    if (v === undefined || v === null || v === '') continue;
    if (k === 'oneway' && v === false) continue;
    out[k] = v;
  }
  return out;
}

function roundCoords(c, digits) {
  if (typeof c === 'number') return Number(c.toFixed(digits));
  return c.map((x) => roundCoords(x, digits));
}

export function buildExport(features, meta = {}) {
  return {
    type: 'FeatureCollection',
    avioweave_trace: FORMAT_VERSION,
    name: meta.name || 'Untitled',
    exported: meta.exported || new Date().toISOString(),
    features: features.map((f) => ({
      type: 'Feature',
      id: f.id,
      geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates, 7) },
      properties: cleanProperties(f.properties || {}),
    })),
  };
}

// Parse pasted/loaded text or object into features. Accepts our export, a plain
// FeatureCollection, a single Feature or an array of Features. Features without
// our properties get filled in (kind from geometry, source observer, today's
// date) and are reported in `fixed`.
export function parseImport(input) {
  let obj = input;
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) throw new Error('Nothing to import: the text is empty.');
    try {
      obj = JSON.parse(text);
    } catch (e) {
      throw new Error(`That is not valid JSON (${e.message}).`);
    }
  }
  let list;
  if (obj && obj.type === 'FeatureCollection' && Array.isArray(obj.features)) list = obj.features;
  else if (obj && obj.type === 'Feature') list = [obj];
  else if (Array.isArray(obj)) list = obj;
  else throw new Error('Expected a GeoJSON FeatureCollection, a Feature or a list of Features.');
  if (obj && obj.avioweave_trace !== undefined && obj.avioweave_trace !== FORMAT_VERSION) {
    throw new Error(`This file is avioweave_trace version ${obj.avioweave_trace}; this page reads version ${FORMAT_VERSION}.`);
  }
  const features = [];
  const skipped = [];
  let fixed = 0;
  list.forEach((f, i) => {
    if (!f || f.type !== 'Feature' || !f.geometry) { skipped.push({ index: i, errors: ['not a Feature with geometry'] }); return; }
    const gErr = validateGeometry(f.geometry);
    if (gErr.length) { skipped.push({ index: i, errors: gErr }); return; }
    const p = { ...(f.properties || {}) };
    let touched = false;
    if (!KINDS[p.kind] || !KINDS[p.kind].geometry.includes(f.geometry.type)) {
      if (p.kind && !p.note) p.note = `imported kind: ${p.kind}`;
      p.kind = KINDS[p.kind] && !KINDS[p.kind].geometry.includes(f.geometry.type) ? 'note' : defaultKindForGeometry(f.geometry.type);
      touched = true;
    }
    if (p.source !== 'observer') { p.source = 'observer'; touched = true; }
    if (typeof p.date !== 'string' || Number.isNaN(Date.parse(p.date))) { p.date = todayISO(); touched = true; }
    if (p.confidence !== undefined && !CONFIDENCE.includes(p.confidence)) { delete p.confidence; touched = true; }
    const feat = {
      type: 'Feature',
      id: f.id !== undefined && f.id !== null ? String(f.id) : newId(),
      geometry: JSON.parse(JSON.stringify(f.geometry)),
      properties: p,
    };
    const errs = validateFeature(feat);
    if (errs.length) {
      // Drop the bad optional fields rather than the whole feature.
      const def = KINDS[p.kind];
      for (const fd of def.fields) {
        const one = validateFeature({ ...feat, properties: { kind: p.kind, source: 'observer', date: p.date, [fd.key]: p[fd.key] } });
        if (one.length) { delete p[fd.key]; touched = true; }
      }
      for (const k of ['note', 'observer']) if (p[k] !== undefined && typeof p[k] !== 'string') { p[k] = String(p[k]); touched = true; }
      if (p.traced_on !== undefined && validateFeature({ ...feat, properties: { kind: p.kind, source: 'observer', date: p.date, traced_on: p.traced_on } }).length) { delete p.traced_on; touched = true; }
    }
    if (validateFeature(feat).length) { skipped.push({ index: i, errors: validateFeature(feat) }); return; }
    if (touched) fixed++;
    features.push(feat);
  });
  return { features, skipped, fixed, name: obj && typeof obj.name === 'string' ? obj.name : undefined };
}
