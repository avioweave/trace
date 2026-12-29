// Headless browser test: draw a line and a point with real mouse clicks, set
// their properties, export, re-import as a new project and compare; check
// snapping, undo/redo, measure, persistence across reload, tile loading and
// console errors. Needs network access for the USGS tiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { serve } from './serve.js';
import { validateCollection } from '../../src/schema.js';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const OUT = path.join(root, 'test-output');
// Bailey Yard, North Platte, Nebraska (rail yard, no homes in view).
const VIEW = '#16/41.1505/-100.84';

test('draw, edit, export, re-import, reload', { timeout: 150000 }, async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, url } = await serve(root);
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url });
    const page = await context.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const tiles = [];
    page.on('response', (r) => {
      if (/nationalmap\.gov/.test(r.url())) tiles.push({ status: r.status(), url: r.url() });
    });

    await page.goto(url + VIEW);
    await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
    await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 90000 });

    const box = await page.locator('#map canvas').boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const click = async (fx, fy) => { const [x, y] = at(fx, fy); await page.mouse.click(x, y); await page.waitForTimeout(350); };

    // --- line ---
    await page.keyboard.press('l');
    await page.waitForFunction(() => window.__trace.editor.mode === 'line');
    await click(0.05, 0.444);
    await click(0.5, 0.548);
    await click(0.95, 0.653);
    await page.keyboard.press('Enter');
    let fs1 = await page.evaluate(() => window.__trace.editor.features);
    assert.equal(fs1.length, 1);
    assert.equal(fs1[0].geometry.type, 'LineString');
    assert.equal(fs1[0].geometry.coordinates.length, 3);
    assert.equal(fs1[0].properties.kind, 'track');
    assert.equal(fs1[0].properties.usage, 'unknown');
    assert.equal(fs1[0].properties.traced_on, 'usgs-naip');

    // Properties via the panel.
    await page.fill('#ff-tracks', '2');
    await page.press('#ff-tracks', 'Tab');
    await page.selectOption('#ff-usage', 'active');
    await page.fill('#f-note', 'Main line, two tracks');
    await page.press('#f-note', 'Tab');
    await page.selectOption('#f-confidence', 'high');
    await page.fill('#f-observer', 'Test Observer');
    await page.press('#f-observer', 'Tab');
    const p1 = await page.evaluate(() => window.__trace.editor.features[0].properties);
    assert.equal(p1.tracks, 2);
    assert.equal(p1.usage, 'active');
    assert.equal(p1.note, 'Main line, two tracks');
    assert.equal(p1.confidence, 'high');
    assert.equal(p1.observer, 'Test Observer');

    // Undo / redo the last property change from the map.
    await page.mouse.move(...at(0.9, 0.9));
    await page.locator('#map canvas').focus();
    await page.keyboard.press('Control+z');
    assert.equal(await page.evaluate(() => window.__trace.editor.features[0].properties.observer), undefined);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await page.evaluate(() => window.__trace.editor.features[0].properties.observer), 'Test Observer');

    // --- point snapped onto the line's first vertex ---
    await page.keyboard.press('Escape');
    await page.keyboard.press('p');
    await page.waitForFunction(() => window.__trace.editor.mode === 'point');
    const [sx, sy] = at(0.05, 0.444);
    await page.mouse.move(sx + 4, sy + 3);
    await page.mouse.click(sx + 4, sy + 3);
    await page.waitForTimeout(300);
    fs1 = await page.evaluate(() => window.__trace.editor.features);
    assert.equal(fs1.length, 2);
    assert.deepEqual(fs1[1].geometry.coordinates, fs1[0].geometry.coordinates[0], 'point snapped to the vertex');
    await page.selectOption('#f-kind', 'switch');
    await page.selectOption('#ff-hand', 'left');
    const p2 = await page.evaluate(() => window.__trace.editor.features[1].properties);
    assert.equal(p2.kind, 'switch');
    assert.equal(p2.hand, 'left');

    // --- measure ---
    await page.keyboard.press('m');
    await click(0.2, 0.7);
    await click(0.6, 0.7);
    assert.match(await page.textContent('#measure-box'), /Total .*m/);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.screenshot({ path: path.join(OUT, 'drawn.png') });

    // --- export: Copy JSON ---
    await page.click('[data-tab="files"]');
    await page.click('#export-copy');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    const exported = JSON.parse(text);
    assert.equal(exported.avioweave_trace, 1);
    assert.equal(exported.features.length, 2);
    assert.deepEqual(validateCollection(exported), []);
    fs.writeFileSync(path.join(OUT, 'export.geojson'), text);

    // --- re-import as a new project via Paste JSON ---
    await page.click('#import-paste');
    await page.fill('#paste-text', text);
    await page.click('#paste-new');
    await page.waitForFunction(() => window.__trace.state.project.name !== 'Untitled');
    const reimported = await page.evaluate(() => window.__trace.exportObject());
    assert.deepEqual(reimported.features, exported.features, 're-imported features are identical');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#project-select option').length), 2);

    // --- persistence across reload ---
    await page.waitForFunction(() => !window.__trace.state.dirty);
    await page.reload();
    await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
    const afterReload = await page.evaluate(() => window.__trace.exportObject());
    assert.deepEqual(afterReload.features, exported.features, 'project survives a reload (IndexedDB)');

    // --- view in the URL hash ---
    assert.match(page.url(), /#\d+(\.\d+)?\/41\.15\d*\/-100\.8[34]\d*/);

    // --- tiles and console ---
    const ok = tiles.filter((t) => t.status === 200);
    assert.ok(ok.length >= 4, `basemap tiles loaded: ${ok.length}`);
    assert.ok(ok.some((t) => /USGSNAIPImagery/.test(t.url)), 'auto picks full-resolution NAIP at z16, outside Virginia');
    const bad = tiles.filter((t) => t.status !== 200);
    // A live third-party government service (NAIP, TNM) can occasionally drop a request
    // under network strain; tolerate a few, not a systemic failure.
    assert.ok(bad.length <= Math.max(1, Math.ceil(tiles.length * 0.15)), `too many failed tiles: ${JSON.stringify(bad)}`);
    // Third-party tile/overlay fetches can drop transiently (sandboxed network, a slow
    // government service); the app already tolerates this (map.on('error') filters the
    // same pattern). A real bug in our own code throws a pageerror or logs something else.
    const real = errors.filter((e) => !/Failed to load resource: net::ERR_|blocked by CORS policy/.test(e));
    assert.deepEqual(real, [], 'no console errors from our own code');
  } finally {
    await browser.close();
    server.close();
  }
});
