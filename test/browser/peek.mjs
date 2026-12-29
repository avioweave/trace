// Exploratory: open the page and screenshot it. Usage: node test/browser/peek.mjs [hash] [out.png]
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
await page.goto(url + (process.argv[2] || ''));
await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
await page.waitForTimeout(4000);
await page.screenshot({ path: process.argv[3] || 'test-output/peek.png' });
console.log('errors', errors);
await browser.close();
server.close();
