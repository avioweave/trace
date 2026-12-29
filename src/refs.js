// Read-only reference layers: GeoJSON or PMTiles from a URL or a local file,
// drawn under the drawing, each toggleable, styled by `kind` or one color.

import { KIND_COLORS } from './schema.js';

const pm = () => globalThis.pmtiles;
let protocol = null;

export function installPmtiles(maplibregl) {
  if (protocol || !pm()) return;
  protocol = new (pm().Protocol)();
  maplibregl.addProtocol('pmtiles', protocol.tile);
}

function colorExpr(ref) {
  if (!ref.byKind) return ref.color;
  const e = ['match', ['to-string', ['get', 'kind']]];
  for (const [k, c] of Object.entries(KIND_COLORS)) e.push(k, c);
  // Rail graph node kinds (avioweave/terrain FORMAT-rail.md).
  const extra = { end: KIND_COLORS.bumper, bridge_start: KIND_COLORS.bridge, bridge_end: KIND_COLORS.bridge, diamond: KIND_COLORS.junction };
  for (const [k, c] of Object.entries(extra)) e.push(k, c);
  e.push(ref.color);
  return e;
}

export function detectType(nameOrUrl) {
  return /\.pmtiles(\?|#|$)/i.test(nameOrUrl) ? 'pmtiles' : 'geojson';
}

export class RefLayers {
  constructor(map, beforeId) {
    this.map = map;
    this.beforeId = beforeId;
    this.refs = new Map(); // id -> {ref, layers: [], bounds}
  }

  layerIds(visibleOnly = true) {
    const out = [];
    for (const { ref, layers } of this.refs.values()) if (!visibleOnly || ref.visible) out.push(...layers.filter((l) => !l.raster).map((l) => l.id));
    return out;
  }

  list() {
    return [...this.refs.values()].map((r) => r.ref);
  }

  // Adds the layer to the map. Throws with a readable message on failure.
  async add(ref) {
    if (this.refs.has(ref.id)) this.remove(ref.id);
    const src = `ref-${ref.id}`;
    const layers = [];
    let bounds = null;
    let info = '';
    if (ref.type === 'geojson') {
      let data = ref.data;
      if (!data && ref.blob) data = JSON.parse(await ref.blob.text());
      if (!data && ref.url) {
        let res;
        try {
          res = await fetch(ref.url);
        } catch (e) {
          throw new Error(`Couldn't load ${ref.url} (network or CORS: the server must allow other sites to read it).`);
        }
        if (!res.ok) throw new Error(`Couldn't load ${ref.url}: HTTP ${res.status}.`);
        data = await res.json();
      }
      if (!data || (data.type !== 'FeatureCollection' && data.type !== 'Feature')) throw new Error('That file is not GeoJSON (expected a FeatureCollection).');
      const n = data.type === 'FeatureCollection' ? data.features.length : 1;
      info = `${n} feature${n === 1 ? '' : 's'}`;
      bounds = geojsonBounds(data);
      this.map.addSource(src, { type: 'geojson', data });
      layers.push(...this._vectorLayers(ref, src, null));
    } else if (ref.type === 'pmtiles') {
      if (!pm()) throw new Error('PMTiles support did not load.');
      let p;
      let key;
      if (ref.blob) {
        const file = ref.blob instanceof File ? ref.blob : new File([ref.blob], ref.name || 'layer.pmtiles');
        p = new (pm().PMTiles)(new (pm().FileSource)(file));
        key = p.source.getKey();
      } else {
        p = new (pm().PMTiles)(ref.url);
        key = ref.url;
      }
      protocol.add(p);
      let header;
      try {
        header = await p.getHeader();
      } catch (e) {
        throw new Error(`Couldn't read that PMTiles archive (${e.message}).`);
      }
      bounds = [header.minLon, header.minLat, header.maxLon, header.maxLat];
      const url = `pmtiles://${key}`;
      if (header.tileType === 1) {
        const meta = (await p.getMetadata()) || {};
        const vl = (meta.vector_layers || []).map((l) => l.id);
        if (!vl.length) throw new Error('This vector PMTiles archive lists no layers (vector_layers).');
        info = `vector: ${vl.join(', ')}`;
        this.map.addSource(src, { type: 'vector', url });
        for (const name of vl) layers.push(...this._vectorLayers(ref, src, name));
      } else {
        info = `raster z${header.minZoom}-${header.maxZoom}`;
        this.map.addSource(src, { type: 'raster', url, tileSize: 256 });
        const id = `${src}-raster`;
        this.map.addLayer({ id, type: 'raster', source: src, paint: { 'raster-opacity': ref.opacity ?? 0.8 } }, this.beforeId);
        layers.push({ id, raster: true });
      }
    } else throw new Error(`Unknown layer type ${ref.type}.`);
    this.refs.set(ref.id, { ref, layers, bounds, src, info });
    this.applyStyle(ref);
    return { info, bounds };
  }

  _vectorLayers(ref, src, sourceLayer) {
    const base = sourceLayer ? { source: src, 'source-layer': sourceLayer } : { source: src };
    const tag = sourceLayer ? `-${sourceLayer}` : '';
    const defs = [
      { id: `${src}${tag}-fill`, type: 'fill', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-opacity': 0.12 } },
      { id: `${src}${tag}-line`, type: 'line', filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]], layout: { 'line-cap': 'round' }, paint: { 'line-width': 2, 'line-dasharray': [2, 1] } },
      { id: `${src}${tag}-pt`, type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 4, 'circle-stroke-width': 1, 'circle-stroke-color': '#000922' } },
    ];
    const out = [];
    for (const d of defs) {
      this.map.addLayer({ ...d, ...base }, this.beforeId);
      out.push({ id: d.id, kind: d.type });
    }
    return out;
  }

  applyStyle(ref) {
    const e = this.refs.get(ref.id);
    if (!e) return;
    e.ref = ref;
    const vis = ref.visible ? 'visible' : 'none';
    const c = colorExpr(ref);
    const o = ref.opacity ?? 0.8;
    for (const l of e.layers) {
      this.map.setLayoutProperty(l.id, 'visibility', vis);
      if (l.raster) this.map.setPaintProperty(l.id, 'raster-opacity', o);
      else if (l.kind === 'fill') { this.map.setPaintProperty(l.id, 'fill-color', c); this.map.setPaintProperty(l.id, 'fill-opacity', o * 0.2); }
      else if (l.kind === 'line') { this.map.setPaintProperty(l.id, 'line-color', c); this.map.setPaintProperty(l.id, 'line-opacity', o); }
      else if (l.kind === 'circle') { this.map.setPaintProperty(l.id, 'circle-color', c); this.map.setPaintProperty(l.id, 'circle-opacity', o); this.map.setPaintProperty(l.id, 'circle-stroke-opacity', o); }
    }
  }

  remove(id) {
    const e = this.refs.get(id);
    if (!e) return;
    for (const l of e.layers) if (this.map.getLayer(l.id)) this.map.removeLayer(l.id);
    if (this.map.getSource(e.src)) this.map.removeSource(e.src);
    this.refs.delete(id);
  }

  info(id) {
    const e = this.refs.get(id);
    return e ? e.info : '';
  }

  bounds(id) {
    const e = this.refs.get(id);
    return e && e.bounds;
  }
}

function geojsonBounds(data) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  const walk = (c) => {
    if (typeof c[0] === 'number') {
      b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])];
    } else c.forEach(walk);
  };
  const feats = data.type === 'FeatureCollection' ? data.features : [data];
  for (const f of feats) if (f && f.geometry && f.geometry.coordinates) walk(f.geometry.coordinates);
  return b[0] === Infinity ? null : b;
}
