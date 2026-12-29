import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('../..', import.meta.url).pathname);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('no native alert/confirm/prompt dialogs in page code', () => {
  for (const f of fs.readdirSync(path.join(root, 'src'))) {
    const src = read(`src/${f}`);
    assert.doesNotMatch(src, /\b(alert|confirm|prompt)\s*\(/, f);
  }
});

test('no Google tiles, no telemetry', () => {
  const all = ['index.html', ...fs.readdirSync(path.join(root, 'src')).map((f) => `src/${f}`)].map(read).join('\n');
  assert.doesNotMatch(all, /https?:\/\/[^'"\s]*(google|gstatic)[^'"\s]*[^$]\{[xyz]\}/i);
  assert.doesNotMatch(all, /google-analytics|gtag\(|plausible|sendBeacon/i);
});

test('page assets exist (brand icons, vendored libraries with licenses)', () => {
  const html = read('index.html');
  for (const m of html.matchAll(/(?:href|src)="([^"#:]+)"/g)) {
    assert.ok(fs.existsSync(path.join(root, m[1])), `missing ${m[1]}`);
  }
  for (const f of ['brand/favicon.ico', 'brand/favicon-32.png', 'brand/apple-touch-icon.png', 'vendor/maplibre-gl/LICENSE.txt', 'vendor/pmtiles/LICENSE']) {
    assert.ok(fs.existsSync(path.join(root, f)), f);
  }
  assert.match(html, /href="https:\/\/avioweave\.github\.io\/"/);
});
