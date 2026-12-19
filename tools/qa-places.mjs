#!/usr/bin/env node
// tools/qa-places.mjs — asks the Places API (New) for the town's real places, one call per keyword, and maps what comes
// back into our world frame: the market, the church, the schools, the barangay hall, the pharmacy. That tells us what to
// place and where, so the town's assets land on the right spots with the right names.
//
// Supported by a Maps Demo Key (100 requests a day — this uses about fifteen). Reference use only: the Places terms
// forbid caching or redistributing the content, so nothing here ships; it informs hand-authored assets.
//
// usage:
//   node tools/qa-places.mjs [--force]     # --force re-runs even if the cached answers are fresh
//
// Output: private/gubat-refs/places.json and a printed list.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_DIR = path.join(ROOT, '..', '..', 'private', 'gubat-refs');
const OUT = path.join(OUT_DIR, 'places.json');

// What a Gubat townsman would point at, in the words they would use
const QUERIES = [
  'public market', 'church', 'Catholic church', 'school', 'high school', 'elementary school', 'college',
  'barangay hall', 'municipal hall', 'hospital', 'pharmacy', 'police station', 'fire station', 'post office',
  'bus terminal', 'jeepney terminal', 'bank', 'hardware store', 'sari-sari store', 'gas station', 'restaurant',
  'resort', 'beach resort', 'cemetery'
];

// world metres -> lat/lon (the generators' frame, inverted), and back
const LAT0 = 12.92, LON0 = 124.1245;
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (LAT0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toLatLng = (x, z) => [LAT0 - z / KY, LON0 + x / KX];
const toWorld = (lat, lng) => [(lng - LON0) * KX, -(lat - LAT0) * KY];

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
const cached = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;
if (!KEY || (cached && !process.argv.includes('--force'))) {
  if (cached) {
    console.log(`[places] cached answers are in ${path.relative(ROOT, OUT)} (${cached.length} places) — pass --force to re-run`);
    print(cached);
    process.exit(0);
  }
  console.error('No key. Put it at ~/.config/gubat-interactive-map-proj/google.key (or export GOOGLE_MAPS_KEY).');
  process.exit(1);
}
if (/[^\x20-\x7E]/.test(KEY) || !/^AIza[0-9A-Za-z_-]{30,}$/.test(KEY)) {
  console.error(`That key does not look whole (${KEY.length} chars${/[^\x20-\x7E]/.test(KEY) ? ', with a non-ASCII character in it' : ''}).`);
  console.error('A Google API key is 39 ASCII characters starting with AIza. This looks like the masked copy from the console');
  console.error('(shown with a middle ellipsis): open Credentials → the key → Show key → Copy, then paste it whole.');
  process.exit(1);
}

// The town box as a location bias: the poblacion out to the shore and the northern subdivision
const low = toLatLng(-2000, 3000), high = toLatLng(2200, -3200);
const BOUNDS = { low: { latitude: Math.min(low[0], high[0]), longitude: Math.min(low[1], high[1]) }, high: { latitude: Math.max(low[0], high[0]), longitude: Math.max(low[1], high[1]) } };

const seen = new Map();
let calls = 0, refused = null;

for (const query of QUERIES) {
  calls++;
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': KEY,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.location,places.types,places.primaryType,places.formattedAddress,places.rating'
    },
    body: JSON.stringify({ textQuery: `${query} in Gubat, Sorsogon`, maxResultCount: 20, locationBias: { rectangle: BOUNDS }, languageCode: 'en' })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    refused = body.error?.message || `HTTP ${res.status}`;
    console.error(`[places] stopped at "${query}": ${refused}`);
    break;
  }
  let kept = 0;
  for (const p of body.places || []) {
    if (!p.location || seen.has(p.id)) continue;
    const [x, z] = toWorld(p.location.latitude, p.location.longitude);
    if (Math.abs(x) > 2600 || Math.abs(z) > 3400) continue; // keep it in the town
    seen.set(p.id, {
      name: p.displayName?.text || '', query, primary: p.primaryType || '', types: p.types || [],
      lat: p.location.latitude, lng: p.location.longitude, x: Math.round(x), z: Math.round(z),
      address: p.formattedAddress || '', rating: p.rating ?? null, id: p.id
    });
    kept++;
  }
  console.log(`[places]   ${query.padEnd(20)} ${String(kept).padStart(2)} new  (${seen.size} places in all)`);
  await new Promise((r) => setTimeout(r, 70));
}

const places = [...seen.values()].sort((a, b) => (a.primary || a.query).localeCompare(b.primary || b.query) || a.name.localeCompare(b.name));
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(places, null, 1));
console.log(`\n[places] ${places.length} places from ${calls} calls → private/gubat-refs/places.json`);
if (refused) console.log(`[places] Google refused the later calls: ${refused}`);
console.log('');
print(places);

function print(list) {
  let last = '';
  for (const p of list) {
    const group = p.primary || p.query;
    if (group !== last) { console.log(`  ${group}`); last = group; }
    console.log(`    ${p.name.slice(0, 40).padEnd(40)} world ${String(p.x).padStart(6)},${String(p.z).padStart(6)}  ${p.address || ''}`);
  }
}
