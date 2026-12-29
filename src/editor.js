// Map drawing editor on MapLibre: select/edit, point, line, area and measure
// modes, snapping, vertex drag/insert/delete, split, join, reverse, undo/redo.
// The editor owns `features` (the project's GeoJSON features); the app saves.

import { KINDS, KIND_COLORS, makeFeature, defaultKindForGeometry, newId as newIdSafe } from './schema.js';
import {
  closestOnSegment, vertices, segments, moveVertex, insertVertex, removeVertex,
  splitCoords, joinCoords, distance, bearing, pathLength, formatDistance, formatBearing, bbox,
} from './geo.js';
import { History } from './history.js';

const SNAP_PX = 10;
const HIT_PX = 6;

const kindColorExpr = (prop = 'kind', fallback = '#00f7fd') => {
  const e = ['match', ['get', prop]];
  for (const [k, c] of Object.entries(KIND_COLORS)) e.push(k, c);
  e.push(fallback);
  return e;
};

export const TRACE_LAYERS = ['trace-fill', 'trace-outline', 'trace-line-casing', 'trace-line', 'trace-line-sel', 'trace-point'];
const HANDLE_LAYERS = ['trace-handle-mid', 'trace-handle'];

const emptyFC = () => ({ type: 'FeatureCollection', features: [] });

export class Editor extends EventTarget {
  constructor(map, opts = {}) {
    super();
    this.map = map;
    this.features = [];
    this.selected = []; // ids, first is primary
    this.selVertex = null; // {id, path}
    this.mode = 'select';
    this.draft = [];
    this.measure = [];
    this.cursor = null; // last mouse lngLat as [lon, lat]
    this.snapRefs = true;
    this.refLayerIds = () => [];
    this.history = new History();
    this.lastKind = { Point: 'note', LineString: 'track', Polygon: 'yard' };
    this.defaults = opts.defaults || (() => ({}));
    this.drag = null;
    this.visible = true;
    this._installLayers();
    this._bind();
  }

  // ---------- data ----------

  load(features) {
    this.features = JSON.parse(JSON.stringify(features || []));
    this.selected = [];
    this.selVertex = null;
    this.draft = [];
    this.history.clear();
    this.render();
    this._emit('selection');
    this._emit('history');
  }

  get(id) {
    return this.features.find((f) => f.id === id);
  }

  primary() {
    return this.selected.length ? this.get(this.selected[0]) : null;
  }

  // Apply a change as one undo step. fn mutates this.features (or returns nothing).
  commit(label, fn) {
    const before = this.features;
    const work = JSON.parse(JSON.stringify(before));
    this.features = work;
    const ok = fn(work);
    if (ok === false) { this.features = before; return false; }
    this.history.push(before, label);
    this._changed(label);
    return true;
  }

  _changed(label) {
    this.selected = this.selected.filter((id) => this.get(id));
    if (this.selVertex && !this.get(this.selVertex.id)) this.selVertex = null;
    this.render();
    this._emit('change', { label });
    this._emit('selection');
    this._emit('history');
  }

  undo() {
    if (this.mode !== 'select' && this.draft.length) { this.draft.pop(); this.render(); this._msg('Removed the last point.'); return; }
    const r = this.history.undo(this.features);
    if (!r) { this._msg('Nothing to undo.'); return; }
    this.features = r.state;
    this.selVertex = null;
    this._changed('undo');
    this._msg(`Undid: ${r.label || 'last change'}.`);
  }

  redo() {
    const r = this.history.redo(this.features);
    if (!r) { this._msg('Nothing to redo.'); return; }
    this.features = r.state;
    this.selVertex = null;
    this._changed('redo');
    this._msg(`Redid: ${r.label || 'change'}.`);
  }

  updateProperties(id, patch, label = 'Edit properties') {
    return this.commit(label, (fs) => {
      const f = fs.find((x) => x.id === id);
      if (!f) return false;
      const p = { ...f.properties, ...patch };
      for (const [k, v] of Object.entries(patch)) if (v === undefined || v === '' || v === null) delete p[k];
      if (patch.kind && patch.kind !== f.properties.kind) {
        // Drop fields the new kind doesn't have.
        const keep = new Set(['kind', 'note', 'confidence', 'source', 'observer', 'date', 'traced_on', ...KINDS[patch.kind].fields.map((x) => x.key)]);
        for (const k of Object.keys(p)) if (!keep.has(k)) delete p[k];
        if (patch.kind === 'track' && !p.usage) p.usage = 'unknown';
        this.lastKind[f.geometry.type] = patch.kind;
      }
      f.properties = p;
    });
  }

  addFeatures(list, label = 'Import') {
    return this.commit(label, (fs) => { fs.push(...JSON.parse(JSON.stringify(list))); });
  }

  deleteSelected() {
    if (this.selVertex) {
      const { id, path } = this.selVertex;
      const f = this.get(id);
      if (f && f.geometry.type !== 'Point') {
        const g = removeVertex(f.geometry, path);
        if (!g) { this._msg(f.geometry.type === 'LineString' ? 'A line needs at least 2 points; delete the whole line instead (select it, then Delete).' : 'An area needs at least 3 points.'); return; }
        this.commit('Delete point', (fs) => { fs.find((x) => x.id === id).geometry = g; });
        this.selVertex = null;
        this.render();
        return;
      }
    }
    if (!this.selected.length) { this._msg('Nothing selected to delete.'); return; }
    const ids = new Set(this.selected);
    const n = ids.size;
    this.commit(n === 1 ? 'Delete feature' : `Delete ${n} features`, (fs) => {
      for (let i = fs.length - 1; i >= 0; i--) if (ids.has(fs[i].id)) fs.splice(i, 1);
    });
    this.selected = [];
    this.selVertex = null;
    this._emit('selection');
    this.render();
    this._msg(`Deleted ${n} feature${n === 1 ? '' : 's'} (Ctrl/Cmd+Z brings ${n === 1 ? 'it' : 'them'} back).`);
  }

  splitAtVertex() {
    const sv = this.selVertex;
    const f = sv && this.get(sv.id);
    if (!f || f.geometry.type !== 'LineString') { this._msg('To split: select a line, click one of its middle points, then Split.'); return false; }
    const parts = splitCoords(f.geometry.coordinates, sv.path[0]);
    if (!parts) { this._msg("Pick a middle point: a line can't be split at its end."); return false; }
    const newId = newIdSafe();
    this.commit('Split line', (fs) => {
      const a = fs.find((x) => x.id === f.id);
      a.geometry = { type: 'LineString', coordinates: parts[0] };
      fs.push({ type: 'Feature', id: newId, geometry: { type: 'LineString', coordinates: parts[1] }, properties: { ...a.properties } });
    });
    this.selected = [f.id, newId];
    this.selVertex = null;
    this._emit('selection');
    this.render();
    this._msg('Split into two lines (both selected).');
    return true;
  }

  joinSelected() {
    const lines = this.selected.map((id) => this.get(id)).filter((f) => f && f.geometry.type === 'LineString');
    if (lines.length !== 2 || this.selected.length !== 2) { this._msg('To join: Shift-click to select exactly two lines, then Join.'); return false; }
    const [a, b] = lines;
    const { coords, gap } = joinCoords(a.geometry.coordinates, b.geometry.coordinates);
    this.commit('Join lines', (fs) => {
      fs.find((x) => x.id === a.id).geometry = { type: 'LineString', coordinates: coords };
      fs.splice(fs.findIndex((x) => x.id === b.id), 1);
    });
    this.selected = [a.id];
    this.selVertex = null;
    this._emit('selection');
    this.render();
    this._msg(gap > 0.5 ? `Joined; the ends were ${formatDistance(gap)} apart, so a straight piece connects them.` : 'Joined into one line (kept the first line\'s properties).');
    return true;
  }

  reverseSelected() {
    const f = this.primary();
    if (!f || f.geometry.type !== 'LineString') { this._msg('Select a line to reverse its direction.'); return; }
    this.commit('Reverse line', (fs) => { fs.find((x) => x.id === f.id).geometry.coordinates.reverse(); });
    this._msg('Reversed the line direction.');
  }

  select(ids, { add = false, fly = false } = {}) {
    ids = ids.filter((id) => this.get(id));
    if (add) {
      const s = this.selected.slice();
      for (const id of ids) {
        const i = s.indexOf(id);
        if (i >= 0) s.splice(i, 1); else s.push(id);
      }
      this.selected = s;
    } else this.selected = ids;
    this.selVertex = null;
    if (fly && ids.length) this.zoomTo(ids.map((id) => this.get(id)));
    this.render();
    this._emit('selection');
  }

  zoomTo(features) {
    const b = bbox(features);
    if (!b) return;
    if (b[0] === b[2] && b[1] === b[3]) this.map.easeTo({ center: [b[0], b[1]], zoom: Math.max(this.map.getZoom(), 17) });
    else this.map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, maxZoom: 18, duration: 600 });
  }

  // ---------- modes ----------

  setMode(mode) {
    if (this.draft.length && mode !== this.mode) this._finishDraft(true);
    this.mode = mode;
    if (mode !== 'measure') this.measure = [];
    if (mode === 'select') this.map.doubleClickZoom.enable(); else this.map.doubleClickZoom.disable();
    this.map.getCanvas().style.cursor = mode === 'select' ? '' : 'crosshair';
    this.render();
    this._emit('mode');
    this._emit('measure');
  }

  escape() {
    if (this.drag) return;
    if (this.draft.length) { this.draft = []; this.render(); this._msg('Drawing canceled.'); return; }
    if (this.mode === 'measure' && this.measure.length) { this.measure = []; this.render(); this._emit('measure'); return; }
    if (this.mode !== 'select') { this.setMode('select'); return; }
    if (this.selVertex) { this.selVertex = null; this.render(); return; }
    if (this.selected.length) this.select([]);
  }

  finish() {
    if (this.draft.length) this._finishDraft(false);
  }

  _finishDraft(silent) {
    const m = this.mode;
    const d = this.draft;
    this.draft = [];
    let f = null;
    if (m === 'line' && d.length >= 2) f = this._newFeature({ type: 'LineString', coordinates: d });
    else if (m === 'area' && d.length >= 3) f = this._newFeature({ type: 'Polygon', coordinates: [[...d, d[0]]] });
    else if (!silent && d.length) this._msg(m === 'line' ? 'A line needs at least 2 points.' : 'An area needs at least 3 points.');
    if (f) {
      this.commit(`Draw ${KINDS[f.properties.kind].label.toLowerCase()}`, (fs) => { fs.push(f); });
      this.selected = [f.id];
      this.setMode('select');
      this._emit('selection');
      this._emit('created', { id: f.id });
    }
    this.render();
  }

  _newFeature(geometry) {
    const kind = this.lastKind[geometry.type] || defaultKindForGeometry(geometry.type);
    const ok = KINDS[kind] && KINDS[kind].geometry.includes(geometry.type) ? kind : defaultKindForGeometry(geometry.type);
    const d = this.defaults();
    const extra = {};
    if (d.observer) extra.observer = d.observer;
    if (d.traced_on) extra.traced_on = d.traced_on;
    if (ok === 'track') extra.usage = 'unknown';
    return makeFeature(geometry, ok, extra);
  }

  measureSummary() {
    const pts = this.measure.slice();
    if (!pts.length) return null;
    const live = this.mode === 'measure' && this.cursor ? [...pts, this.cursor] : pts;
    const total = pathLength(live);
    let seg = null;
    if (live.length >= 2) {
      const a = live[live.length - 2];
      const b = live[live.length - 1];
      seg = { length: distance(a, b), bearing: bearing(a, b) };
    }
    return {
      points: pts.length,
      total, totalText: formatDistance(total),
      segText: seg ? `${formatDistance(seg.length)} at ${formatBearing(seg.bearing)}` : '',
    };
  }

  // ---------- map layers ----------

  _installLayers() {
    const m = this.map;
    for (const s of ['trace', 'trace-handles', 'trace-draft', 'trace-measure', 'trace-snap']) {
      if (!m.getSource(s)) m.addSource(s, { type: 'geojson', data: emptyFC() });
    }
    const color = kindColorExpr();
    const sel = ['==', ['get', '_sel'], true];
    m.addLayer({ id: 'trace-fill', type: 'fill', source: 'trace', filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color, 'fill-opacity': ['case', sel, 0.3, 0.15] } });
    m.addLayer({ id: 'trace-outline', type: 'line', source: 'trace', filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': ['case', sel, '#ffffff', color], 'line-width': ['case', sel, 3, 2], 'line-dasharray': [3, 1.5] } });
    m.addLayer({ id: 'trace-line-casing', type: 'line', source: 'trace', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#000922', 'line-opacity': 0.7,
        'line-width': ['+', ['case', ['==', ['get', 'kind'], 'bridge'], 9, 5], ['min', 6, ['*', 1.5, ['-', ['coalesce', ['get', 'tracks'], 1], 1]]]] } });
    m.addLayer({ id: 'trace-line-sel', type: 'line', source: 'trace', filter: ['all', ['==', ['geometry-type'], 'LineString'], sel],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': ['+', 7, ['min', 6, ['*', 1.5, ['-', ['coalesce', ['get', 'tracks'], 1], 1]]]] } });
    m.addLayer({ id: 'trace-line', type: 'line', source: 'trace', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color,
        'line-width': ['+', 3, ['min', 6, ['*', 1.5, ['-', ['coalesce', ['get', 'tracks'], 1], 1]]]],
        'line-dasharray': ['case', ['==', ['get', 'kind'], 'tunnel'], ['literal', [2, 1.5]], ['literal', [1, 0]]] } });
    m.addLayer({ id: 'trace-point', type: 'circle', source: 'trace', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': color, 'circle-radius': ['case', sel, 8, 6], 'circle-stroke-color': ['case', sel, '#ffffff', '#000922'], 'circle-stroke-width': ['case', sel, 3, 2] } });
    // Measure
    m.addLayer({ id: 'trace-measure-line', type: 'line', source: 'trace-measure', filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#fcfbfb', 'line-width': 2, 'line-dasharray': [2, 1] } });
    m.addLayer({ id: 'trace-measure-pt', type: 'circle', source: 'trace-measure', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': '#000922', 'circle-radius': 4, 'circle-stroke-color': '#fcfbfb', 'circle-stroke-width': 2 } });
    // Draft
    m.addLayer({ id: 'trace-draft-fill', type: 'fill', source: 'trace-draft', filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': '#00f7fd', 'fill-opacity': 0.12 } });
    m.addLayer({ id: 'trace-draft-line', type: 'line', source: 'trace-draft', filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#00f7fd', 'line-width': 3, 'line-dasharray': ['case', ['==', ['get', 'rubber'], true], ['literal', [1.5, 1.5]], ['literal', [1, 0]]] } });
    m.addLayer({ id: 'trace-draft-pt', type: 'circle', source: 'trace-draft', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-color': '#000922', 'circle-radius': ['case', ['==', ['get', 'first'], true], 6, 4], 'circle-stroke-color': '#00f7fd', 'circle-stroke-width': 2 } });
    // Handles
    m.addLayer({ id: 'trace-handle-mid', type: 'circle', source: 'trace-handles', filter: ['==', ['get', 'h'], 'mid'],
      paint: { 'circle-color': '#fcfbfb', 'circle-opacity': 0.55, 'circle-radius': 4, 'circle-stroke-color': '#000922', 'circle-stroke-width': 1 } });
    m.addLayer({ id: 'trace-handle', type: 'circle', source: 'trace-handles', filter: ['==', ['get', 'h'], 'v'],
      paint: { 'circle-color': ['case', ['==', ['get', 'sel'], true], '#0589f6', '#fcfbfb'], 'circle-radius': ['case', ['==', ['get', 'sel'], true], 7, 5], 'circle-stroke-color': '#000922', 'circle-stroke-width': 2 } });
    m.addLayer({ id: 'trace-snap', type: 'circle', source: 'trace-snap',
      paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': 9, 'circle-stroke-color': ['case', ['==', ['get', 't'], 'vertex'], '#ffd400', '#00f7fd'], 'circle-stroke-width': 2.5 } });
  }

  // First layer id of ours, so reference layers can go underneath.
  get firstLayerId() { return 'trace-fill'; }

  setVisible(v) {
    this.visible = v;
    for (const id of TRACE_LAYERS) this.map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
  }

  render() {
    const m = this.map;
    const selSet = new Set(this.selected);
    m.getSource('trace').setData({
      type: 'FeatureCollection',
      features: this.features.map((f) => ({ type: 'Feature', geometry: f.geometry, properties: { ...f.properties, _id: f.id, _sel: selSet.has(f.id) } })),
    });
    // Handles for selected features.
    const hs = [];
    for (const id of this.selected) {
      const f = this.get(id);
      if (!f) continue;
      for (const v of vertices(f.geometry)) {
        const isSel = this.selVertex && this.selVertex.id === id && JSON.stringify(this.selVertex.path) === JSON.stringify(v.path);
        hs.push({ type: 'Feature', geometry: { type: 'Point', coordinates: v.coord }, properties: { h: 'v', fid: id, path: JSON.stringify(v.path), sel: !!isSel } });
      }
      if (this.selected.length === 1 && this.mode === 'select') {
        for (const s of segments(f.geometry)) {
          const mid = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
          hs.push({ type: 'Feature', geometry: { type: 'Point', coordinates: mid }, properties: { h: 'mid', fid: id, path: JSON.stringify(s.path) } });
        }
      }
    }
    m.getSource('trace-handles').setData({ type: 'FeatureCollection', features: hs });
    // Draft
    const df = [];
    const d = this.draft;
    if (d.length) {
      if (this.mode === 'area' && d.length >= 2) {
        const ring = this.cursor ? [...d, this.cursor, d[0]] : [...d, d[0]];
        if (ring.length >= 4) df.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} });
      }
      if (d.length >= 2) df.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: d }, properties: {} });
      if (this.cursor) df.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [d[d.length - 1], this.cursor] }, properties: { rubber: true } });
      d.forEach((c, i) => df.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { first: i === 0 } }));
    }
    m.getSource('trace-draft').setData({ type: 'FeatureCollection', features: df });
    // Measure
    const mf = [];
    const live = this.mode === 'measure' && this.cursor && this.measure.length ? [...this.measure, this.cursor] : this.measure;
    if (live.length >= 2) mf.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: live }, properties: {} });
    this.measure.forEach((c) => mf.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: {} }));
    m.getSource('trace-measure').setData({ type: 'FeatureCollection', features: mf });
  }

  _showSnap(s) {
    this.map.getSource('trace-snap').setData(s && s.type
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: s.coord }, properties: { t: s.type } }] }
      : emptyFC());
  }

  // ---------- hit testing and snapping ----------

  _box(p, r) {
    return [[p.x - r, p.y - r], [p.x + r, p.y + r]];
  }

  _existing(ids) {
    return ids.filter((id) => this.map.getLayer(id));
  }

  _hitHandle(p) {
    const hits = this.map.queryRenderedFeatures(this._box(p, HIT_PX + 2), { layers: this._existing(HANDLE_LAYERS) });
    if (!hits.length) return null;
    // Prefer real vertices over midpoints, then the closest.
    hits.sort((a, b) => (a.properties.h === 'v' ? 0 : 1) - (b.properties.h === 'v' ? 0 : 1) ||
      this._pxDist(p, a.geometry.coordinates) - this._pxDist(p, b.geometry.coordinates));
    const h = hits[0];
    return { h: h.properties.h, id: h.properties.fid, path: JSON.parse(h.properties.path) };
  }

  _hitFeature(p) {
    if (!this.visible) return null;
    const hits = this.map.queryRenderedFeatures(this._box(p, HIT_PX), { layers: this._existing(TRACE_LAYERS) });
    if (!hits.length) return null;
    // Points first, then lines, then areas.
    const rank = (h) => ({ Point: 0, LineString: 1, Polygon: 2 }[h.geometry.type] ?? 3);
    hits.sort((a, b) => rank(a) - rank(b));
    return hits[0].properties._id;
  }

  _pxDist(p, c) {
    const q = this.map.project(c);
    return Math.hypot(q.x - p.x, q.y - p.y);
  }

  // Returns {coord, type: 'vertex'|'edge'} or {coord, type: null}.
  snapAt(p, lngLat, { skip = null, noSnap = false } = {}) {
    const raw = { coord: [lngLat.lng, lngLat.lat], type: null };
    if (noSnap) return raw;
    const layers = [...(this.visible ? TRACE_LAYERS : []), ...(this.snapRefs ? this.refLayerIds() : [])];
    const hits = this.map.queryRenderedFeatures(this._box(p, SNAP_PX), { layers: this._existing(layers) });
    let bestV = null;
    let bestE = null;
    const consider = (geom, fid) => {
      const geoms = geom.type.startsWith('Multi')
        ? geom.coordinates.map((c) => ({ type: geom.type.slice(5), coordinates: c }))
        : [geom];
      for (const g of geoms) {
        for (const v of vertices(g)) {
          if (skip && skip.id === fid && JSON.stringify(skip.path) === JSON.stringify(v.path)) continue;
          const d = this._pxDist(p, v.coord);
          if (d <= SNAP_PX && (!bestV || d < bestV.d)) bestV = { d, coord: v.coord.slice(0, 2) };
        }
        if (skip && skip.id === fid) continue; // its own segments move with the drag
        for (const s of segments(g)) {
          const a = this.map.project(s.a);
          const b = this.map.project(s.b);
          const c = closestOnSegment(p, a, b);
          if (c.d <= SNAP_PX && (!bestE || c.d < bestE.d)) bestE = { d: c.d, x: c.x, y: c.y };
        }
      }
    };
    const seen = new Set();
    for (const h of hits) {
      const fid = h.properties && h.properties._id;
      if (fid && h.source === 'trace') {
        if (seen.has(fid)) continue;
        seen.add(fid);
        const f = this.get(fid);
        if (f) consider(f.geometry, fid);
      } else if (h.geometry) consider(h.geometry, null);
    }
    // Snap to the draft's own earlier points too (closing a loop, revisiting).
    if (this.draft.length) {
      for (const c of this.draft) {
        const d = this._pxDist(p, c);
        if (d <= SNAP_PX && (!bestV || d < bestV.d)) bestV = { d, coord: c.slice() };
      }
    }
    if (bestV) return { coord: bestV.coord, type: 'vertex' };
    if (bestE) {
      const ll = this.map.unproject([bestE.x, bestE.y]);
      return { coord: [ll.lng, ll.lat], type: 'edge' };
    }
    return raw;
  }

  // ---------- events ----------

  _bind() {
    const m = this.map;
    m.on('mousedown', (e) => this._down(e));
    m.on('mousemove', (e) => this._move(e));
    m.on('mouseup', (e) => this._up(e));
    m.on('click', (e) => this._click(e));
    m.on('dblclick', (e) => this._dbl(e));
    m.on('mouseout', () => { this.cursor = null; this._showSnap(null); if (this.draft.length || this.measure.length) this.render(); });
  }

  _noSnap(e) {
    return !!(e.originalEvent && e.originalEvent.altKey);
  }

  _down(e) {
    if (this.mode !== 'select' || (e.originalEvent && e.originalEvent.button !== 0)) return;
    const h = this._hitHandle(e.point);
    if (!h) return;
    e.preventDefault(); // stop the map from panning
    const f = this.get(h.id);
    if (!f) return;
    let geom = f.geometry;
    let path = h.path;
    if (h.h === 'mid') {
      // Start a new vertex at the segment midpoint.
      const segs = segments(geom);
      const s = segs.find((x) => JSON.stringify(x.path) === JSON.stringify(path));
      const mid = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      geom = insertVertex(geom, path, mid);
      path = geom.type === 'LineString' ? [path[0] + 1] : [path[0], path[1] + 1];
    }
    this.drag = { id: h.id, path, before: JSON.parse(JSON.stringify(this.features)), geom, moved: h.h === 'mid', start: e.point };
    this.selVertex = { id: h.id, path };
    if (h.h === 'mid') { f.geometry = geom; }
    this.render();
  }

  _move(e) {
    this.cursor = [e.lngLat.lng, e.lngLat.lat];
    this._emit('cursor', { lngLat: e.lngLat });
    if (this.drag) {
      const d = this.drag;
      if (!d.moved && Math.hypot(e.point.x - d.start.x, e.point.y - d.start.y) < 3) return;
      d.moved = true;
      const s = this.snapAt(e.point, e.lngLat, { skip: { id: d.id, path: d.path }, noSnap: this._noSnap(e) });
      this._showSnap(s);
      const f = this.get(d.id);
      f.geometry = moveVertex(f.geometry, d.path, s.coord);
      this.render();
      return;
    }
    if (this.mode === 'select') {
      const h = this._hitHandle(e.point);
      m_cursor(this.map, h ? 'move' : (this._hitFeature(e.point) ? 'pointer' : ''));
      this._showSnap(null);
      return;
    }
    const s = this.snapAt(e.point, e.lngLat, { noSnap: this._noSnap(e) });
    this._showSnap(s);
    this.cursor = s.coord;
    if (this.draft.length || this.mode === 'measure') { this.render(); this._emit('measure'); }
  }

  _up() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this._showSnap(null);
    if (d.moved) {
      this.history.push(d.before, 'Move point');
      this._changed('Move point');
      this._suppressClick = true;
    } else {
      this.features = d.before;
      this.render();
    }
  }

  _click(e) {
    if (this._suppressClick) { this._suppressClick = false; return; }
    const oe = e.originalEvent || {};
    const p = e.point;
    if (this.mode === 'select') {
      const h = this._hitHandle(p);
      if (h && h.h === 'v') {
        this.selVertex = { id: h.id, path: h.path };
        this.render();
        this._emit('selection');
        const f = this.get(h.id);
        if (f && f.geometry.type === 'LineString') {
          const n = f.geometry.coordinates.length;
          const i = h.path[0];
          this._msg(i > 0 && i < n - 1 ? 'Point selected: Delete removes it, S splits the line here, drag to move.' : 'End point selected: drag to move; Delete removes it.');
        }
        return;
      }
      const id = this._hitFeature(p);
      if (id) this.select([id], { add: oe.shiftKey || oe.metaKey || oe.ctrlKey });
      else if (!oe.shiftKey) this.select([]);
      return;
    }
    const s = this.snapAt(p, e.lngLat, { noSnap: this._noSnap(e) });
    if (this.mode === 'point') {
      const f = this._newFeature({ type: 'Point', coordinates: s.coord });
      this.commit(`Add ${KINDS[f.properties.kind].label.toLowerCase()}`, (fs) => { fs.push(f); });
      this.selected = [f.id];
      this.setMode('select');
      this._emit('selection');
      this._emit('created', { id: f.id });
      return;
    }
    if (this.mode === 'measure') {
      this.measure.push(s.coord);
      this.render();
      this._emit('measure');
      return;
    }
    if (this.mode === 'line' || this.mode === 'area') {
      const d = this.draft;
      if (d.length) {
        const lastPx = this._pxDist(p, d[d.length - 1]);
        const firstPx = this._pxDist(p, d[0]);
        if (this.mode === 'area' && d.length >= 3 && firstPx <= SNAP_PX) { this._finishDraft(false); return; }
        if (lastPx <= 3) { if (this.mode === 'line' && d.length >= 2) this._finishDraft(false); return; }
        if (this.mode === 'line' && d.length >= 2 && lastPx <= SNAP_PX && s.type === 'vertex' && s.coord === d[d.length - 1]) { this._finishDraft(false); return; }
      }
      d.push(s.coord);
      this.render();
      if (d.length === 1) this._msg(this.mode === 'line' ? 'Click to add points. Double-click, Enter or click the last point to finish. Esc cancels.' : 'Click to add corners. Click the first corner, double-click or press Enter to close. Esc cancels.');
    }
  }

  _dbl(e) {
    if (this.mode === 'line' || this.mode === 'area') {
      e.preventDefault();
      this._finishDraft(false);
    }
  }

  _emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  _msg(text) {
    this._emit('message', { text });
  }
}

function m_cursor(map, c) {
  const el = map.getCanvas();
  if (el.style.cursor !== c) el.style.cursor = c;
}
