// AvioWeave Trace: page wiring (map, panels, storage, import/export).

import { BASEMAPS, DEFAULT_BASEMAP, basemapById, checkTileUrl, googleMapsUrl } from './basemaps.js';
import { Editor } from './editor.js';
import { KINDS, KIND_COLORS, kindsForGeometry, buildExport, parseImport, validateFeature, newId } from './schema.js';
import { Store, uniqueName, fileNameFor } from './store.js';
import { RefLayers, installPmtiles, detectType } from './refs.js';
import { formatLatLon, parseLatLon, pathLength, formatDistance } from './geo.js';
import * as folder from './folder.js';

const maplibregl = globalThis.maplibregl;
const $ = (id) => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(`trace.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`trace.${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};

// Neutral default view: the contiguous US, no particular place.
const DEFAULT_VIEW = { center: [-98.35, 39.5], zoom: 3.6 };

const state = {
  store: new Store(),
  project: null, // {id, name, created, features}
  saveTimer: null,
  saving: false,
  dirty: false,
  folderHandle: null,
  basemap: LS.get('basemap', DEFAULT_BASEMAP),
};

let msgTimer = null;
function message(text, ms = 6000) {
  const el = $('message');
  el.textContent = text;
  el.title = text;
  clearTimeout(msgTimer);
  if (ms) msgTimer = setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, ms);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Keep password managers away from plain fields.
function tagInputs(root = document) {
  root.querySelectorAll('input:not([data-1p-ignore]), textarea:not([data-1p-ignore])').forEach((el) => {
    el.setAttribute('autocomplete', 'off');
    el.setAttribute('data-1p-ignore', '');
    el.setAttribute('data-lpignore', 'true');
    el.setAttribute('data-bwignore', 'true');
    el.setAttribute('data-form-type', 'other');
  });
}

// ---------------- map ----------------

const lastView = LS.get('view', null);
const map = new maplibregl.Map({
  container: 'map',
  style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#1b2233' } }] },
  center: lastView ? lastView.center : DEFAULT_VIEW.center,
  zoom: lastView ? lastView.zoom : DEFAULT_VIEW.zoom,
  hash: true,
  attributionControl: false,
  dragRotate: false,
  pitchWithRotate: false,
  touchPitch: false,
  maxPitch: 0,
  fadeDuration: 0,
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
map.addControl(new maplibregl.ScaleControl({ unit: 'imperial' }), 'bottom-left');
map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
installPmtiles(maplibregl);

let editor = null;
let refs = null;

function setBasemap(id) {
  const b = basemapById(id);
  for (const l of ['basemap-detail', 'basemap']) if (map.getLayer(l)) map.removeLayer(l);
  for (const s of ['basemap-detail', 'basemap']) if (map.getSource(s)) map.removeSource(s);
  let tiles = b.tiles;
  if (b.id === 'custom') {
    const url = LS.get('customUrl', '');
    const err = checkTileUrl(url);
    if (err) {
      state.basemap = b.id;
      renderBasemaps();
      $('custom-url-row').hidden = false;
      message(url ? err : 'Enter your tile URL under Layers → Basemap, then press Use.');
      return;
    }
    tiles = [url];
  }
  const before = map.getLayer('ref-anchor') ? 'ref-anchor' : undefined;
  map.addSource('basemap', { type: 'raster', tiles, tileSize: 256, minzoom: b.minzoom || 0, maxzoom: b.maxzoom, attribution: b.attribution || 'Custom tiles' });
  map.addLayer({ id: 'basemap', type: 'raster', source: 'basemap', paint: { 'raster-opacity': LS.get('basemapOpacity', 1) } }, before);
  if (b.detail) {
    map.addSource('basemap-detail', { type: 'raster', tiles: b.detail.tiles, tileSize: 256, minzoom: b.detail.minzoom, maxzoom: b.detail.maxzoom });
    map.addLayer({ id: 'basemap-detail', type: 'raster', source: 'basemap-detail', minzoom: b.detail.minzoom, paint: { 'raster-opacity': LS.get('basemapOpacity', 1), 'raster-fade-duration': 0 } }, before);
  }
  state.basemap = b.id;
  LS.set('basemap', b.id);
  renderBasemaps();
}

function renderBasemaps() {
  const box = $('basemaps');
  box.innerHTML = BASEMAPS.map((b) => `<label><input type="radio" name="basemap" value="${b.id}" ${b.id === state.basemap ? 'checked' : ''}><span>${esc(b.label)}<span class="bnote">${esc(b.note)}</span></span></label>`).join('');
  $('custom-url-row').hidden = state.basemap !== 'custom';
  $('custom-url').value = LS.get('customUrl', '');
}

// ---------------- projects / storage ----------------

function setSaveState(text, title = '') {
  const el = $('save-state');
  el.textContent = text;
  el.title = title || text;
}

function scheduleSave() {
  state.dirty = true;
  setSaveState('Saving…');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveNow, 400);
}

async function saveNow() {
  clearTimeout(state.saveTimer);
  if (!state.project) return;
  state.project.features = editor.features;
  state.project.view = { center: map.getCenter().toArray(), zoom: map.getZoom() };
  try {
    const rec = await state.store.saveProject(state.project);
    state.project.updated = rec.updated;
    state.project.created = rec.created;
    state.dirty = false;
    refreshProjectSelect();
    const t = new Date(rec.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    setSaveState(`Saved in this browser ${t}`, `“${state.project.name}”: ${editor.features.length} shapes, saved in this browser (IndexedDB) at ${t}. Nothing leaves your computer unless you export it.`);
  } catch (e) {
    setSaveState('Not saved!', String(e));
    message(`Couldn't save in this browser: ${e.message}. Download a copy (Files → Download).`, 0);
  }
}

async function refreshProjectSelect() {
  const list = await state.store.listProjects();
  const sel = $('project-select');
  sel.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${p.count})</option>`).join('');
  if (state.project) sel.value = state.project.id;
  return list;
}

async function openProject(id, { fit = false } = {}) {
  if (state.dirty) await saveNow();
  const p = await state.store.getProject(id);
  if (!p) return;
  state.project = { id: p.id, name: p.name, created: p.created, updated: p.updated, features: p.features || [] };
  LS.set('project', p.id);
  editor.load(state.project.features);
  $('project-name').value = p.name;
  hideDeleteConfirm();
  await loadRefs();
  await refreshProjectSelect();
  renderFeaturePanel();
  setSaveState(`Saved in this browser`, `“${p.name}”, saved in this browser (IndexedDB).`);
  if (fit && editor.features.length) editor.zoomTo(editor.features);
}

async function createProject(name, features = []) {
  const list = await state.store.listProjects();
  const rec = await state.store.saveProject({ id: newId(), name: uniqueName(name || 'Untitled', list.map((p) => p.name)), features });
  await openProject(rec.id, { fit: features.length > 0 });
  return rec;
}

// ---------------- reference layers ----------------

async function loadRefs() {
  for (const r of refs.list()) refs.remove(r.id);
  const list = await state.store.listRefs(state.project.id);
  for (const r of list) {
    try { await refs.add(r); } catch (e) { message(`Reference layer “${r.name}”: ${e.message}`, 10000); }
  }
  renderRefs();
}

async function addRef(partial) {
  const ref = { id: newId(), projectId: state.project.id, visible: true, byKind: true, color: '#00f7fd', opacity: 0.85, ...partial };
  try {
    const { info, bounds } = await refs.add(ref);
    await state.store.saveRef(ref);
    renderRefs();
    message(`Added reference layer “${ref.name}” (${info}).`);
    const v = map.getBounds();
    const tiny = bounds && (bounds[2] - bounds[0]) < (v.getEast() - v.getWest()) / 20;
    if (bounds && (!boundsInView(bounds) || tiny)) map.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: 40, maxZoom: 16 });
  } catch (e) {
    refs.remove(ref.id);
    message(e.message, 12000);
  }
}

function boundsInView(b) {
  const v = map.getBounds();
  return !(b[2] < v.getWest() || b[0] > v.getEast() || b[3] < v.getSouth() || b[1] > v.getNorth());
}

function renderRefs() {
  const ul = $('ref-list');
  const list = refs.list();
  if (!list.length) {
    ul.innerHTML = '<li class="muted small">None yet. Add our rail graph or map cells (GeoJSON or PMTiles) to trace corrections against them.</li>';
    return;
  }
  ul.innerHTML = list.map((r) => `
    <li data-id="${esc(r.id)}">
      <div class="rhead">
        <input type="checkbox" data-act="vis" ${r.visible ? 'checked' : ''} aria-label="Show ${esc(r.name)}">
        <span class="rname" title="${esc(r.url || r.name)}">${esc(r.name)}</span>
        <button type="button" data-act="zoom" title="Zoom to layer">Zoom</button>
        <button type="button" data-act="remove" class="danger" title="Remove layer">✕</button>
      </div>
      <div class="rbody">
        <span class="muted">${esc(refs.info(r.id))}</span>
        <label title="Color by the kind property"><input type="checkbox" data-act="bykind" ${r.byKind ? 'checked' : ''}> by kind</label>
        <label title="Color (or color for unknown kinds)"><input type="color" data-act="color" value="${esc(r.color)}"></label>
        <label title="Opacity"><input type="range" data-act="opacity" min="0.1" max="1" step="0.05" value="${r.opacity}"></label>
      </div>
      <div class="confirm" data-confirm hidden>Remove “${esc(r.name)}” from this project? <div class="actions"><button type="button" data-act="remove-yes" class="danger">Remove</button><button type="button" data-act="remove-no">Cancel</button></div></div>
    </li>`).join('');
}

$('ref-list').addEventListener('input', onRefEvent);
$('ref-list').addEventListener('click', onRefEvent);
async function onRefEvent(ev) {
  const li = ev.target.closest('li[data-id]');
  const act = ev.target.dataset.act;
  if (!li || !act) return;
  const ref = refs.list().find((r) => r.id === li.dataset.id);
  if (!ref) return;
  if (ev.type === 'click' && ['vis', 'bykind', 'color', 'opacity'].includes(act)) return;
  if (act === 'vis') ref.visible = ev.target.checked;
  else if (act === 'bykind') ref.byKind = ev.target.checked;
  else if (act === 'color') ref.color = ev.target.value;
  else if (act === 'opacity') ref.opacity = Number(ev.target.value);
  else if (act === 'zoom') {
    const b = refs.bounds(ref.id);
    if (b) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 40, maxZoom: 17 });
    return;
  } else if (act === 'remove') { li.querySelector('[data-confirm]').hidden = false; li.querySelector('[data-act="remove-no"]').focus(); return; } else if (act === 'remove-no') { li.querySelector('[data-confirm]').hidden = true; return; } else if (act === 'remove-yes') {
    refs.remove(ref.id);
    await state.store.deleteRef(ref.id);
    renderRefs();
    message(`Removed reference layer “${ref.name}”.`);
    return;
  }
  refs.applyStyle(ref);
  await state.store.saveRef(ref);
}

$('ref-add-url').addEventListener('click', () => {
  const url = $('ref-url').value.trim();
  if (!url) { message('Paste a GeoJSON or .pmtiles URL first.'); return; }
  let name = url;
  try { name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).slice(-3).join('/')) || url; } catch { message('That is not a valid URL.'); return; }
  addRef({ name, url, type: detectType(url) }).then(() => { $('ref-url').value = ''; });
});
$('ref-add-file').addEventListener('click', () => $('ref-file').click());
$('ref-file').addEventListener('change', async (ev) => {
  for (const file of ev.target.files) {
    const type = detectType(file.name);
    if (type === 'geojson') {
      try {
        const data = JSON.parse(await file.text());
        await addRef({ name: file.name, type, data });
      } catch (e) { message(`${file.name}: ${e.message}`, 10000); }
    } else await addRef({ name: file.name, type, blob: file });
  }
  ev.target.value = '';
});

// ---------------- feature panel ----------------

let formFor = null; // {id, kind} the form was built for

function geomSummary(f) {
  const g = f.geometry;
  if (g.type === 'Point') return formatLatLon(g.coordinates[1], g.coordinates[0]);
  if (g.type === 'LineString') return `${g.coordinates.length} points, ${formatDistance(pathLength(g.coordinates))}`;
  return `${g.coordinates[0].length - 1} corners, edge ${formatDistance(pathLength(g.coordinates[0]))}`;
}

function fieldHtml(fd, v) {
  const id = `ff-${fd.key}`;
  if (fd.type === 'enum') {
    return `<label>${esc(fd.label)} <select id="${id}" data-key="${fd.key}" data-type="enum">${fd.options.map((o) => `<option value="${esc(o)}" ${(v ?? '') === o ? 'selected' : ''}>${o ? esc(o.replace(/_/g, ' ')) : '(not set)'}</option>`).join('')}</select></label>`;
  }
  if (fd.type === 'bool') {
    return `<label class="check"><input type="checkbox" id="${id}" data-key="${fd.key}" data-type="bool" ${v ? 'checked' : ''}> ${esc(fd.label)}</label>`;
  }
  if (fd.type === 'int') {
    return `<label>${esc(fd.label)} <input type="text" inputmode="numeric" id="${id}" data-key="${fd.key}" data-type="int" value="${v ?? ''}" placeholder="${fd.min}–${fd.max}"></label>`;
  }
  return `<label>${esc(fd.label)} <input type="text" id="${id}" data-key="${fd.key}" data-type="text" value="${esc(v ?? '')}" placeholder="${esc(fd.hint || '')}"></label>`;
}

function renderFeaturePanel() {
  const sel = editor.selected;
  const f = editor.primary();
  $('feature-empty').hidden = !!f;
  $('feature-form').hidden = !f;
  if (!f) { formFor = null; renderFeatureList(); return; }
  const p = f.properties;
  const def = KINDS[p.kind];
  if (!formFor || formFor.id !== f.id || formFor.kind !== p.kind) {
    $('f-kind').innerHTML = kindsForGeometry(f.geometry.type).map((k) => `<option value="${k}">${esc(KINDS[k].label)}</option>`).join('');
    $('f-fields').innerHTML = def.fields.map((fd) => fieldHtml(fd, p[fd.key])).join('');
    tagInputs($('f-fields'));
    formFor = { id: f.id, kind: p.kind };
  }
  const setVal = (el, v) => { if (document.activeElement !== el) el.value = v ?? ''; };
  $('f-kind').value = p.kind;
  for (const fd of def.fields) {
    const el = $(`ff-${fd.key}`);
    if (!el || document.activeElement === el) continue;
    if (fd.type === 'bool') el.checked = !!p[fd.key]; else el.value = p[fd.key] ?? '';
  }
  setVal($('f-note'), p.note);
  $('f-confidence').value = p.confidence || '';
  setVal($('f-observer'), p.observer);
  $('f-date').textContent = p.date || '–';
  $('f-traced').textContent = p.traced_on || '–';
  $('f-title').textContent = def.label;
  $('f-geom').textContent = geomSummary(f);
  const isLine = f.geometry.type === 'LineString';
  $('f-split').disabled = !(isLine && editor.selVertex && editor.selVertex.id === f.id && editor.selVertex.path[0] > 0 && editor.selVertex.path[0] < f.geometry.coordinates.length - 1);
  $('f-join').disabled = !(sel.length === 2 && sel.every((id) => editor.get(id)?.geometry.type === 'LineString'));
  $('f-reverse').disabled = !isLine;
  $('f-delete').textContent = editor.selVertex ? 'Delete point' : (sel.length > 1 ? `Delete ${sel.length}` : 'Delete');
  $('f-multi').hidden = sel.length < 2;
  $('f-multi').textContent = sel.length > 1 ? `${sel.length} shapes selected; editing the first. Shift-click to change the selection.` : '';
}

function renderFeatureList() {
  const q = $('list-filter').value.trim().toLowerCase();
  const all = editor.features;
  const items = all.filter((f) => !q || `${f.properties.kind} ${f.properties.note || ''} ${f.properties.name || ''}`.toLowerCase().includes(q));
  $('list-count').textContent = all.length ? `${items.length} of ${all.length} shapes` : 'No shapes in this project yet.';
  $('feature-list').innerHTML = items.slice(0, 500).map((f) => {
    const p = f.properties;
    const label = p.note || p.name || geomSummary(f);
    return `<li><button type="button" data-id="${esc(f.id)}"><span class="sw" style="background:${KIND_COLORS[p.kind]}"></span><span class="txt"><b>${esc(KINDS[p.kind]?.label || p.kind)}</b> ${esc(label)}</span></button></li>`;
  }).join('');
}

$('feature-list').addEventListener('click', (ev) => {
  const b = ev.target.closest('button[data-id]');
  if (b) editor.select([b.dataset.id], { fly: true });
});
$('list-filter').addEventListener('input', renderFeatureList);

function readField(el) {
  const t = el.dataset.type;
  if (t === 'bool') return el.checked || undefined;
  if (t === 'int') {
    const s = el.value.trim();
    if (!s) return undefined;
    const n = Number(s);
    return n;
  }
  return el.value.trim() || undefined;
}

$('feature-form').addEventListener('change', (ev) => {
  const f = editor.primary();
  if (!f) return;
  const el = ev.target;
  let patch;
  if (el.id === 'f-kind') patch = { kind: el.value };
  else if (el.id === 'f-note') patch = { note: el.value.trim() || undefined };
  else if (el.id === 'f-confidence') patch = { confidence: el.value || undefined };
  else if (el.id === 'f-observer') patch = { observer: el.value.trim() || undefined };
  else if (el.dataset.key) patch = { [el.dataset.key]: readField(el) };
  else return;
  const trial = { ...f, properties: { ...f.properties, ...patch } };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete trial.properties[k];
  if (!patch.kind) {
    const errs = validateFeature(trial);
    if (errs.length) { message(errs[0], 8000); renderFeaturePanel(); return; }
  }
  editor.updateProperties(f.id, patch);
});
$('f-note').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); ev.target.blur(); }
});
$('f-split').addEventListener('click', () => editor.splitAtVertex());
$('f-join').addEventListener('click', () => editor.joinSelected());
$('f-reverse').addEventListener('click', () => editor.reverseSelected());
$('f-zoom').addEventListener('click', () => editor.zoomTo(editor.selected.map((id) => editor.get(id))));
$('f-delete').addEventListener('click', () => editor.deleteSelected());

// ---------------- export / import ----------------

function exportObject() {
  return buildExport(editor.features, { name: state.project ? state.project.name : 'Untitled' });
}
function exportText() {
  return JSON.stringify(exportObject(), null, 2) + '\n';
}

$('export-download').addEventListener('click', () => {
  folder.download(fileNameFor(state.project.name), exportText());
  message(`Downloaded ${fileNameFor(state.project.name)} (${editor.features.length} shapes).`);
});
$('export-copy').addEventListener('click', async () => {
  const text = exportText();
  try {
    await navigator.clipboard.writeText(text);
    message(`Copied ${editor.features.length} shapes as JSON (${text.length.toLocaleString()} characters).`);
  } catch {
    showExportText(text);
    message('The browser blocked the clipboard; the JSON is shown below, selected. Press Ctrl/Cmd+C.', 10000);
  }
});
$('export-show').addEventListener('click', () => {
  const ta = $('export-text');
  if (!ta.hidden) { ta.hidden = true; $('export-show').textContent = 'Show JSON'; return; }
  showExportText(exportText());
});
function showExportText(text) {
  const ta = $('export-text');
  ta.value = text;
  ta.hidden = false;
  $('export-show').textContent = 'Hide JSON';
  ta.focus();
  ta.select();
}

function importReport(r) {
  const parts = [`${r.features.length} shape${r.features.length === 1 ? '' : 's'}`];
  if (r.fixed) parts.push(`${r.fixed} filled in with defaults`);
  if (r.skipped.length) parts.push(`${r.skipped.length} skipped (${r.skipped[0].errors[0]})`);
  return parts.join(', ');
}

async function importText(text, { asNew, name }) {
  const r = parseImport(text);
  if (!r.features.length) throw new Error(`No usable shapes found${r.skipped.length ? `: ${r.skipped[0].errors[0]}` : '.'}`);
  if (asNew) {
    await createProject(name || r.name || 'Imported', r.features);
    message(`Opened as new project “${state.project.name}”: ${importReport(r)}.`, 10000);
  } else {
    const have = new Set(editor.features.map((f) => f.id));
    let renamed = 0;
    for (const f of r.features) if (have.has(f.id)) { f.id = newId(); renamed++; }
    editor.addFeatures(r.features, `Import ${r.features.length} shapes`);
    editor.zoomTo(r.features);
    message(`Added ${importReport(r)}${renamed ? `; ${renamed} already here were added again as copies` : ''}. Ctrl/Cmd+Z undoes.`, 10000);
  }
}

$('import-file').addEventListener('click', () => $('import-file-input').click());
$('import-file-input').addEventListener('change', async (ev) => {
  await importFiles([...ev.target.files]);
  ev.target.value = '';
});
async function importFiles(files) {
  for (const file of files) {
    try {
      await importText(await file.text(), { asNew: true, name: file.name.replace(/\.(geo)?json$/i, '') });
    } catch (e) { message(`${file.name}: ${e.message}`, 12000); }
  }
}

$('import-paste').addEventListener('click', () => {
  $('paste-error').hidden = true;
  $('paste-dialog').showModal();
  $('paste-text').focus();
});
async function pasteGo(asNew) {
  try {
    await importText($('paste-text').value, { asNew });
    $('paste-dialog').close();
    $('paste-text').value = '';
  } catch (e) {
    $('paste-error').textContent = e.message;
    $('paste-error').hidden = false;
  }
}
$('paste-add').addEventListener('click', () => pasteGo(false));
$('paste-new').addEventListener('click', () => pasteGo(true));
$('paste-cancel').addEventListener('click', () => $('paste-dialog').close());

// Drop files on the map.
const mapEl = $('map');
mapEl.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
mapEl.addEventListener('drop', (ev) => {
  ev.preventDefault();
  const files = [...ev.dataTransfer.files].filter((f) => /\.(geo)?json$/i.test(f.name));
  if (!files.length) { message('Drop .geojson or .json files to open them. (Reference layers: Layers → Add file.)'); return; }
  importFiles(files);
});

// ---------------- folder (USB) ----------------

async function renderFolder() {
  const box = $('folder-box');
  if (!folder.folderSupported()) {
    box.innerHTML = `<p class="muted small">This browser can't open folders (that needs Chrome or Edge). Use <b>Download</b> to save a file, move it onto the drive, and <b>Open file…</b> to read one back.</p>
      <div class="row"><button type="button" data-f="download">Download .geojson</button></div>`;
    return;
  }
  const h = state.folderHandle;
  if (!h) {
    box.innerHTML = `<p class="muted small">Pick a folder (for example on a USB drive) to save projects there and open them on another computer.</p>
      <div class="row"><button type="button" data-f="pick">Choose folder…</button></div>`;
    return;
  }
  const ok = await folder.hasPermission(h);
  if (!ok) {
    box.innerHTML = `<p class="small">Folder <b>${esc(h.name)}</b> (needs your OK again after a reload).</p>
      <div class="row wrap"><button type="button" data-f="reconnect">Reconnect folder</button><button type="button" data-f="pick">Choose another…</button></div>`;
    return;
  }
  let files = [];
  try { files = await folder.listFolder(h); } catch (e) { message(`Couldn't read the folder: ${e.message}`); }
  const name = fileNameFor(state.project.name);
  box.innerHTML = `<p class="small">Folder <b>${esc(h.name)}</b></p>
    <div class="row wrap"><button type="button" data-f="save">Save “${esc(name)}”</button><button type="button" data-f="refresh">Refresh</button><button type="button" data-f="pick">Choose another…</button></div>
    <ul class="folder-files">${files.length ? files.map((f) => `<li><span title="${esc(f.name)}">${esc(f.name)}</span><span class="muted small" style="flex:none">${new Date(f.modified).toLocaleDateString()}</span><button type="button" data-f="open" data-name="${esc(f.name)}">Open</button></li>`).join('') : '<li class="muted small">No .geojson files here yet.</li>'}</ul>`;
}

$('folder-box').addEventListener('click', async (ev) => {
  const b = ev.target.closest('button[data-f]');
  if (!b) return;
  const act = b.dataset.f;
  try {
    if (act === 'download') $('export-download').click();
    else if (act === 'pick') {
      state.folderHandle = await folder.pickFolder();
      await state.store.setKV('folder', state.folderHandle);
    } else if (act === 'reconnect') {
      if (!(await folder.ensurePermission(state.folderHandle))) message('The browser did not allow access to the folder.');
    } else if (act === 'save') {
      if (!(await folder.ensurePermission(state.folderHandle))) { message('The browser did not allow writing to the folder.'); return; }
      const name = fileNameFor(state.project.name);
      await saveNow();
      await folder.writeToFolder(state.folderHandle, name, exportText());
      message(`Saved ${name} to ${state.folderHandle.name} (${editor.features.length} shapes).`);
    } else if (act === 'open') {
      const text = await folder.readFromFolder(state.folderHandle, b.dataset.name);
      await importText(text, { asNew: true, name: b.dataset.name.replace(/\.(geo)?json$/i, '') });
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    message(`Folder: ${e.message}`, 10000);
  }
  renderFolder();
});

// ---------------- project controls ----------------

$('project-select').addEventListener('change', (ev) => openProject(ev.target.value, { fit: true }));
$('project-name').addEventListener('change', async (ev) => {
  const name = ev.target.value.trim();
  if (!name) { ev.target.value = state.project.name; message('A project needs a name.'); return; }
  const list = await state.store.listProjects();
  if (list.some((p) => p.id !== state.project.id && p.name.toLowerCase() === name.toLowerCase())) {
    ev.target.value = state.project.name;
    message(`There is already a project called “${name}”.`);
    return;
  }
  state.project.name = name;
  await saveNow();
  await refreshProjectSelect();
  renderFolder();
});
$('project-new').addEventListener('click', async () => {
  await createProject('Untitled');
  message(`New project “${state.project.name}”. Rename it under Files → Project.`);
  $('project-name').focus();
  $('project-name').select();
});
function hideDeleteConfirm() { $('project-delete-confirm').hidden = true; $('project-delete-row').hidden = false; }
$('project-delete').addEventListener('click', () => {
  const c = $('project-delete-confirm');
  c.innerHTML = `Delete “${esc(state.project.name)}” and its ${editor.features.length} shapes from this browser? This can't be undone; download a copy first if you may need it.
    <div class="actions"><button type="button" id="pd-yes" class="danger">Delete project</button><button type="button" id="pd-no">Cancel</button></div>`;
  c.hidden = false;
  $('project-delete-row').hidden = true;
  $('pd-no').focus();
  $('pd-no').onclick = hideDeleteConfirm;
  $('pd-yes').onclick = async () => {
    const gone = state.project.name;
    clearTimeout(state.saveTimer);
    state.dirty = false;
    await state.store.deleteProject(state.project.id);
    const list = await state.store.listProjects();
    if (list.length) await openProject(list[0].id, { fit: true });
    else await createProject('Untitled');
    message(`Deleted project “${gone}”.`);
  };
});
$('observer-default').value = LS.get('observer', '');
$('observer-default').addEventListener('change', (ev) => LS.set('observer', ev.target.value.trim()));

// ---------------- panel, tabs, theme, help ----------------

function showTab(name) {
  document.querySelectorAll('.tabs [role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  for (const n of ['feature', 'layers', 'files']) $(`tab-${n}`).hidden = n !== name;
  LS.set('tab', name);
  if (name === 'files') renderFolder();
}
document.querySelectorAll('.tabs [role="tab"]').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
function setPanel(open) {
  document.body.classList.toggle('panel-hidden', !open);
  $('panel-open').hidden = open;
  LS.set('panel', open);
  map.resize();
}
$('panel-collapse').addEventListener('click', () => setPanel(false));
$('panel-open').addEventListener('click', () => setPanel(true));
$('theme').addEventListener('click', () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('trace.theme', t);
});
$('help-btn').addEventListener('click', () => $('help-dialog').showModal());
$('help-close').addEventListener('click', () => $('help-dialog').close());

$('legend').innerHTML = Object.entries(KIND_COLORS).map(([k, c]) => `<span><i class="sw" style="background:${c}"></i>${esc(KINDS[k].label)}</span>`).join('');

$('basemaps').addEventListener('change', (ev) => { if (ev.target.name === 'basemap') setBasemap(ev.target.value); });
$('custom-apply').addEventListener('click', () => {
  const url = $('custom-url').value.trim();
  const err = checkTileUrl(url);
  if (err) { message(err, 10000); return; }
  LS.set('customUrl', url);
  setBasemap('custom');
  message('Using your tile URL.');
});
$('basemap-opacity').value = LS.get('basemapOpacity', 1);
$('basemap-opacity').addEventListener('input', (ev) => {
  const v = Number(ev.target.value);
  LS.set('basemapOpacity', v);
  for (const l of ['basemap', 'basemap-detail']) if (map.getLayer(l)) map.setPaintProperty(l, 'raster-opacity', v);
});
$('show-drawing').addEventListener('change', (ev) => editor.setVisible(ev.target.checked));
$('snap-refs').checked = LS.get('snapRefs', true);
$('snap-refs').addEventListener('change', (ev) => { editor.snapRefs = ev.target.checked; LS.set('snapRefs', ev.target.checked); });

// ---------------- status bar ----------------

let cursorLL = null;
$('coords').addEventListener('click', async () => {
  const ll = cursorLL || map.getCenter();
  const text = formatLatLon(ll.lat, ll.lng);
  try { await navigator.clipboard.writeText(text); message(`Copied ${text}`); } catch { message(`${text} (the browser blocked the clipboard)`); }
});
$('goto').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const r = parseLatLon($('goto-input').value);
  if (!r) { message('Type a position as “lat, lon”, e.g. 38.8977, -77.0365 (or paste a Google Maps link).'); return; }
  map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 16) });
  $('goto-input').blur();
});
function updateView() {
  const c = map.getCenter();
  $('zoom').textContent = `z${map.getZoom().toFixed(1)}`;
  $('gmaps').href = googleMapsUrl(c.lat, c.lng, map.getZoom());
  if (!cursorLL) $('coords').textContent = formatLatLon(c.lat, c.lng, 5);
  LS.set('view', { center: c.toArray(), zoom: map.getZoom() });
}
map.on('moveend', updateView);

// ---------------- keyboard ----------------

document.addEventListener('keydown', (ev) => {
  const t = ev.target;
  const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  if (document.querySelector('dialog[open]')) return;
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && (ev.key === 'z' || ev.key === 'Z')) {
    if (typing) return;
    ev.preventDefault();
    if (ev.shiftKey) editor.redo(); else editor.undo();
    return;
  }
  if (mod && (ev.key === 'y' || ev.key === 'Y')) { if (typing) return; ev.preventDefault(); editor.redo(); return; }
  if (ev.key === 'Escape') { if (typing) { t.blur(); return; } editor.escape(); return; }
  if (typing || mod || ev.altKey) return;
  const k = ev.key.toLowerCase();
  const modes = { v: 'select', p: 'point', l: 'line', a: 'area', m: 'measure' };
  if (modes[k]) { editor.setMode(modes[k]); ev.preventDefault(); return; }
  if (ev.key === 'Enter') { editor.finish(); return; }
  if (ev.key === 'Backspace' && editor.draft.length) { ev.preventDefault(); editor.undo(); return; }
  if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); editor.deleteSelected(); return; }
  if (k === 's') { editor.splitAtVertex(); return; }
  if (k === 'j') { editor.joinSelected(); return; }
  if (k === 'r') { editor.reverseSelected(); return; }
  if (ev.key === '?') { $('help-dialog').showModal(); return; }
  if (k === 'g') { ev.preventDefault(); $('goto-input').focus(); }
});

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => editor.setMode(b.dataset.mode)));
$('undo').addEventListener('click', () => editor.undo());
$('redo').addEventListener('click', () => editor.redo());

// Save before leaving.
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && state.dirty) saveNow(); });
addEventListener('beforeunload', () => { if (state.dirty) saveNow(); });

// ---------------- start ----------------

map.on('load', async () => {
  // Anchor so basemaps go under reference layers and the drawing.
  map.addLayer({ id: 'ref-anchor', type: 'background', paint: { 'background-opacity': 0 } });
  editor = new Editor(map, { defaults: () => ({ observer: LS.get('observer', ''), traced_on: state.basemap === 'custom' ? 'custom' : state.basemap }) });
  editor.snapRefs = LS.get('snapRefs', true);
  refs = new RefLayers(map, editor.firstLayerId);
  editor.refLayerIds = () => refs.layerIds(true);
  setBasemap(state.basemap);

  editor.addEventListener('change', () => { scheduleSave(); renderFeaturePanel(); });
  editor.addEventListener('selection', () => {
    renderFeaturePanel();
    if (editor.selected.length && $('tab-feature').hidden) showTab('feature');
  });
  editor.addEventListener('history', () => {
    $('undo').disabled = !editor.history.canUndo();
    $('redo').disabled = !editor.history.canRedo();
  });
  editor.addEventListener('mode', () => {
    document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === editor.mode)));
    const hints = {
      point: 'Point: click the map to add one.',
      line: 'Line: click to add points; double-click, Enter or click the last point to finish.',
      area: 'Area: click corners; click the first corner or press Enter to close.',
      measure: 'Measure: click points along the way. Esc clears.',
      select: '',
    };
    if (hints[editor.mode]) message(hints[editor.mode]);
  });
  editor.addEventListener('measure', () => {
    const s = editor.measureSummary();
    const box = $('measure-box');
    box.hidden = editor.mode !== 'measure';
    box.innerHTML = s ? `Total <b>${esc(s.totalText)}</b>${s.segText ? `<br><span class="muted">Last leg</span> ${esc(s.segText)}` : ''}` : 'Click points to measure distance and bearing.';
  });
  editor.addEventListener('message', (ev) => message(ev.detail.text));
  editor.addEventListener('created', () => {
    const f = editor.primary();
    if (f) message(`Added a ${KINDS[f.properties.kind].label.toLowerCase()}. Set its type and details in the panel; drag its handles to adjust.`);
  });
  editor.addEventListener('cursor', (ev) => {
    cursorLL = ev.detail.lngLat;
    $('coords').textContent = formatLatLon(cursorLL.lat, cursorLL.lng, 6);
  });
  map.getCanvas().addEventListener('mouseleave', () => { cursorLL = null; updateView(); });

  renderBasemaps();
  showTab(LS.get('tab', 'feature'));
  setPanel(LS.get('panel', true));
  updateView();
  tagInputs();
  new MutationObserver(() => tagInputs()).observe(document.body, { childList: true, subtree: true });

  try {
    await state.store.open();
    if (folder.folderSupported()) state.folderHandle = (await state.store.getKV('folder')) || null;
    const list = await state.store.listProjects();
    const last = LS.get('project', null);
    if (list.length) await openProject(list.some((p) => p.id === last) ? last : list[0].id);
    else await createProject('Untitled');
  } catch (e) {
    message(`This browser won't store projects (${e.message}). Your drawing is lost on reload unless you export it.`, 0);
    state.project = { id: newId(), name: 'Untitled', features: [] };
    editor.load([]);
  }
  window.__trace = { map, editor, store: state.store, exportObject, exportText, importText, state, ready: true };
  document.body.dataset.ready = '1';
});

map.on('error', (e) => {
  // Tile errors (offline, 404 at the edge of coverage) are expected; report others once.
  const msg = e && e.error && e.error.message;
  if (msg && !/tile|Failed to fetch|NetworkError|AJAXError/i.test(msg)) message(`Map: ${msg}`);
});
