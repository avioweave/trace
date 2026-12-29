// Image detail helpers: a tile protocol that sharpens raster tiles (unsharp
// mask) before MapLibre draws them, and the pure filter so it can be tested.
//
// URL form: tracesharp://<amount>/<real tile URL>. MapLibre fills in
// {z}/{x}/{y}/{bbox-epsg-3857} first, so the real URL arrives complete. The
// mask runs once per tile at the server's own resolution, so enlarged
// (overzoomed) views keep the sharper edges.

export const SHARPEN_LEVELS = { off: 0, low: 0.6, medium: 1.2, high: 2 };

// Unsharp mask on RGBA pixels in place: out = src + amount * (src - blur3x3).
export function unsharp(data, width, height, amount) {
  if (!amount) return data;
  const src = new Uint8ClampedArray(data);
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const y0 = y > 0 ? y - 1 : y;
    const y1 = y < height - 1 ? y + 1 : y;
    for (let x = 0; x < width; x++) {
      const x0 = x > 0 ? x - 1 : x;
      const x1 = x < width - 1 ? x + 1 : x;
      const i = y * row + x * 4;
      for (let c = 0; c < 3; c++) {
        const blur = (src[y0 * row + x0 * 4 + c] + src[y0 * row + x * 4 + c] + src[y0 * row + x1 * 4 + c]
          + src[y * row + x0 * 4 + c] + src[i + c] + src[y * row + x1 * 4 + c]
          + src[y1 * row + x0 * 4 + c] + src[y1 * row + x * 4 + c] + src[y1 * row + x1 * 4 + c]) / 9;
        data[i + c] = src[i + c] + amount * (src[i + c] - blur);
      }
    }
  }
  return data;
}

export function sharpenUrl(url, level) {
  const a = SHARPEN_LEVELS[level] || 0;
  return a ? `tracesharp://${a}/${url}` : url;
}

let installed = false;
export function installSharpen(maplibregl) {
  if (installed || typeof OffscreenCanvas === 'undefined') return;
  installed = true;
  maplibregl.addProtocol('tracesharp', async (params, abortController) => {
    const m = /^tracesharp:\/\/([\d.]+)\/(.+)$/.exec(params.url);
    if (!m) throw new Error('bad sharpen URL');
    const res = await fetch(m[2], { signal: abortController.signal, mode: 'cors' });
    if (!res.ok) throw new Error(`AJAXError: ${res.status} tile`);
    const bmp = await createImageBitmap(await res.blob());
    const canvas = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    unsharp(img.data, img.width, img.height, Number(m[1]));
    ctx.putImageData(img, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    return { data: await blob.arrayBuffer() };
  });
}
