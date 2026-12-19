#!/usr/bin/env node
// tools/qa-road-diff.mjs — where does OpenStreetMap have no street but the imagery does?
//
// Compares our roads (js/gubat-geodata.js, from OSM) with the Microsoft ML Road Detections for the same box: roads
// mined from Bing imagery, released under ODbL 1.0 (https://github.com/microsoft/RoadDetections). The region file is a
// TSV of `<Alpha-3>\t<geojson of a road>`, one row per road, with a WidthMeters property.
//
// usage:
//   node tools/qa-road-diff.mjs                      # reads sources/Southeastern_Asia.zip (PHL rows in our box)
//   node tools/qa-road-diff.mjs --near 20 --report 200
//
// Writes qa/road-gaps-world.json (the stretches with no street of ours within `--near` metres) for qa/osm-overlay.mjs
// to draw, and prints where the biggest clusters are so a resident can check them on the ground.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const SOURCE = path.resolve(ROOT, opt('source', 'sources/Southeastern_Asia.zip'));
const COUNTRY = opt('country', 'PHL');
const NEAR = Number(opt('near', 20)); // metres: a mined road farther than this from any of ours is a gap
const REPORT = Number(opt('report', 60)); // how many clusters to print

// The world frame (identical to tools/build-osm.mjs / build-buildings-sat.mjs)
const LAT0 = 12.92, LON0 = 124.1245;
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (LAT0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toWorld = ([lon, lat]) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
const BOX = { minX: -1300, maxX: 1300, minZ: -2100, maxZ: 2100 };

const { ROADS } = await import(new URL('../js/city-config.js', import.meta.url).href);

// --- our roads, in a 32 m grid -------------------------------------------------------------------------------------
const CELL = 32;
const ours = new Map();
let ourLength = 0;
for (const r of ROADS) {
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const a = r.pts[i], b = r.pts[i + 1];
    ourLength += Math.hypot(b.x - a.x, b.z - a.z);
    const seg = [a.x, a.z, b.x, b.z];
    for (let ix = Math.floor(Math.min(a.x, b.x) / CELL); ix <= Math.floor(Math.max(a.x, b.x) / CELL); ix++) {
      for (let iz = Math.floor(Math.min(a.z, b.z) / CELL); iz <= Math.floor(Math.max(a.z, b.z) / CELL); iz++) {
        const k = `${ix},${iz}`;
        if (!ours.has(k)) ours.set(k, []);
        ours.get(k).push(seg);
      }
    }
  }
}
const distToOurs = (x, z) => {
  let best = Infinity;
  const c = 2; // 2 cells each way: 160 m
  for (let ix = Math.floor(x / CELL) - c; ix <= Math.floor(x / CELL) + c; ix++) {
    for (let iz = Math.floor(z / CELL) - c; iz <= Math.floor(z / CELL) + c; iz++) {
      for (const [ax, az, bx, bz] of ours.get(`${ix},${iz}`) || []) {
        const dx = bx - ax, dz = bz - az;
        const L2 = dx * dx + dz * dz || 1e-9;
        let t = ((x - ax) * dx + (z - az) * dz) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
        if (d < best) best = d;
      }
    }
  }
  return best;
};

// --- stream the mined roads -----------------------------------------------------------------------------------------
if (!fs.existsSync(SOURCE)) {
  console.error(`no such file: ${SOURCE}\nDownload the region zip from https://github.com/microsoft/RoadDetections`);
  process.exit(1);
}
const unzip = spawn('unzip', ['-p', SOURCE], { stdio: ['ignore', 'pipe', 'inherit'] });
const rl = readline.createInterface({ input: unzip.stdout, crlfDelay: Infinity });

const mined = []; // world polylines in our box
let rows = 0, inCountry = 0, inBox = 0, minedLength = 0;
for await (const line of rl) {
  rows++;
  if (!line.startsWith(`${COUNTRY}\t`)) continue;
  inCountry++;
  const tab = line.indexOf('\t');
  const geojson = line.slice(tab + 1);
  const m = /\[(-?\d+\.\d+), ?(-?\d+\.\d+)/.exec(geojson);
  if (!m) continue;
  const first = [Number(m[1]), Number(m[2])];
  const [fx, fz] = toWorld(first);
  if (fx < BOX.minX || fx > BOX.maxX || fz < BOX.minZ || fz > BOX.maxZ) continue;
  inBox++;
  let parsed;
  try { parsed = JSON.parse(geojson); } catch { continue; }
  const g = parsed.geometry || parsed;
  const line2 = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
  for (const part of line2) {
    const pts = part.map(toWorld);
    let len = 0;
    for (let i = 0; i + 1 < pts.length; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (len < 8) continue;
    mined.push({ pts, width: Number(parsed.properties?.WidthMeters ?? g.properties?.WidthMeters ?? 0), len });
    minedLength += len;
  }
}
console.log(`[roads] ${rows.toLocaleString('en-US')} rows → ${inCountry.toLocaleString('en-US')} ${COUNTRY} → ${inBox.toLocaleString('en-US')} in our box → ${mined.length.toLocaleString('en-US')} mined roads, ${(minedLength / 1000).toFixed(1)} km`);
console.log(`[roads] our roads: ${(ourLength / 1000).toFixed(1)} km (${ROADS.length} polylines), within ${NEAR} m of which the mined ones are not gaps`);

// --- gaps: mined stretches with nothing of ours near -----------------------------------------------------------------
const GAP_STEP = 10;
const gaps = [];
let gapLength = 0;
const histogram = new Array(6).fill(0); // <10, <20, <40, <80, <160, beyond
for (const road of mined) {
  let run = null;
  for (let i = 0; i + 1 < road.pts.length; i++) {
    const [ax, az] = road.pts[i], [bx, bz] = road.pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az) || 1e-9;
    const steps = Math.max(1, Math.round(len / GAP_STEP));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      // the mined polyline may run well past our box: only the part inside it is ours to judge
      if (x < BOX.minX || x > BOX.maxX || z < BOX.minZ || z > BOX.maxZ) { run = null; continue; }
      const d = distToOurs(x, z);
      histogram[d < 10 ? 0 : d < 20 ? 1 : d < 40 ? 2 : d < 80 ? 3 : d < 160 ? 4 : 5]++;
      if (d > NEAR) {
        if (!run) run = [[x, z]];
        else run.push([x, z]);
      } else if (run) {
        if (run.length > 1) { gaps.push(run); gapLength += run.reduce((t2, p, i2) => (i2 ? t2 + Math.hypot(p[0] - run[i2 - 1][0], p[1] - run[i2 - 1][1]) : 0), 0); }
        run = null;
      }
    }
  }
  if (run && run.length > 1) { gaps.push(run); gapLength += run.length * GAP_STEP; }
}
console.log(`[roads] distance from a mined road to our nearest: <10 m ${histogram[0]}, 10–20 ${histogram[1]}, 20–40 ${histogram[2]}, 40–80 ${histogram[3]}, 80–160 ${histogram[4]}, beyond ${histogram[5]}`);
console.log(`[roads] ${gaps.length} gap stretches, ${(gapLength / 1000).toFixed(2)} km with no street of ours within ${NEAR} m`);

// Where the gaps cluster (200 m cells), to check on the ground
const clusters = new Map();
for (const run of gaps) {
  for (const [x, z] of run) {
    const k = `${Math.round(x / 200)},${Math.round(z / 200)}`;
    if (!clusters.has(k)) clusters.set(k, { x: 0, z: 0, n: 0, len: 0 });
    const c = clusters.get(k);
    c.x += x; c.z += z; c.n++;
    c.len += GAP_STEP;
  }
}
const top = [...clusters.values()].sort((a, b) => b.len - a.len).slice(0, REPORT);
const cfg = await import(new URL('../js/city-config.js', import.meta.url).href);
console.log(`\nbiggest gap clusters (200 m cells) — check these on the ground:`);
for (const c of top) {
  const x = Math.round(c.x / c.n), z = Math.round(c.z / c.n);
  const roads = cfg.nearestRoads(x, z, 200).filter((r) => r.road.name).slice(0, 2).map((r) => r.road.name);
  console.log(`  ${String(Math.round(c.len)).padStart(5)} m  at world ${String(x).padStart(6)},${String(z).padStart(6)}  ${roads.length ? `near ${roads.join(' / ')}` : '(no named street nearby)'}`);
}

fs.mkdirSync(path.join(ROOT, 'qa'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'qa/road-gaps-world.json'), JSON.stringify(gaps.map((run) => run.map(([x, z]) => [Math.round(x), Math.round(z)]))));
console.log(`\n[roads] wrote qa/road-gaps-world.json — qa/osm-overlay.mjs draws it in magenta`);
