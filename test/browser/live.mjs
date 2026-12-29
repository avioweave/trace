// Live check of the published page (not part of npm test): node test/browser/live.mjs [url]
import { chromium } from 'playwright';

const base = process.argv[2] || 'https://avioweave.github.io/trace/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
const statuses = {};
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => {
  const host = new URL(r.url()).host;
  statuses[`${host} ${r.status()}`] = (statuses[`${host} ${r.status()}`] || 0) + 1;
});

// The spot that started this work: track was hard to see under the old blurry USGS cache.
await page.goto(`${base}#16.06/38.943345/-78.188974`);
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 60000 });
const info = await page.evaluate(() => window.__trace.imagery());
console.log('imagery at the example spot:', JSON.stringify(info));
if (info.id !== 'vgin-most-recent') console.log('WARNING: expected vgin-most-recent (auto best-available) here');
const labelsOn = await page.getAttribute('#q-labels', 'aria-pressed');
const railOn = await page.getAttribute('#q-rail', 'aria-pressed');
console.log('labels on by default:', labelsOn, '| rail on by default:', railOn);
await page.screenshot({ path: 'test-output/live-example-spot.png' });

// Overzoom at the same spot.
await page.evaluate(() => { window.__trace.map.jumpTo({ zoom: 19.5 }); });
await page.waitForTimeout(2000);
console.log('enlargement at z19.5:', JSON.stringify(await page.evaluate(() => window.__trace.imagery())));
await page.screenshot({ path: 'test-output/live-example-spot-overzoom.png' });

// Outside Virginia: "Best available" should fall back to full-resolution NAIP.
await page.goto(`${base}#16/41.1505/-100.84`); // Bailey Yard, North Platte, NE
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 60000 });
console.log('imagery outside Virginia:', JSON.stringify(await page.evaluate(() => window.__trace.imagery())));

// Location parsing: a full Google Maps link via Go to.
await page.goto(base);
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
await page.fill('#goto-input', 'https://www.google.com/maps/@38.9399904,-78.2134339,3571m/data=!3m1!1e3?entry=ttu');
await page.click('#goto button[type="submit"]');
await page.waitForTimeout(500);
const center = await page.evaluate(() => window.__trace.map.getCenter());
console.log('goto parsed center:', JSON.stringify(center));

// Manual VGIN pick for a second spot, for a visual compare with the old behavior.
await page.goto(`${base}#16/38.9445/-77.4558`); // Washington Dulles airfield (IAD)
await page.waitForSelector('body[data-ready="1"]');
await page.click('[data-tab="layers"]');
await page.check('input[name=basemap][value="vgin-most-recent"]');
await page.waitForTimeout(500);
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 60000 });
await page.screenshot({ path: 'test-output/live-vgin.png' });

console.log('response status counts:', JSON.stringify(statuses, null, 1));
console.log('console errors:', errors.filter((e) => !/Failed to load resource: net::ERR_|blocked by CORS policy/.test(e)));
await browser.close();
