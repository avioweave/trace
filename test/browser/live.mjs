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
await page.goto(`${base}#16/41.1505/-100.84`);
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 45000 });
for (const id of ['vgin-most-recent']) {
  await page.goto(`${base}#16/38.9445/-77.4558`); // Washington Dulles airfield (IAD)
  await page.waitForSelector('body[data-ready="1"]');
  await page.click('[data-tab="layers"]');
  await page.check(`input[name=basemap][value="${id}"]`);
  await page.waitForTimeout(500);
  await page.waitForFunction(() => window.__trace.map.areTilesLoaded(), null, { timeout: 45000 });
  await page.screenshot({ path: 'test-output/live-vgin.png' });
  await page.check('input[name=basemap][value="usgs-imagery-only"]');
}
console.log(JSON.stringify(statuses, null, 1));
console.log('errors', errors);
await browser.close();
