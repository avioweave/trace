// IndexedDB storage: named projects, reference layers (URL or file blob) and
// small key/value settings such as a remembered folder handle. Everything
// stays in this browser. Pass a different `indexedDB` (fake-indexeddb) in tests.

const DB_NAME = 'avioweave-trace';
const DB_VERSION = 1;

function req(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

export class Store {
  constructor(idb = globalThis.indexedDB, name = DB_NAME) {
    this.idb = idb;
    this.name = name;
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;
    if (!this.idb) throw new Error('IndexedDB is not available in this browser.');
    const r = this.idb.open(this.name, DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('refs')) {
        const s = db.createObjectStore('refs', { keyPath: 'id' });
        s.createIndex('project', 'projectId');
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    this.db = await req(r);
    return this.db;
  }

  close() {
    if (this.db) this.db.close();
    this.db = null;
  }

  async _tx(stores, mode, fn) {
    const db = await this.open();
    const tx = db.transaction(stores, mode);
    const out = await fn(tx);
    await done(tx);
    return out;
  }

  // Project: {id, name, created, updated, features: [...], view?: {center, zoom}}
  async saveProject(p) {
    const rec = { ...p, updated: new Date().toISOString() };
    if (!rec.created) rec.created = rec.updated;
    await this._tx(['projects'], 'readwrite', (tx) => req(tx.objectStore('projects').put(rec)));
    return rec;
  }

  getProject(id) {
    return this._tx(['projects'], 'readonly', (tx) => req(tx.objectStore('projects').get(id)));
  }

  // Lightweight list sorted by name: [{id, name, updated, count}]
  async listProjects() {
    const all = await this._tx(['projects'], 'readonly', (tx) => req(tx.objectStore('projects').getAll()));
    return all
      .map((p) => ({ id: p.id, name: p.name, updated: p.updated, count: (p.features || []).length }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async deleteProject(id) {
    const refs = await this.listRefs(id);
    await this._tx(['projects', 'refs'], 'readwrite', (tx) => {
      tx.objectStore('projects').delete(id);
      for (const r of refs) tx.objectStore('refs').delete(r.id);
    });
  }

  // Reference layer: {id, projectId, name, type: 'geojson'|'pmtiles', url?, blob?, data?, visible, color, opacity}
  saveRef(r) {
    return this._tx(['refs'], 'readwrite', (tx) => req(tx.objectStore('refs').put(r)));
  }

  listRefs(projectId) {
    return this._tx(['refs'], 'readonly', (tx) => req(tx.objectStore('refs').index('project').getAll(projectId)));
  }

  deleteRef(id) {
    return this._tx(['refs'], 'readwrite', (tx) => req(tx.objectStore('refs').delete(id)));
  }

  getKV(key) {
    return this._tx(['kv'], 'readonly', (tx) => req(tx.objectStore('kv').get(key)));
  }

  setKV(key, value) {
    return this._tx(['kv'], 'readwrite', (tx) => req(tx.objectStore('kv').put(value, key)));
  }
}

// A project name that isn't taken yet: "Untitled", "Untitled 2", ...
export function uniqueName(base, taken) {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!lower.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

// File name for a project export.
export function fileNameFor(name) {
  const safe = String(name || 'trace').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'trace';
  return `${safe}.geojson`;
}
