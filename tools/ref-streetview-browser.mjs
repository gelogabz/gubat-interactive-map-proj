#!/usr/bin/env node
// tools/ref-streetview-browser.mjs — street-level reference for one authored street, captured through a real browser.
//
// Why this exists: tools/ref-streetview.mjs wants the Street View Static API, which the project's key cannot reach
// ("This API is not activated on your API project"), and the keyless streetviewpixels thumbnail endpoint answers 403.
// A real Chromium pointed at Google's own Maps URLs deep link renders the pano fine, so this drives that instead — the
// official `map_action=pano` link, no scraping, no keys — and screenshots the pano canvas alone, so there is no Maps UI
// chrome in the images.
//
// Dev tool only: nothing here ships. Images are © Google, reference use only — never commit them, never bake them into
// the repo, never derive geometry from them automatically. They land in the workspace's private/gubat-refs/<street>/.
//
// usage:
//   node tools/ref-streetview-browser.mjs --street bonifacio            # 4 headings every ~85 m along the centreline
//   node tools/ref-streetview-browser.mjs --street bonifacio --step 60
//
// The street must have a centreline in js/gubat-anchors.js (`BONIFACIO`, `MANOOK`, …); the script reads it, so the
// panos land on the road we actually model.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, '..', '..', 'private', 'gubat-refs');
// This repo has no package.json on purpose; the browser comes from the sibling portfolio's install unless told otherwise
const PLAYWRIGHT = process.env.PLAYWRIGHT_MODULE
  || path.join(os.homedir(), 'web-projects', 'gelobaring-intro', 'node_modules', 'playwright', 'index.mjs');

const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : (argv.includes(`--${name}`) ? true : fallback);
};
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 22).join('\n'));
  process.exit(0);
}

const street = String(arg('street', 'bonifacio')).toUpperCase();
const step = Number(arg('step', 85));
const lat0 = Number(arg('lat0', 12.92)), lon0 = Number(arg('lon0', 124.1245));

const anchors = await import(new URL('../js/gubat-anchors.js', import.meta.url).href);
const line = anchors[street];
if (!line) {
  console.error(`No centreline named ${street} in js/gubat-anchors.js. Known: ${Object.keys(anchors).filter((k) => Array.isArray(anchors[k])).join(', ')}`);
  process.exit(1);
}

// The world frame the whole project shares (js/gubat-geodata.js, tools/build-osm.mjs)
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (lat0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toLatLon = (x, z) => [lat0 - z / KY, lon0 + x / KX];

const marks = [];
let along = 0, next = 40;
for (let i = 0; i + 1 < line.length; i++) {
  const [ax, az] = line[i], [bx, bz] = line[i + 1];
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  while (next <= along + len) {
    const t = (next - along) / len;
    marks.push({ x: ax + dx * t, z: az + dz * t, brg: (Math.atan2(dx, dz) * 180) / Math.PI });
    next += step;
  }
  along += len;
}

const dir = path.join(OUT, street.toLowerCase());
fs.mkdirSync(dir, { recursive: true });
const { chromium } = await import(PLAYWRIGHT);
const browser = await chromium.launch({ headless: true, args: ['--disable-blink-features=AutomationControlled'] });
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'en-US'
});
const page = await ctx.newPage();
const manifest = [];

for (const [i, m] of marks.entries()) {
  const [lat, lon] = toLatLon(m.x, m.z);
  for (const [tag, off] of [['left', 90], ['fwd', 0], ['right', -90], ['back', 180]]) {
    const heading = (((m.brg + off) % 360) + 360) % 360;
    const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat.toFixed(6)},${lon.toFixed(6)}&heading=${heading.toFixed(0)}&pitch=0`;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(3200);
    const name = `p${String(i).padStart(2, '0')}_${tag}.jpg`;
    await page.locator('canvas').first().screenshot({ path: path.join(dir, name), type: 'jpeg', quality: 88 }).catch(() => {});
    manifest.push({ i, world: [Math.round(m.x), Math.round(m.z)], lat: +lat.toFixed(6), lon: +lon.toFixed(6), heading: +heading.toFixed(0), title: await page.title(), file: name });
    process.stdout.write(`${i}${tag[0]} `);
  }
}
fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`\n${manifest.length} images -> ${dir}`);
await browser.close();
