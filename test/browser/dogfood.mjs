// Exploratory QA (not part of npm test): editing gestures and panels, with screenshots in test-output/.
import { chromium } from 'playwright';
import { serve } from './serve.js';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const OUT = path.join(root, 'test-output');
const { server, url } = await serve(root);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });
page.on('pageerror', (e) => errors.push(String(e)));
const log = (...a) => console.log(...a);
await page.goto(url + '#16/41.1505/-100.84');
await page.waitForSelector('body[data-ready="1"]');
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 45000 });
const box = await page.locator('#map canvas').boundingBox();
const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
const click = async (fx, fy, opts) => { const [x, y] = at(fx, fy); await page.mouse.click(x, y, opts); await page.waitForTimeout(300); };
const F = () => page.evaluate(() => window.__trace.editor.features);

// Line of 3 points
await page.keyboard.press('l');
await click(0.05, 0.444); await click(0.5, 0.548); await click(0.95, 0.653);
await page.keyboard.press('Enter');
log('after line', (await F()).length);
// Drag middle vertex
let [x, y] = at(0.5, 0.548);
await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y + 30, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(300);
let f = (await F())[0];
log('dragged mid vertex moved:', JSON.stringify(f.geometry.coordinates[1]));
// Insert via midpoint handle between v0 and v1
const mid = await page.evaluate(() => { const c = window.__trace.editor.features[0].geometry.coordinates; const m = window.__trace.map.project([(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2]); return [m.x, m.y]; });
await page.mouse.move(box.x + mid[0], box.y + mid[1]); await page.mouse.down(); await page.mouse.move(box.x + mid[0], box.y + mid[1] - 25, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(300);
log('after insert, vertices:', (await F())[0].geometry.coordinates.length);
// Click vertex 2 then split
const v2 = await page.evaluate(() => { const c = window.__trace.editor.features[0].geometry.coordinates[2]; const m = window.__trace.map.project(c); return [m.x, m.y]; });
await page.mouse.click(box.x + v2[0], box.y + v2[1]); await page.waitForTimeout(300);
log('selVertex', JSON.stringify(await page.evaluate(() => window.__trace.editor.selVertex)), 'split enabled', !(await page.isDisabled('#f-split')));
await page.keyboard.press('s');
log('after split', (await F()).length, 'selected', (await page.evaluate(() => window.__trace.editor.selected.length)));
await page.screenshot({ path: path.join(OUT, 'dog-split.png') });
log('join enabled', !(await page.isDisabled('#f-join')));
await page.keyboard.press('j');
log('after join', (await F()).length, 'coords', (await F())[0].geometry.coordinates.length);
// Area
await page.keyboard.press('a');
await click(0.4, 0.8); await click(0.9, 0.78); await click(0.92, 0.95); await click(0.42, 0.97);
await click(0.4, 0.8); // close on first
log('after area', (await F()).map((q) => q.geometry.type + ':' + q.properties.kind).join(','));
// Undo x2, redo x1
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
log('after 2 undo', (await F()).length);
await page.keyboard.press('Control+Shift+z');
log('after redo', (await F()).length);
// Delete vertex on area (select area, click vertex, Delete)
await page.keyboard.press('Escape');
// Reference layer from the exported file of the unit browser test
const ref = path.join(OUT, 'export.geojson');
if (fs.existsSync(ref)) {
  await page.click('[data-tab="layers"]');
  await page.setInputFiles('#ref-file', ref);
  await page.waitForTimeout(800);
  log('ref list:', await page.textContent('#ref-list'));
  await page.screenshot({ path: path.join(OUT, 'dog-layers.png') });
}
// Files tab
await page.click('[data-tab="files"]');
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(OUT, 'dog-files.png') });
// Delete project inline confirm
await page.click('#project-delete');
log('confirm shown', await page.isVisible('#project-delete-confirm'));
await page.click('#pd-no');
// Help dialog
await page.keyboard.press('?');
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(OUT, 'dog-help.png') });
await page.keyboard.press('Escape');
// Go to
await page.fill('#goto-input', '41.15, -100.85');
await page.press('#goto-input', 'Enter');
await page.waitForTimeout(1500);
log('url', page.url(), 'gmaps', await page.getAttribute('#gmaps', 'href'));
// Basemap switch to topo and VGIN-less custom refusal
await page.click('[data-tab="layers"]');
await page.check('input[name=basemap][value="usgs-topo"]');
await page.waitForTimeout(1500);
await page.check('input[name=basemap][value="custom"]');
await page.fill('#custom-url', 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}');
await page.click('#custom-apply');
log('custom msg', await page.textContent('#message'));
await page.check('input[name=basemap][value="usgs-imagery-only"]');
const noAuto = await page.evaluate(() => [...document.querySelectorAll('input,textarea')].filter((e) => !e.hasAttribute('data-1p-ignore')).length);
log('inputs without autofill guard', noAuto);
log('errors', errors);
await browser.close();
server.close();
