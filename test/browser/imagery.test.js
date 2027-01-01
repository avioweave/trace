// Browser test for the sharpest-imagery basemap, overzoom, overlays and the
// collapsible panel, at the spot that started this work (track hard to see
// under the old blurry USGS cache; VGIN's 1-foot imagery fixes that).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { serve } from './serve.js';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const OUT = path.join(root, 'test-output');
const VIEW = '#16.06/38.943345/-78.188974';

test('sharpest imagery, overzoom, overlays, collapsible panel', { timeout: 120000 }, async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, url } = await serve(root);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const vgin = [];
    const rail = [];
    const labels = [];
    page.on('response', (r) => {
      if (/vginmaps\.vdem\.virginia\.gov/.test(r.url())) vgin.push({ status: r.status(), url: r.url() });
      if (/openrailwaymap\.org/.test(r.url())) rail.push({ status: r.status(), url: r.url() });
      if (/carto\.nationalmap\.gov/.test(r.url())) labels.push({ status: r.status(), url: r.url() });
    });

    await page.goto(url + VIEW);
    await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
    await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1200);

    // --- sharpest basemap for the example spot ---
    let info = await page.evaluate(() => window.__trace.imagery());
    assert.equal(info.id, 'vgin-most-recent', 'VGIN latest is chosen inside Virginia');
    assert.ok(vgin.length > 0, 'VGIN tiles were requested');
    assert.deepEqual(vgin.filter((t) => t.status !== 200), [], 'every VGIN response is 200');
    await page.screenshot({ path: path.join(OUT, 'imagery-z16.png') });

    // --- overlays on by default: labels, rail ---
    assert.equal(await page.getAttribute('#q-labels', 'aria-pressed'), 'true', 'labels on by default');
    assert.equal(await page.getAttribute('#q-rail', 'aria-pressed'), 'true', 'rail on by default (Lewis\'s call)');
    assert.ok(labels.length > 0, 'place-label tiles were requested');
    assert.ok(rail.length > 0, 'OpenRailwayMap tiles were requested (attribution shown in the control)');
    assert.match(await page.textContent('.maplibregl-ctrl-attrib'), /OpenRailwayMap/);

    // toggling removes the layers (no more new tile requests expected; the layer itself is gone)
    await page.click('#q-rail');
    assert.equal(await page.evaluate(() => !!window.__trace.map.getLayer('rail')), true, 'layer stays (just hidden)');
    assert.equal(await page.evaluate(() => window.__trace.map.getLayoutProperty('rail', 'visibility')), 'none');
    await page.click('#q-rail');
    assert.equal(await page.evaluate(() => window.__trace.map.getLayoutProperty('rail', 'visibility')), 'visible');

    // --- overzoom: nothing above VGIN's level 19 cache is requested ---
    vgin.length = 0;
    await page.evaluate(() => { window.__trace.map.jumpTo({ zoom: 19.5 }); });
    await page.waitForTimeout(2500);
    info = await page.evaluate(() => window.__trace.imagery());
    assert.ok(info.enlargement > 1, 'the view enlarges VGIN past its native zoom');
    for (const t of vgin) assert.doesNotMatch(t.url, /\/tile\/(2[0-9]|1\d{2})\//, `no tile above level 19: ${t.url}`);
    assert.deepEqual(vgin.filter((t) => t.status !== 200 && t.status !== 404), [], 'VGIN responses are 200 (or 404 past the cache, which we never ask for)');

    // --- labels opacity slider actually changes the rendered opacity ---
    // Regression: a past version applied the slider as ['*', LABEL_OPACITY, v],
    // nesting a "zoom" interpolate inside another expression; MapLibre rejects
    // that paint value silently, so the slider had no visible effect at all.
    const before = await page.evaluate(() => window.__trace.map.getPaintProperty('labels-roads', 'raster-opacity'));
    await page.click('[data-tab="layers"]');
    await page.fill('#ov-labels-op', '0.3');
    await page.dispatchEvent('#ov-labels-op', 'input');
    await page.waitForTimeout(200);
    const after = await page.evaluate(() => window.__trace.map.getPaintProperty('labels-roads', 'raster-opacity'));
    assert.notDeepEqual(after, before, 'moving the labels-opacity slider changes the layer paint property');
    assert.equal(after[0], 'interpolate', 'still a valid top-level interpolate, not rejected by MapLibre');

    // --- collapsible panel ---
    const widthBefore = await page.evaluate(() => document.getElementById('map').getBoundingClientRect().width);
    await page.click('#panel-collapse');
    await page.waitForTimeout(300);
    const widthAfter = await page.evaluate(() => document.getElementById('map').getBoundingClientRect().width);
    assert.ok(widthAfter > widthBefore, 'the map takes the full width once the panel is hidden');
    assert.equal(await page.evaluate(() => document.body.classList.contains('panel-hidden')), true);
    await page.click('#panel-open');

    assert.deepEqual(errors.filter((e) => !/Failed to load resource: net::ERR_|blocked by CORS policy/.test(e)), [], 'no console errors from our own code');
  } finally {
    await browser.close();
    server.close();
  }
});
