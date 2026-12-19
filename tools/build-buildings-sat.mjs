#!/usr/bin/env node
// tools/build-buildings-sat.mjs — buildings from satellite-derived footprints instead of hand-drawn OpenStreetMap ones.
// OSM's Philippine footprints are sparse and rough (3,596 in our box, often drawn across the roadway); the ML datasets
// below cover the same box far more densely and follow the real roofs.
//
// Sources (either one; both are redistributable with attribution):
//   Microsoft Global ML Building Footprints  — CDLA Permissive 2.0 — CSV: latitude,longitude,area_in_meters,confidence,WKT
//     (Philippines tile: https://github.com/microsoft/IdMyPhBuildingFootprints)
//   Google Open Buildings v3                 — CC BY-4.0 or ODbL 1.0 — GeoJSONL, geometry only
//     (https://sites.research.google/open-buildings/)
//
// usage:
//   node tools/build-buildings-sat.mjs --source sources/33b_buildings.csv.gz --conf 0.75
//   node tools/build-buildings-sat.mjs --source sources/philippines.geojsonl.zip --format openbuildings
//   node tools/build-buildings-sat.mjs --source … --merge sources/philippines.geojsonl.zip   # add what the first missed
//
// Writes js/building-geodata.js + js/building-geodata.bin.gz in the same NYB1 format tools/build-osm.mjs writes, so the
// runtime is unchanged. Roof heights are not in the satellite data: they come from the footprint size (see heightFor).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createFrame, canonicalPolygons, packBuildings, buildingModule, signedArea, pointInRing } from './build-osm.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const log = (...a) => console.log('[buildings]', ...a);

// --- args -----------------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const opt = (name, fallback = null) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};
const SOURCE = path.resolve(ROOT, opt('source', 'sources/33b_buildings.csv.gz'));
const MERGE = opt('merge') ? path.resolve(ROOT, opt('merge')) : null;
const FORMAT = opt('format', /\.csv(\.gz)?$/.test(SOURCE) ? 'microsoft' : 'openbuildings');
const MIN_CONF = Number(opt('conf', 0.75));
const MIN_AREA = Number(opt('min-area', 12));
const MAX_AREA = Number(opt('max-area', 20000));
const DEFAULT_YEAR = Number(opt('default-year', 1960));
const OUT_DIR = path.resolve(ROOT, opt('out-dir', 'js'));

// The same frame tools/build-osm.mjs was run with for Gubat (M1), and the same bbox (a little padded, so a footprint
// straddling the edge still makes it in)
const FRAME = { lat: 12.92, lon: 124.1245, bearing: 0 };
const BBOX = [12.905, 124.115, 12.935, 124.15];
const PAD = 0.0015;
const inBox = (lat, lon) => lat >= BBOX[0] - PAD && lat <= BBOX[2] + PAD && lon >= BBOX[1] - PAD && lon <= BBOX[3] + PAD;

const { toWorld } = createFrame(FRAME);

/**
 * Roof height in metres. The satellite datasets carry no height (and no storeys), so it follows the footprint: a
 * lean-to or shed reads as one storey, a house as three, a hall or shop block as four.
 */
function heightFor(area) {
  if (area < 45) return 6; // a lean-to, shed or small hut: one storey and its roof
  if (area < 120) return 10; // a house or a small shop pad
  return 13; // a hall, school block or warehouse
}

// --- read the file as lines (plain, .gz or .zip) --------------------------------------------------------------------
function openLines(file) {
  if (/\.zip$/i.test(file)) {
    const unzip = spawn('unzip', ['-p', file], { stdio: ['ignore', 'pipe', 'inherit'] });
    return readline.createInterface({ input: unzip.stdout, crlfDelay: Infinity });
  }
  if (/\.gz$/i.test(file)) return readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  return readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
}

// --- one record -> a candidate footprint --------------------------------------------------------------------------
const stats = { lines: 0, inBox: 0, skippedConf: 0, skippedArea: 0, invalid: 0, kept: 0 };
const resetStats = () => Object.assign(stats, { lines: 0, inBox: 0, skippedConf: 0, skippedArea: 0, invalid: 0, kept: 0 });
const WKT_PAIR = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;

function addCandidate(ringLatLon, areaM2) {
  const outer = ringLatLon.map(([lon, lat]) => toWorld(lon, lat));
  const canonical = canonicalPolygons([{ outer, holes: [] }]);
  if (!canonical) { stats.invalid++; return null; }
  const area = areaM2 > 0 ? areaM2 : Math.abs(signedArea(canonical[0][0])) * 0.25; // 0.5 m grid -> m²
  if (area < MIN_AREA || area > MAX_AREA) { stats.skippedArea++; return null; }
  stats.kept++;
  return { height: heightFor(area), year: DEFAULT_YEAR >= 1600 && DEFAULT_YEAR <= 2100 ? Math.floor(DEFAULT_YEAR / 10) * 10 : 0, polygons: canonical, area };
}

async function readMicrosoft(file, out) {
  const rl = openLines(file);
  for await (const line of rl) {
    stats.lines++;
    if (stats.lines === 1 && line.startsWith('latitude')) continue;
    const c1 = line.indexOf(',');
    const c2 = line.indexOf(',', c1 + 1);
    const c3 = line.indexOf(',', c2 + 1);
    const c4 = line.indexOf(',', c3 + 1);
    if (c4 < 0) continue;
    const lat = +line.slice(0, c1), lon = +line.slice(c1 + 1, c2), conf = +line.slice(c3 + 1, c4);
    if (!inBox(lat, lon)) continue;
    stats.inBox++;
    if (!(conf >= MIN_CONF)) { stats.skippedConf++; continue; }
    const wkt = line.slice(c4 + 1);
    const ring = [];
    WKT_PAIR.lastIndex = 0;
    let m;
    while ((m = WKT_PAIR.exec(wkt))) ring.push([+m[1], +m[2]]);
    if (ring.length < 4) { stats.invalid++; continue; }
    const b = addCandidate(ring, +line.slice(c2 + 1, c3));
    if (b) out.push(b);
  }
}

async function readOpenBuildings(file, out) {
  const rl = openLines(file);
  for await (const line of rl) {
    stats.lines++;
    if (line.length < 40) continue;
    // cheap reject before parsing 5 GB of JSON
    const m = /"coordinates": ?\[\[\[(-?\d+\.\d+), ?(-?\d+\.\d+)/.exec(line);
    if (!m) continue;
    if (!inBox(+m[2], +m[1])) continue;
    stats.inBox++;
    let geojson;
    try { geojson = JSON.parse(line); } catch { stats.invalid++; continue; }
    const g = geojson.geometry;
    const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map((c) => c[0]) : [];
    for (const ring of rings) {
      const b = addCandidate(ring, 0);
      if (b) out.push(b);
    }
  }
}

// --- gather ---------------------------------------------------------------------------------------------------------
const centroidOf = (b) => {
  const ring = b.polygons[0][0];
  let x = 0, z = 0;
  for (const [px, pz] of ring) { x += px; z += pz; }
  return [(x / ring.length) * 0.5, (z / ring.length) * 0.5];
};
const buildings = [];
if (!fs.existsSync(SOURCE)) {
  console.error(`no such file: ${SOURCE}`);
  process.exit(1);
}
log(`reading ${path.relative(ROOT, SOURCE)} (${FORMAT})`);
const t0 = Date.now();
if (FORMAT === 'microsoft') await readMicrosoft(SOURCE, buildings);
else await readOpenBuildings(SOURCE, buildings);
log(`${stats.lines.toLocaleString('en-US')} rows → ${stats.inBox.toLocaleString('en-US')} in the box → ${buildings.length.toLocaleString('en-US')} footprints in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
log(`  dropped: ${stats.skippedConf} under confidence ${MIN_CONF}, ${stats.skippedArea} outside ${MIN_AREA}–${MAX_AREA} m², ${stats.invalid} not a usable polygon`);

if (MERGE) {
  const before = buildings.length;
  const cells = new Map(); // 8 m grid of centroids already kept, to drop the same building twice
  for (const b of buildings) {
    const [cx, cz] = centroidOf(b);
    const k = `${Math.round(cx / 8)},${Math.round(cz / 8)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(b);
  }
  const added = [];
  log(`merging ${path.relative(ROOT, MERGE)}`);
  resetStats();
  await readOpenBuildings(MERGE, added);
  let kept = 0;
  for (const b of added) {
    const [cx, cz] = centroidOf(b);
    let dup = false;
    for (let ix = Math.round(cx / 8) - 1; ix <= Math.round(cx / 8) + 1 && !dup; ix++) {
      for (let iz = Math.round(cz / 8) - 1; iz <= Math.round(cz / 8) + 1 && !dup; iz++) {
        for (const o of cells.get(`${ix},${iz}`) || []) {
          const [ox, oz] = centroidOf(o);
          if (Math.hypot(cx - ox, cz - oz) < 6) dup = true;
        }
      }
    }
    if (dup) continue;
    const k = `${Math.round(cx / 8)},${Math.round(cz / 8)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(b);
    buildings.push(b);
    kept++;
  }
  log(`  ${added.length.toLocaleString('en-US')} candidates → ${kept.toLocaleString('en-US')} new footprints (${buildings.length - before} added)`);
}

// --- land filter: a footprint must stand on the land ---------------------------------------------------------------
const { GEO } = await import(new URL('../js/gubat-geodata.js', import.meta.url).href);
const landRing = [];
for (let i = 0; i < GEO.manhattan.length; i += 2) landRing.push([GEO.manhattan[i], GEO.manhattan[i + 1]]);
{
  const before = buildings.length;
  // water: the fishponds and ponds. A detection standing in one is a pump house or a false positive on a dike, not a
  // building of the town — it would read as a building floating on the water.
  const waterRings = GEO.water.map(([, flat]) => {
    const ring = [];
    for (let i = 0; i < flat.length; i += 2) ring.push([flat[i], flat[i + 1]]);
    return ring;
  });
  for (let i = buildings.length - 1; i >= 0; i--) {
    const c = centroidOf(buildings[i]);
    if (!pointInRing(c, landRing)) { buildings.splice(i, 1); continue; }
    if (waterRings.some((w) => pointInRing(c, w))) buildings.splice(i, 1);
  }
  const gone = before - buildings.length;
  if (gone) log(`dropped ${gone} footprints off the land or standing in a fishpond`);
}

// Locality order keeps the coordinate deltas (and so the gzip) small: 32 m buckets, then by position
buildings.sort((a, b) => {
  const ac = a.polygons[0][0][0], bc = b.polygons[0][0][0];
  const bx = (ac[0] >> 6) - (bc[0] >> 6) || (ac[1] >> 6) - (bc[1] >> 6);
  return bx || ac[0] - bc[0] || ac[1] - bc[1];
});

// --- write ----------------------------------------------------------------------------------------------------------
const bin = packBuildings(buildings);
const gz = zlib.gzipSync(bin, { level: 9 });
const SOURCES = FORMAT === 'microsoft'
  ? [['Microsoft Global ML Building Footprints (microsoft/IdMyPhBuildingFootprints)', 'CDLA Permissive 2.0']]
  : [['Google Open Buildings v3 (sites.research.google/open-buildings)', 'CC BY-4.0 or ODbL 1.0']];
if (MERGE && FORMAT === 'microsoft') SOURCES.push(['Google Open Buildings v3 (sites.research.google/open-buildings)', 'CC BY-4.0 or ODbL 1.0']);
const header = `// Generated by tools/build-buildings-sat.mjs; do not edit.
// Source snapshot: ${SOURCE.split('/').slice(-2).join('/')} (confidence >= ${MIN_CONF})${MERGE ? ` merged with ${MERGE.split('/').slice(-2).join('/')}` : ''}.
${SOURCES.map(([name, licence]) => `// ${name} — ${licence}`).join('\n')}
// Roof heights are not in the satellite data: they follow the footprint size (see heightFor in the tool).
// ${buildings.length.toLocaleString('en-US')} buildings. Coordinates: 0.5 m; roof heights: 1 m; construction years: decades (0 unknown).
`;
// buildingModule() writes the OSM generator's whole header block: this tool's replaces it, from its first line on
const module_ = buildingModule(buildings.length, 'building-geodata.bin.gz', SOURCES[0][0], SOURCES[0][1])
  .replace(/^(?:\/\/[^\n]*\n)+/, '');
fs.writeFileSync(path.join(OUT_DIR, 'building-geodata.js'), header + module_);
fs.writeFileSync(path.join(OUT_DIR, 'building-geodata.bin.gz'), gz);
// The final footprint set, for the QA overlay (qa/osm-overlay.mjs) to draw exactly what the app renders
fs.mkdirSync(path.join(ROOT, 'qa'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'qa', 'buildings-world.json'), JSON.stringify(buildings.map((b) => b.polygons.flatMap((p) => p[0]).map(([x, z]) => [x * 0.5, z * 0.5]))));
log(`wrote js/building-geodata.js + .bin.gz — ${buildings.length.toLocaleString('en-US')} buildings, ${(gz.length / 1024).toFixed(0)} KB gzip (${(bin.length / 1024).toFixed(0)} KB raw)`);

// --- checks: how many reach the street, and the size mix ------------------------------------------------------------
const cfg = await import(new URL('../js/city-config.js', import.meta.url).href);
let onStreet = 0;
const areas = [];
for (const b of buildings) {
  const c = centroidOf(b);
  areas.push(b.area);
  if (cfg.roadClearance(c[0], c[1]) < 0) onStreet++;
}
areas.sort((p, q) => p - q);
log(`checks: ${onStreet} footprints with their centre on a roadway (the app pulls those back off the street at load)`);
log(`  footprint area: median ${areas[areas.length >> 1] | 0} m², mean ${(areas.reduce((t, a) => t + a, 0) / areas.length) | 0} m², largest ${areas[areas.length - 1] | 0} m²`);
