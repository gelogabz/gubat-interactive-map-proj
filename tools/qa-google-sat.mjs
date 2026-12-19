#!/usr/bin/env node
// tools/qa-google-sat.mjs — writes a local page that shows Google's satellite imagery for Gubat with OUR geometry drawn
// on top, so a human can compare the port against what Google sees. Uses only what a Maps Demo Key supports (Maps
// JavaScript API map rendering + the Data layer), a couple of map loads.
//
// The page is written into the workspace's private/ folder (never the repo, never deployed) because it embeds the key.
//
// usage:
//   node tools/qa-google-sat.mjs                 # writes private/gubat-refs/google-sat.html
//   node tools/qa-google-sat.mjs --no-buildings  # skip the 4.5k footprint outlines (smaller file)
//
// Then serve the WORKSPACE root and open it:
//   cd /Users/gelo/web-projects && python3 -m http.server 8901
//   open http://localhost:8901/private/gubat-refs/google-sat.html
//
// Reference use only: Google's terms forbid tracing or deriving data from Maps content and forbid caching it. Look, judge,
// tell me what is off — the corrections stay hand-authored, and nothing here ships.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = path.join(ROOT, '..', '..', 'private', 'gubat-refs');
const argv = process.argv.slice(2);
const WITH_BUILDINGS = !argv.includes('--no-buildings');

// Dev keys live outside the repo. The project's own folder is looked up first; the legacy `slop-gubat` one is kept so
// keys already on disk keep working.
const KEY_DIRS = ['.config/gubat-interactive-map-proj', '.config/slop-gubat'];
const readKey = (file, env) => {
  if (process.env[env]) return process.env[env].trim();
  for (const dir of KEY_DIRS) {
    try { return fs.readFileSync(path.join(os.homedir(), dir, file), 'utf8').trim(); } catch { /* next */ }
  }
  return null;
};
const KEY = readKey('google.key', 'GOOGLE_MAPS_KEY');
if (!KEY) {
  console.error('No key. Put it at ~/.config/gubat-interactive-map-proj/google.key (or export GOOGLE_MAPS_KEY).');
  process.exit(1);
}
if (/[^\x20-\x7E]/.test(KEY) || !/^AIza[0-9A-Za-z_-]{30,}$/.test(KEY)) {
  console.error(`That key does not look whole (${KEY.length} chars${/[^\x20-\x7E]/.test(KEY) ? ', with a non-ASCII character in it' : ''}).`);
  console.error('A Google API key is 39 ASCII characters starting with AIza. This looks like the masked copy from the console');
  console.error('(shown with a middle ellipsis): open Credentials → the key → Show key → Copy, then paste it whole.');
  console.error('Written the page anyway — it will only render Google\'s map once the key is right.');
}

// The world frame (identical to the generators), inverted: world metres -> lat/lon
const LAT0 = 12.92, LON0 = 124.1245;
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (LAT0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toLatLng = (x, z) => [LAT0 - z / KY, LON0 + x / KX];
const ringLatLng = (ring, close = true) => {
  const out = ring.map(([x, z]) => toLatLng(x, z));
  if (close && out.length) out.push(out[0]);
  return out;
};

const cfg = await import(new URL('../js/city-config.js', import.meta.url).href);
const { GEO } = await import(new URL('../js/gubat-geodata.js', import.meta.url).href);

const features = [];
const feat = (kind, name, ring, close) => features.push({
  type: 'Feature', properties: { kind, name: name || '' },
  geometry: { type: 'Polygon', coordinates: [ringLatLng(ring, close).map(([lat, lng]) => [lng, lat])] }
});
const line = (kind, name, pts) => features.push({
  type: 'Feature', properties: { kind, name: name || '' },
  geometry: { type: 'LineString', coordinates: pts.map(([x, z]) => { const [lat, lng] = toLatLng(x, z); return [lng, lat]; }) }
});

for (const r of cfg.ROADS) if (r.pts.length > 1) line('road', r.name, r.pts.map((p) => [p.x, p.z]));
for (const b of cfg.BLOCKS) feat('block', '', b.poly.map((p) => [p.x, p.z]));
for (const [name, flat] of GEO.water) {
  const ring = [];
  for (let i = 0; i < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
  feat('water', name, ring);
}
for (const name of Object.keys(GEO.landmarks)) {
  const site = GEO.landmarks[name];
  if (!site.ring) continue;
  const ring = [];
  for (let i = 0; i < site.ring.length; i += 2) ring.push([site.ring[i], site.ring[i + 1]]);
  feat('landmark', name, ring);
}
const gapFile = path.join(ROOT, 'qa/road-gaps-world.json');
if (fs.existsSync(gapFile)) for (const run of JSON.parse(fs.readFileSync(gapFile, 'utf8'))) line('gap', '', run);
if (WITH_BUILDINGS) {
  const bFile = path.join(ROOT, 'qa/buildings-world.json');
  if (fs.existsSync(bFile)) for (const poly of JSON.parse(fs.readFileSync(bFile, 'utf8'))) feat('building', '', poly);
}

const centre = toLatLng(0, 0);
const geojson = { type: 'FeatureCollection', features };
const styles = {
  road: { strokeColor: '#ff2d55', strokeWeight: 2.5, strokeOpacity: 0.95, fillOpacity: 0 },
  gap: { strokeColor: '#ff00ff', strokeWeight: 2.5, strokeOpacity: 0.95, fillOpacity: 0 },
  block: { strokeColor: '#00e5ff', strokeWeight: 0.8, strokeOpacity: 0.7, fillOpacity: 0 },
  water: { strokeColor: '#00e5ff', strokeWeight: 0.8, strokeOpacity: 0.5, fillColor: '#00e5ff', fillOpacity: 0.15 },
  landmark: { strokeColor: '#ffd60a', strokeWeight: 1.6, strokeOpacity: 0.9, fillColor: '#ffd60a', fillOpacity: 0.08 },
  building: { strokeColor: '#ffffff', strokeWeight: 0.6, strokeOpacity: 0.55, fillOpacity: 0 }
};

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Gubat Interactive Map — our geometry on Google's imagery</title>
<style>
  html, body { margin: 0; height: 100%; background: #0b0f14; font: 600 13px -apple-system, sans-serif; }
  #map { position: absolute; inset: 0; }
  #panel { position: absolute; left: 12px; top: 12px; z-index: 5; padding: 12px 14px; border-radius: 10px;
    background: rgba(8,12,16,0.9); color: #e8eef5; line-height: 1.75; max-width: 340px; }
  #panel b { font-size: 14px; }
  #panel label { display: block; cursor: pointer; }
  #panel span.sw { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 7px; vertical-align: -1px; }
  #panel .note { margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.15); font-weight: 500;
    color: #b9c6d6; line-height: 1.5; }
  #credit { position: absolute; right: 8px; bottom: 6px; z-index: 5; color: #cfd8e3; background: rgba(8,12,16,0.75);
    padding: 3px 7px; border-radius: 5px; font-weight: 500; font-size: 11px; }
</style></head>
<body>
<div id="map"></div>
<div id="panel">
  <b>Gubat Interactive Map on Google's imagery</b><br>
  ${features.length.toLocaleString('en-US')} of our features over Google satellite.<br>
  <label><input type="checkbox" data-kind="road" checked> <span class="sw" style="background:#ff2d55"></span>our roads</label>
  <label><input type="checkbox" data-kind="gap"> <span class="sw" style="background:#ff00ff"></span>imagery says road, we have none</label>
  <label><input type="checkbox" data-kind="block" checked> <span class="sw" style="background:#00e5ff"></span>sidewalk blocks &amp; water</label>
  <label><input type="checkbox" data-kind="landmark" checked> <span class="sw" style="background:#ffd60a"></span>landmarks (schools, park, hospital)</label>
  <label><input type="checkbox" data-kind="building" checked> <span class="sw" style="background:#fff"></span>our building footprints${WITH_BUILDINGS ? '' : ' (not included)'}</label>
  <div class="note">Reference only — Google's terms forbid tracing or deriving data from Maps content. Tell me what sits
  wrong and I'll fix our own data by hand.</div>
</div>
<div id="credit">Imagery © Google · our geometry © OpenStreetMap / Microsoft / Google Open Buildings</div>
<script>
  const FEATURES = ${JSON.stringify(geojson)};
  const STYLES = ${JSON.stringify(styles)};
  const on = { road: true, gap: false, block: true, water: true, landmark: true, building: ${WITH_BUILDINGS} };
  function styleFor(f) {
    const kind = f.getProperty('kind');
    const shown = kind === 'water' ? on.block : on[kind];
    return Object.assign({ visible: !!shown, clickable: false }, STYLES[kind] || {});
  }
  function init() {
    const map = new google.maps.Map(document.getElementById('map'), {
      center: { lat: ${centre[0].toFixed(6)}, lng: ${centre[1].toFixed(6)} },
      zoom: 16, mapTypeId: 'hybrid', mapTypeControl: true, fullscreenControl: true, streetViewControl: false, tilt: 0
    });
    map.data.addGeoJson(FEATURES);
    map.data.setStyle(styleFor);
    for (const box of document.querySelectorAll('#panel input')) {
      box.addEventListener('change', () => { on[box.dataset.kind] = box.checked; map.data.setStyle(styleFor); });
    }
    window.__map = map;
  }
  window.init = init;
</script>
<script async src="https://maps.googleapis.com/maps/api/js?key=${KEY}&v=weekly&callback=init&loading=async"></script>
</body></html>
`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const file = path.join(OUT_DIR, 'google-sat.html');
fs.writeFileSync(file, html);
console.log(`[qa] wrote ${file} (${(html.length / 1024).toFixed(0)} KB, ${features.length.toLocaleString('en-US')} features)`);
console.log(`[qa] open it:\n  cd /Users/gelo/web-projects && python3 -m http.server 8901\n  open http://localhost:8901/private/gubat-refs/google-sat.html`);
