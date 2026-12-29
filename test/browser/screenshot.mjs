// Makes the README screenshot (docs/screenshot.jpg; docs/screenshot-720.jpg is a 720 px copy): a few shapes traced over
// Bailey Yard, North Platte, Nebraska (USGS NAIP, public domain; no homes in view).
// Usage: node test/browser/screenshot.mjs [dark|light]
import { chromium } from 'playwright';
import { serve } from './serve.js';
import path from 'node:path';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const theme = process.argv[2] || 'dark';
const { server, url } = await serve(root);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await ctx.addInitScript(() => localStorage.setItem('trace.observer', JSON.stringify('Observer')));
await page.goto(url + '#16/41.1505/-100.84');
await page.waitForSelector('body[data-ready="1"]');
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 45000 });
const box = await page.locator('#map canvas').boundingBox();
// Screen coordinates of the full 1440x900 page.
const click = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(250); };
const line = async (pts, key = 'l') => {
  await page.keyboard.press(key);
  for (const [x, y] of pts) await click(x, y);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
};
// Main line
await line([[30, 404], [560, 496], [1100, 590]]);
await page.fill('#ff-tracks', '1'); await page.press('#ff-tracks', 'Tab');
await page.selectOption('#ff-usage', 'active');
await page.fill('#f-note', 'Main line'); await page.press('#f-note', 'Tab');
await page.selectOption('#f-confidence', 'high');
// Dirt road
await page.keyboard.press('Escape');
await line([[1110, 205], [870, 365], [700, 478]]);
await page.selectOption('#f-kind', 'road');
await page.selectOption('#ff-road_class', 'service');
await page.selectOption('#f-confidence', 'medium');
// Yard polygon over the classification tracks
await page.keyboard.press('Escape');
await line([[470, 650], [1100, 690], [1060, 845], [470, 815]], 'a');
await page.fill('#ff-name', 'Classification tracks'); await page.press('#ff-name', 'Tab');
await page.fill('#f-note', 'Many parallel tracks, cars parked'); await page.press('#f-note', 'Tab');
// A note point
await page.keyboard.press('Escape');
await page.keyboard.press('p');
await click(868, 466);
await page.fill('#f-note', 'Check: building or loading dock?'); await page.press('#f-note', 'Tab');
await page.selectOption('#f-confidence', 'low');
// Select the main line for the panel
await page.keyboard.press('Escape');
await click(300, 451);
await page.mouse.move(760, 300);
await page.waitForTimeout(800);
const out = path.join(root, 'docs', theme === 'dark' ? 'screenshot.jpg' : 'screenshot-light.jpg');
await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
console.log(out, box.width, box.height, await page.evaluate(() => window.__trace.editor.features.length));
await browser.close();
server.close();
