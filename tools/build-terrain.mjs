// tools/build-terrain.mjs — SRTM 30 m elevation → js/terrain-geodata.js + .bin.gz
//
// Two height grids over the same source, both in the world frame (x east, z south, 1 unit = 1 m):
//
//   NEAR  the land ring and its margin, 40 m cells — the ground the town sits in (hills 3–5 km inland)
//   FAR   a 60 km square around the town, 400 m cells — the horizon: the ridges and Mount Bulusan, 17 km away
//
// Source: SRTM 1 arc-second (NASA/NGA, **public domain**, USGS asks for the credit) served as 1° HGT squares by
// Mapzen's Terrain Tiles on AWS Open Data (`elevation-tiles-prod/skadi`, no key). Tiles are cached in
// `sources/terrain/` (gitignored). Copernicus DEM GLO-30 is the better surface (it is a DSM: buildings and canopy
// included) but comes as a COG per degree square, which needs a TIFF reader; SRTM needs `gunzip` and a typed array.
//
//   node tools/build-terrain.mjs            # uses cached tiles, downloads what is missing
//   node tools/build-terrain.mjs --force    # re-download every tile
//
// Heights are metres above sea level, quantized to 1 m (Bulusan is 1,517 m, so int16 is ample).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = path.join(ROOT, 'sources/terrain');
const OUT_JS = path.join(ROOT, 'js/terrain-geodata.js');
const OUT_BIN = path.join(ROOT, 'js/terrain-geodata.bin.gz');
const log = (...a) => console.log('[terrain]', ...a);
const FORCE = process.argv.includes('--force');

// The frame, mirroring tools/build-osm.mjs createFrame (bearing 0, so the inverse is exact)
const FRAME = { lat: 12.92, lon: 124.1245, bearing: 0 };
const A = 6378137.0, E2 = 6.69437999014e-3;
const PHI = (FRAME.lat * Math.PI) / 180, SIN = Math.sin(PHI);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * SIN * SIN)) * Math.cos(PHI);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * SIN * SIN, 1.5));
const toLatLon = (x, z) => [FRAME.lat - z / KY, FRAME.lon + x / KX];

// The two grids: [cell, half-size in metres] — NEAR covers the land ring (x −5,600..2,584, z −3,786..5,090) + margin
const NEAR = { cell: 40, minX: -6200, maxX: 3200, minZ: -4400, maxZ: 5700 };
const FAR = { cell: 400, minX: -30000, maxX: 30000, minZ: -30000, maxZ: 30000 };

const SRTM = 3601; // 1° at 1 arc-second: 3601 × 3601 samples
const NO_DATA = -32768;

const tileName = (lat, lon) => `N${String(lat).padStart(2, '0')}E${String(lon).padStart(3, '0')}`;

async function loadTile(lat, lon) {
  const name = tileName(lat, lon);
  const file = path.join(CACHE, `${name}.hgt.gz`);
  if (FORCE || !fs.existsSync(file)) {
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/skadi/${name.slice(0, 3)}/${name}.hgt.gz`;
    log(`  fetching ${name} …`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: ${res.status} ${res.statusText}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const hgt = zlib.gunzipSync(fs.readFileSync(file));
  if (hgt.length !== SRTM * SRTM * 2) throw new Error(`${name}: expected ${SRTM * SRTM * 2} bytes, got ${hgt.length}`);
  return { name, lat, lon, hgt };
}

// Every 1° square the two grids touch
const squares = new Map();
for (const grid of [NEAR, FAR]) {
  for (const corner of [[grid.minX, grid.minZ], [grid.maxX, grid.maxZ], [grid.minX, grid.maxZ], [grid.maxX, grid.minZ]]) {
    const [lat, lon] = toLatLon(...corner);
    for (const la of [Math.floor(lat), Math.ceil(lat)]) for (const lo of [Math.floor(lon), Math.ceil(lon)]) {
      squares.set(`${la},${lo}`, [la, lo]);
    }
  }
}
log(`${squares.size} SRTM tiles cover both grids`);
const tiles = new Map();
for (const [la, lo] of squares.values()) {
  const tile = await loadTile(la, lo);
  tiles.set(tile.name, tile);
}

/** Elevation at a world point, in metres, or 0 over water/voids. Bilinear inside a tile. */
function elevationAt(x, z) {
  const [lat, lon] = toLatLon(x, z);
  const tile = tiles.get(tileName(Math.floor(lat), Math.floor(lon)));
  if (!tile) return 0;
  // row 0 is the tile's north edge, column 0 its west edge
  const fy = (tile.lat + 1 - lat) * (SRTM - 1);
  const fx = (lon - tile.lon) * (SRTM - 1);
  const y0 = Math.max(0, Math.min(SRTM - 2, Math.floor(fy)));
  const x0 = Math.max(0, Math.min(SRTM - 2, Math.floor(fx)));
  const ty = fy - y0, tx = fx - x0;
  const at = (row, col) => {
    const v = tile.hgt.readInt16BE((row * SRTM + col) * 2);
    return v === NO_DATA ? 0 : v;
  };
  const h = (at(y0, x0) * (1 - tx) + at(y0, x0 + 1) * tx) * (1 - ty) + (at(y0 + 1, x0) * (1 - tx) + at(y0 + 1, x0 + 1) * tx) * ty;
  return Math.max(0, h); // SRTM reads 0 or a void over the sea; the bay is drawn by the water plane
}

/** Sample a grid, quantized to 1 m */
function sample(grid) {
  const cols = Math.floor((grid.maxX - grid.minX) / grid.cell) + 1;
  const rows = Math.floor((grid.maxZ - grid.minZ) / grid.cell) + 1;
  const heights = new Int16Array(cols * rows);
  let max = 0, land = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = grid.minX + c * grid.cell, z = grid.minZ + r * grid.cell;
      const h = Math.round(elevationAt(x, z));
      heights[r * cols + c] = h;
      if (h > max) max = h;
      if (h > 0) land++;
    }
  }
  log(`  ${cols}×${rows} cells at ${grid.cell} m — highest ${max} m, ${((100 * land) / heights.length).toFixed(0)}% above sea level`);
  return { cols, rows, heights };
}

log('sampling NEAR (the town and its hills)');
const near = sample(NEAR);
log('sampling FAR (the horizon)');
const far = sample(FAR);

// --- write: a small header, then the two int16 grids ---------------------------------------------------------------
// 38 bytes: magic, version, one pad byte (so the grids start on an even offset for Int16Array), then the two headers
const HEADER = 38;
const header = Buffer.alloc(HEADER);
header.write('GBT1', 0, 'latin1');
header.writeUInt8(1, 4);
const writeGrid = (offset, grid, g) => {
  header.writeInt32LE(grid.minX, offset);
  header.writeInt32LE(grid.minZ, offset + 4);
  header.writeUInt16LE(grid.cell, offset + 8);
  header.writeUInt16LE(g.cols, offset + 10);
  header.writeUInt16LE(g.rows, offset + 12);
  header.writeUInt16LE(0, offset + 14);
};
writeGrid(6, NEAR, near);
writeGrid(22, FAR, far);
const bin = Buffer.concat([header, Buffer.from(near.heights.buffer), Buffer.from(far.heights.buffer)]);
const gz = zlib.gzipSync(bin, { level: 9 });

fs.writeFileSync(OUT_BIN, gz);
fs.writeFileSync(OUT_JS, `// Generated by tools/build-terrain.mjs; do not edit.
// Source snapshot: SRTM 1 arc-second (NASA/NGA, public domain) via Mapzen Terrain Tiles on AWS Open Data
// (elevation-tiles-prod/skadi). Heights are metres above sea level, quantized to 1 m. SRTM data courtesy of the
// U.S. Geological Survey. Copernicus DEM GLO-30 is the cleaner surface if a TIFF reader is ever wanted.
// NEAR: ${NEAR.cell} m cells over x ${NEAR.minX}..${NEAR.maxX}, z ${NEAR.minZ}..${NEAR.maxZ} (${near.cols}x${near.rows}).
// FAR:  ${FAR.cell} m cells over x ${FAR.minX}..${FAR.maxX}, z ${FAR.minZ}..${FAR.maxZ} (${far.cols}x${far.rows}).
const response = await fetch(new URL('./terrain-geodata.bin.gz', import.meta.url));
if (!response.ok) throw new Error(\`Terrain data request failed: \${response.status}\`);
const body = new Uint8Array(await response.arrayBuffer());
const data = body[0] === 0x1f && body[1] === 0x8b
  ? new Uint8Array(await new Response(new Response(body).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  : body;
const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
const invalid = () => new Error('Invalid terrain data.');
if (data.length < 38 || String.fromCharCode(data[0], data[1], data[2], data[3]) !== 'GBT1') throw invalid();

// The grids follow the header in order, each one's heights starting where the last ended
let cursor = 38;
function grid(offset) {
  const minX = view.getInt32(offset, true);
  const minZ = view.getInt32(offset + 4, true);
  const cell = view.getUint16(offset + 8, true);
  const cols = view.getUint16(offset + 10, true);
  const rows = view.getUint16(offset + 12, true);
  if (cursor + cols * rows * 2 > data.length) throw invalid();
  const heights = new Int16Array(data.buffer, data.byteOffset + cursor, cols * rows);
  cursor += cols * rows * 2;
  return { minX, minZ, cell, cols, rows, maxX: minX + (cols - 1) * cell, maxZ: minZ + (rows - 1) * cell, heights };
}
const NEAR = grid(6);
const FAR = grid(22);

/** Bilinear elevation in metres at a world point, 0 outside the grids. */
function sampleGrid(g, x, z) {
  if (x < g.minX || x > g.maxX || z < g.minZ || z > g.maxZ) return null;
  const fx = (x - g.minX) / g.cell, fz = (z - g.minZ) / g.cell;
  const c0 = Math.min(g.cols - 2, Math.max(0, Math.floor(fx)));
  const r0 = Math.min(g.rows - 2, Math.max(0, Math.floor(fz)));
  const tx = fx - c0, tz = fz - r0;
  const at = (r, c) => g.heights[r * g.cols + c];
  return (at(r0, c0) * (1 - tx) + at(r0, c0 + 1) * tx) * (1 - tz) + (at(r0 + 1, c0) * (1 - tx) + at(r0 + 1, c0 + 1) * tx) * tz;
}

/** The bare SRTM height at a world point: the NEAR grid where it reaches, the FAR grid beyond it. */
function terrainHeightAt(x, z) {
  const near = sampleGrid(NEAR, x, z);
  if (near !== null) return Math.max(0, near);
  const far = sampleGrid(FAR, x, z);
  return far === null ? 0 : Math.max(0, far);
}

export { NEAR, FAR, terrainHeightAt };
`);

log(`wrote js/terrain-geodata.js + .bin.gz — ${(gz.length / 1024).toFixed(0)} KB gzip (${(bin.length / 1024).toFixed(0)} KB raw)`);
