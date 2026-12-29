// Exploratory: add a local PMTiles file as a reference layer. Usage: node test/browser/pmtiles-peek.mjs file.pmtiles
import { chromium } from 'playwright';
import { serve } from './serve.js';
import path from 'node:path';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const { server, url } = await serve(root);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
await page.waitForSelector('body[data-ready="1"]');
await page.evaluate(() => { window.__errs = []; window.__trace.map.on('error', (e) => window.__errs.push(String(e.error && e.error.message))); });
await page.click('[data-tab="layers"]');
await page.setInputFiles('#ref-file', process.argv[2]);
await page.waitForTimeout(5000);
console.log(await page.textContent('#message'));
console.log(page.url());
console.log('map errors', await page.evaluate(() => window.__errs.slice(0, 5)));
console.log('layers', await page.evaluate(() => window.__trace.map.getStyle().layers.map((l) => l.id).join(',')));
await page.screenshot({ path: path.join(root, 'test-output', 'pmtiles.png') });
// Reload: the file layer comes back from IndexedDB.
await page.reload();
await page.waitForSelector('body[data-ready="1"]');
await page.waitForTimeout(3000);
console.log('after reload layers:', await page.evaluate(() => document.querySelectorAll('#ref-list li[data-id]').length));
console.log('errors', errors);
await browser.close();
server.close();
