// Folder access (e.g. a shared USB drive) with the File System Access API
// (Chrome, Edge). Other browsers fall back to download + file picker.

export function folderSupported() {
  return typeof globalThis.showDirectoryPicker === 'function';
}

export async function pickFolder() {
  return globalThis.showDirectoryPicker({ id: 'avioweave-trace', mode: 'readwrite' });
}

// Ask for (or confirm) read/write permission. Must run from a click.
export async function ensurePermission(handle) {
  const opts = { mode: 'readwrite' };
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return (await handle.requestPermission(opts)) === 'granted';
}

export async function hasPermission(handle) {
  try {
    return (await handle.queryPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}

// [{name, size, modified}] for *.geojson / *.json files, newest first.
export async function listFolder(handle) {
  const out = [];
  for await (const [name, h] of handle.entries()) {
    if (h.kind !== 'file' || !/\.(geo)?json$/i.test(name)) continue;
    const f = await h.getFile();
    out.push({ name, size: f.size, modified: f.lastModified });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

export async function readFromFolder(handle, name) {
  const fh = await handle.getFileHandle(name);
  return (await fh.getFile()).text();
}

export async function writeToFolder(handle, name, text) {
  const fh = await handle.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(text);
  await w.close();
}

export function download(name, text, type = 'application/geo+json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
