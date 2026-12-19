#!/usr/bin/env node
// tools/ref-streetview.mjs — the one-off reference pass: fetch street-level images for the places we model in Gubat, so a
// human (or an agent that can look at pictures) can compare them against what the port draws and adjust it. Dev tool
// only: nothing here ships, no key ever enters the repo, the images land in the workspace's private/ folder.
//
// usage:
//   node tools/ref-streetview.mjs --list                       # show the probes (no key needed)
//   node tools/ref-streetview.mjs --provider mapillary [--limit 40]
//   node tools/ref-streetview.mjs --provider google [--limit 40]
//   node tools/ref-streetview.mjs --provider google --probe 12 --heading 90
//
// keys (never in this repo):
//   GOOGLE_MAPS_KEY     Street View Static API key (the project must have Billing enabled)
//   MAPILLARY_TOKEN     Mapillary client access token (free)
// or put them in ~/.config/gubat-interactive-map-proj/google.key / mapillary.key
//
// Images: © the respective provider (Google Street View / Mapillary contributors). Reference use only — do not
// redistribute them or derive geometry from them automatically.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, '..', '..', 'private', 'gubat-refs'); // the workspace's private/ — outside every repo

// --- args ------------------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : (argv.includes(`--${name}`) ? true : fallback);
};
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 22).join('\n'));
  process.exit(0);
}
const provider = String(arg('provider', 'mapillary'));
const limit = Number(arg('limit', 40));
const onlyProbe = arg('probe', null);
const heading = Number(arg('heading', NaN));

// --- the world frame (same one tools/build-osm.mjs and city-config.js use) -------------------------------------------
const LAT0 = 12.92, LON0 = 124.1245;
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (LAT0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toLatLon = (x, z) => [LAT0 - z / KY, LON0 + x / KX];

const cfg = await import(new URL('../js/city-config.js', import.meta.url).href);
const { GEO } = await import(new URL('../js/gubat-geodata.js', import.meta.url).href);

// --- the probes: what we model and want to check against the real place ---------------------------------------------
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const probes = [];

// 1. Landmarks: the schools, hospital, college, park, cemeteries (they need real assets, not just a footprint)
for (const [name, site] of Object.entries(GEO.landmarks)) {
  probes.push({ kind: 'landmark', name, x: site.x, z: site.z, note: `${Math.round(site.w)} × ${Math.round(site.d)} m` });
}
// 2. The teleport spots, which sit on named streets
for (const [key, spot] of Object.entries(cfg.TELEPORT_LOCATIONS)) {
  const near = cfg.nearestRoads(spot.x, spot.z, 60).filter((r) => r.road.name);
  probes.push({ kind: 'street', name: `${key}${near.length ? ' · ' + near[0].road.name : ''}`, x: spot.x, z: spot.z });
}
// 3. The main named roads inside the town, every ~250 m along the way (their width, frontage, kerbs, tree cover)
const IN_TOWN = (x, z) => Math.abs(x) < 1300 && Math.abs(z) < 2100;
for (const name of [...new Set(cfg.ROADS.filter((r) => r.name).map((r) => r.name))]) {
  const road = cfg.ROADS.filter((r) => r.name === name).reduce((a, b) => (b.pts.length > a.pts.length ? b : a));
  if (road.pts.length < 2) continue;
  let along = 0, next = 125, k = 0;
  for (let i = 0; i + 1 < road.pts.length; i++) {
    const a = road.pts[i], b = road.pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-9;
    while (next <= along + len) {
      const t = (next - along) / len;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      if (IN_TOWN(x, z)) probes.push({ kind: 'road', name: `${name} #${++k}`, x, z });
      next += 250;
    }
    along += len;
  }
}
// 4. The shore, to compare the beachfront with what we draw
for (let i = 0; i < cfg.MANHATTAN_COASTLINE.length; i += 30) {
  const p = cfg.MANHATTAN_COASTLINE[i];
  if (Math.abs(p.z) < 2100) probes.push({ kind: 'shore', name: `shore point ${i}`, x: p.x - 12, z: p.z });
}

const chosen = onlyProbe !== null ? [probes[Number(onlyProbe)]].filter(Boolean) : probes.slice(0, limit);
if (argv.includes('--list')) {
  console.log(`${probes.length} probes available; showing ${chosen.length}\n`);
  console.log('  #  kind      place                                            lat, lon                    our x, z');
  chosen.forEach((p, i) => {
    const [lat, lon] = toLatLon(p.x, p.z);
    const label = p.name.length > 46 ? `${p.name.slice(0, 43)}…` : p.name;
    console.log(`  ${String(i).padStart(3)}  ${p.kind.padEnd(9)} ${label.padEnd(46)} ${lat.toFixed(6)}, ${lon.toFixed(6)}   ${Math.round(p.x)}, ${Math.round(p.z)}`);
  });
  process.exit(0);
}

// --- keys -----------------------------------------------------------------------------------------------------------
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
const key = provider === 'google' ? readKey('google.key', 'GOOGLE_MAPS_KEY') : readKey('mapillary.key', 'MAPILLARY_TOKEN');
if (!key) {  console.error(`\nNo ${provider} key. Either:`);
  console.error(`  export ${provider === 'google' ? 'GOOGLE_MAPS_KEY' : 'MAPILLARY_TOKEN'}=…`);
  console.error(`  mkdir -p ~/.config/gubat-interactive-map-proj && printf '%s' '…' > ~/.config/gubat-interactive-map-proj/${provider === 'google' ? 'google' : 'mapillary'}.key && chmod 600 ~/.config/gubat-interactive-map-proj/${provider === 'google' ? 'google' : 'mapillary'}.key`);
  if (provider === 'google') console.error('\n(Street View Static needs Billing enabled on the Cloud project, and the "Street View Static API" switched on.)');
  process.exit(1);
}
if (provider === 'google' && (/[^\x20-\x7E]/.test(key) || !/^AIza[0-9A-Za-z_-]{30,}$/.test(key))) {
  console.error(`\nThat key does not look whole (${key.length} chars${/[^\x20-\x7E]/.test(key) ? ', with a non-ASCII character in it' : ''}).`);
  console.error('A Google API key is 39 ASCII characters starting with AIza. This looks like the masked copy from the console');
  console.error('(shown with a middle ellipsis): open Credentials → the key → Show key → Copy, then paste it whole.');
  process.exit(1);
}

// --- fetch ----------------------------------------------------------------------------------------------------------
fs.mkdirSync(OUT, { recursive: true });
const manifestPath = path.join(OUT, `manifest-${provider}.json`);
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : [];

async function probeGoogle(p) {
  const [lat, lon] = toLatLon(p.x, p.z);
  const at = `${lat.toFixed(6)},${lon.toFixed(6)}`;
  const meta = await (await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?location=${at}&key=${key}`)).json();
  if (meta.status !== 'OK') return { ok: false, reason: `${meta.status}${meta.error_message ? ': ' + meta.error_message : ''}` };
  const h = Number.isFinite(heading) ? heading : Math.round((Math.atan2(p.x, -p.z) * 180) / Math.PI);
  const url = `https://maps.googleapis.com/maps/api/streetview?size=640x640&fov=90&pitch=0&location=${at}&heading=${h}&key=${key}`;
  const res = await fetch(url);
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
  const file = path.join(OUT, `${slug(p.name)}.jpg`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return { ok: true, file, lat, lon, heading: h, captured: meta.date || null };
}

async function probeMapillary(p) {
  const [lat, lon] = toLatLon(p.x, p.z);
  const fields = 'id,computed_geometry,geometry,compass_angle,captured_at,thumb_1024_url,is_pano,width,height';
  const q = `https://graph.mapillary.com/images?access_token=${key}&fields=${fields}&lat=${lat.toFixed(6)}&lng=${lon.toFixed(6)}&radius=50&limit=1`;
  const body = await (await fetch(q)).json();
  const hit = body?.data?.[0];
  if (!hit) return { ok: false, reason: 'no imagery within 50 m' };
  const img = await fetch(hit.thumb_1024_url);
  if (!img.ok) return { ok: false, reason: `thumb HTTP ${img.status}` };
  const file = path.join(OUT, `${slug(p.name)}.jpg`);
  fs.writeFileSync(file, Buffer.from(await img.arrayBuffer()));
  return { ok: true, file, lat, lon, heading: hit.compass_angle ?? null, captured: hit.captured_at ? new Date(hit.captured_at).toISOString().slice(0, 10) : null, imageId: hit.id };
}

let saved = 0, missed = [];
for (const [i, p] of chosen.entries()) {
  const r = provider === 'google' ? await probeGoogle(p) : await probeMapillary(p);
  if (r.ok) {
    saved++;
    manifest.push({ probe: i, kind: p.kind, name: p.name, note: p.note || '', world: [Math.round(p.x), Math.round(p.z)], lat: r.lat, lon: r.lon, heading: r.heading, captured: r.captured, file: path.basename(r.file) });
    console.log(`ok    ${String(i).padStart(3)} ${p.kind.padEnd(9)} ${p.name}${r.captured ? `  (${r.captured})` : ''}`);
  } else {
    missed.push(`${p.name}: ${r.reason}`);
    console.log(`miss  ${String(i).padStart(3)} ${p.kind.padEnd(9)} ${p.name}  — ${r.reason}`);
  }
  await new Promise((r) => setTimeout(r, provider === 'google' ? 120 : 60));
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
console.log(`\n${saved}/${chosen.length} images → ${OUT}`);
console.log(`manifest → ${manifestPath}`);
if (missed.length) console.log(`no imagery: ${missed.length} (${missed.slice(0, 4).join('; ')}${missed.length > 4 ? ' …' : ''})`);
