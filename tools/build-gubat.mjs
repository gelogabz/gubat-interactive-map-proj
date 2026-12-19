#!/usr/bin/env node
// tools/build-gubat.mjs — generates js/gubat-geodata.js from the cached Overpass response tools/data/gubat-osm-m2.json
// (the Gubat, Sorsogon frame: 1 unit = 1 m, x = east, z = south, north = -z).
//
// usage: node tools/build-gubat.mjs
//
// Data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright): credit it in your README.
//
// Only the data the runtime reads: the coastline (the land ring), the road centrelines (ROADS + the road graph the
// traffic drives on) and the curb-island blocks the sidewalks stand on. Gubat has no boroughs, islands or piers, so
// those keys are empty and city-config.js builds nothing for them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFrame } from './build-osm.mjs';
import { Raster, rdp, rdpRing, ringArea, bbox } from './geo-base.mjs';

// Raster stairs -> lines: short edges (stair steps) are replaced by their midpoints, vertices between two long edges
// (true corners) are kept (tools/geo-blocks.mjs)
function destair(out, short) {
  const n = out.length;
  const len = (i) => {
    const a = out[i], b = out[(i + 1) % n];
    return Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
  };
  const res = [];
  for (let i = 0; i < n; i++) {
    const prevLong = len((i + n - 1) % n) > short;
    const nextLong = len(i) > short;
    if (prevLong && nextLong) res.push(out[i]);
    if (!nextLong) {
      const a = out[i], b = out[(i + 1) % n];
      res.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    }
  }
  return res;
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA = path.join(ROOT, 'tools/data/gubat-osm-m2.json');
const OUT = path.join(ROOT, 'js/gubat-geodata.js');
const log = (...a) => console.log('[gubat]', ...a);

// The M1 frame: origin at the town centre, bearing 0 (-z is true north)
const FRAME = { lat: 12.92, lon: 124.1245, bearing: 0 };
// The land ring's western closure. It has to sit past the westernmost thing the town uses, or the ground mesh ends in
// a straight edge with road ribbons and kerbside trees standing over nothing: Highway 59 and its trees run to
// x = -5,118, so the closure is at -5,600 rather than the -1,500 this started with.
const WEST = -5600;
const STRIP = 10; // land kept clear of water along the shore (esplanade)
const SIDEWALK = 4.6; // property line in from the curb

const q = (v) => Math.round(v * 10) / 10;
const flat = (pts) => pts.flatMap(([x, z]) => [q(x), q(z)]);

const { toWorld } = createFrame(FRAME);
const raw = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const ways = raw.elements.filter((e) => e.type === 'way');
const tagsOf = (w) => w.tags || {};
const geomOf = (w) => w.geometry.map((g) => toWorld(g.lon, g.lat));

// =====================================================================================================================
// 1. The coastline as one open chain (south to north), closed inland into the land ring
// =====================================================================================================================
function chainOpen(list) {
  // list: [{ a, b, pts }] with a = pts[0]'s node, b = pts[last]'s node
  const byA = new Map();
  const byB = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const w of list) { push(byA, w.a, w); push(byB, w.b, w); }
  const used = new Set();
  const chains = [];
  for (const w of list) {
    if (used.has(w)) continue;
    used.add(w);
    let head = w.a, tail = w.b;
    let line = w.pts.slice();
    for (;;) {
      const t = (byA.get(tail) || []).find((x) => !used.has(x)) || (byB.get(tail) || []).find((x) => !used.has(x));
      if (!t) break;
      used.add(t);
      const p = t.a === tail ? t.pts : t.pts.slice().reverse();
      line = line.concat(p.slice(1));
      tail = t.a === tail ? t.b : t.a;
    }
    for (;;) {
      const t = (byB.get(head) || []).find((x) => !used.has(x)) || (byA.get(head) || []).find((x) => !used.has(x));
      if (!t) break;
      used.add(t);
      const p = t.b === head ? t.pts : t.pts.slice().reverse();
      line = p.slice(0, -1).concat(line);
      head = t.b === head ? t.a : t.b;
    }
    chains.push(line);
  }
  return chains;
}

const coastWays = ways.filter((w) => tagsOf(w).natural === 'coastline').map((w) => ({
  a: w.nodes[0], b: w.nodes[w.nodes.length - 1], pts: geomOf(w)
}));
const coastChains = chainOpen(coastWays).sort((a, b) => b.length - a.length);
const coast = rdp(coastChains[0], 1.2);
const south = coast[0];
const north = coast[coast.length - 1];
let landRing = [...coast, [WEST, north[1]], [WEST, south[1]]];
landRing = rdpRing(landRing, 1.2);
if (ringArea(landRing) > 0) landRing.reverse();
{
  const b = bbox(landRing);
  log(`land ring: ${landRing.length} pts, ${(Math.abs(ringArea(landRing)) / 1e6).toFixed(2)} km², x ${b.x0.toFixed(0)}..${b.x1.toFixed(0)}, z ${b.z0.toFixed(0)}..${b.z1.toFixed(0)}`);
}

// =====================================================================================================================
// 1b. Water: the fishponds (aquaculture), ponds and the river area — drawn on the deck, and kept clear of the blocks
// =====================================================================================================================
const water = [];
for (const w of ways) {
  const t = tagsOf(w);
  if (t.natural !== 'water' && t.landuse !== 'aquaculture') continue;
  const ring = geomOf(w);
  if (ring.length < 4) continue;
  const pts = rdpRing(ring, 0.8);
  if (pts.length < 3) continue;
  const area = Math.abs(ringArea(pts));
  if (area < 150) continue;
  if (ringArea(pts) > 0) pts.reverse();
  water.push({ name: t.name || (t.landuse === 'aquaculture' ? 'Fishpond' : 'Water'), ring: pts, area });
}
water.sort((a, b) => b.area - a.area);
log(`${water.length} water bodies kept (${(water.reduce((t, w) => t + w.area, 0) / 1e6).toFixed(2)} km²)`);

// =====================================================================================================================
// 2. Roads: named streets as chained polylines, unnamed ways chained by class (ROADS + the road graph)
// =====================================================================================================================
const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
const WIDTH = { motorway: 20, trunk: 16, primary: 14, secondary: 12, tertiary: 11, unclassified: 9, residential: 8, living_street: 7, service: 5.5 };
const HWY = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);

function roadMetrics(t) {
  const lanes = parseInt(t.lanes || '0', 10) || 0;
  const w = Math.max(WIDTH[t.highway] || 8, lanes * 3.6 + 2);
  const dir = t.oneway === 'yes' ? 'FT' : t.oneway === '-1' ? 'TF' : 'TW';
  return { w: Math.round(w * 10) / 10, lanes, dir, hw: HWY.has(t.highway) ? 1 : 0 };
}

const roadWays = ways.filter((w) => DRIVABLE.has(tagsOf(w).highway)).map((w) => {
  const t = tagsOf(w);
  return {
    id: w.id, name: t.name || '', class: t.highway, a: w.nodes[0], b: w.nodes[w.nodes.length - 1], nodes: w.nodes,
    pts: geomOf(w), ...roadMetrics(t)
  };
});

// Names OSM left off, confirmed on the ground by Gelo (a Gubat resident) and against Google's own addresses:
// way 1039254000 is the seafront road through the poblacion, which Gubat calls the Boulevard
const NAME_OVERRIDE = new Map([[1039254000, 'Boulevard']]);

// Group by name (named) or class (unnamed), then chain what shares OSM nodes so junctions still join
const groups = new Map();
for (const w of roadWays) {
  const name = NAME_OVERRIDE.get(w.id) ?? w.name;
  const key = name ? `n:${name}` : `c:${w.class}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push({ ...w, name });
}
const roads = [];
for (const list of groups.values()) {
  const head = list[0];
  for (const line of chainOpen(list)) {
    roads.push({ name: head.name, w: head.w, dir: head.dir, lanes: head.lanes, hw: head.hw, pts: rdp(line, 0.8) });
  }
}
roads.sort((a, b) => (a.name || '~').localeCompare(b.name || '~') || b.pts.length - a.pts.length);
log(`${roads.length} road polylines (${roads.reduce((t, r) => t + r.pts.length, 0)} pts) from ${roadWays.length} ways`);

// --- The road graph: every way is split at the nodes it shares with other ways (junctions) & its own ends, so the
// graph the traffic drives on actually connects; each link keeps its inner shape points ---------------------------------
const nodeUses = new Map();
for (const w of roadWays) for (const n of w.nodes) nodeUses.set(n, (nodeUses.get(n) || 0) + 1);
const isJunction = (w, i) => i === 0 || i === w.nodes.length - 1 || nodeUses.get(w.nodes[i]) > 1;

const graphNodes = [];
const graphIndex = new Map();
function graphNode(nid, x, z) {
  if (!graphIndex.has(nid)) {
    graphIndex.set(nid, graphNodes.length / 2);
    graphNodes.push(q(x), q(z));
  }
  return graphIndex.get(nid);
}
const names = [];
const nameIds = new Map();
const graphLinks = [];
for (const w of roadWays) {
  const pts = w.pts;
  if (pts.length < 2) continue;
  let start = 0;
  for (let i = 1; i < w.nodes.length; i++) {
    if (!isJunction(w, i)) continue;
    const a = graphNode(w.nodes[start], pts[start][0], pts[start][1]);
    const b = graphNode(w.nodes[i], pts[i][0], pts[i][1]);
    if (a !== b) {
      if (!nameIds.has(w.name)) { nameIds.set(w.name, names.length); names.push(w.name); }
      const dir = w.dir === 'FT' ? 1 : w.dir === 'TF' ? -1 : 0;
      const inner = rdp(pts.slice(start, i + 1), 0.4).slice(1, -1).flatMap(([x, z]) => [q(x), q(z)]);
      graphLinks.push([a, b, nameIds.get(w.name), w.w, w.lanes, dir, inner]);
    }
    start = i;
  }
}
log(`road graph: ${graphNodes.length / 2} nodes, ${graphLinks.length} links, ${names.length} names`);

// =====================================================================================================================
// 2b. Street trees: candidate points along the named roads' kerb lines. tree-placements.js snaps each onto the block it
// fronts, so only points that really stand on a sidewalk become trees (Gubat's OSM has no natural=tree nodes).
// =====================================================================================================================
const TREE_STEP = 13;
const treePoints = [];
for (const r of roads) {
  if (!r.name || r.w < 7) continue;
  const off = r.w * 0.5 + 1.6;
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const [x0, z0] = r.pts[i];
    const [x1, z1] = r.pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const ux = dx / len, uz = dz / len;
    for (let t = TREE_STEP * 0.5; t < len; t += TREE_STEP) {
      treePoints.push(q(x0 + ux * t - uz * off), q(z0 + uz * t + ux * off));
      treePoints.push(q(x0 + ux * t + uz * off), q(z0 + uz * t - ux * off));
    }
  }
}
log(`${treePoints.length / 2} street-tree candidates along the named roads`);

// =====================================================================================================================
// 3. Blocks: curb islands (raised sidewalk slabs) left between the roadways over the land
// =====================================================================================================================
const BX0 = -1160, BX1 = 1160, BZ0 = -1810, BZ1 = 1810;
const R = new Raster(BX0, BZ0, BX1, BZ1, 1);
R.fillRing(landRing, 1);
{
  // keep the shore clear of blocks
  const toWater = R.edt((v) => v === 0);
  const rc = STRIP * STRIP;
  for (let i = 0; i < R.d.length; i++) R.d[i] = toWater[i] > rc ? 1 : 0;
}
const W = R.w, H = R.h, D = R.d;
for (const r of roads) {
  const rad = Math.max(r.w, 7) / 2;
  for (let i = 0; i + 1 < r.pts.length; i++) {
    const [x0, z0] = r.pts[i];
    const [x1, z1] = r.pts[i + 1];
    const dx = x1 - x0, dz = z1 - z0;
    const L2 = dx * dx + dz * dz || 1e-9;
    if (L2 < 0.01) continue;
    const ix0 = Math.max(0, Math.floor((Math.min(x0, x1) - rad - R.x0)));
    const ix1 = Math.min(W - 1, Math.ceil((Math.max(x0, x1) + rad - R.x0)));
    const iz0 = Math.max(0, Math.floor((Math.min(z0, z1) - rad - R.z0)));
    const iz1 = Math.min(H - 1, Math.ceil((Math.max(z0, z1) + rad - R.z0)));
    const r2 = rad * rad;
    for (let j = iz0; j <= iz1; j++) {
      const pz = R.z0 + j + 0.5;
      for (let i2 = ix0; i2 <= ix1; i2++) {
        const k = j * W + i2;
        if (!D[k]) continue;
        const px = R.x0 + i2 + 0.5;
        let t = ((px - x0) * dx + (pz - z0) * dz) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x0 + t * dx - px, ez = z0 + t * dz - pz;
        if (ex * ex + ez * ez <= r2) D[k] = 0;
      }
    }
  }
}

// Fishponds and ponds are not buildable ground: clear them from the raster so no block (sidewalk slab) covers water
for (const w of water) {
  const ring = w.ring;
  const b = bbox(ring);
  const j0 = Math.max(0, Math.floor(b.z0 - R.z0));
  const j1 = Math.min(H - 1, Math.ceil(b.z1 - R.z0));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const pz = R.z0 + j + 0.5;
    xs.length = 0;
    for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
      const a = ring[k], c = ring[i];
      if ((a[1] > pz) !== (c[1] > pz)) xs.push(a[0] + ((pz - a[1]) * (c[0] - a[0])) / (c[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let n = 0; n + 1 < xs.length; n += 2) {
      const i0 = Math.max(0, Math.ceil(xs[n] - R.x0 - 0.5));
      const i1 = Math.min(W - 1, Math.floor(xs[n + 1] - R.x0 - 0.5));
      for (let i = i0; i <= i1; i++) D[j * W + i] = 0;
    }
  }
}

// Label the curb islands (4-connected)
const lab = new Int32Array(W * H);
const comps = [];
{
  const stack = new Int32Array(W * H);
  for (let s0 = 0; s0 < W * H; s0++) {
    if (!D[s0] || lab[s0]) continue;
    const id = comps.length + 1;
    let sp = 0, n = 0, bi0 = W, bi1 = -1, bj0 = H, bj1 = -1;
    stack[sp++] = s0;
    lab[s0] = id;
    while (sp) {
      const p = stack[--sp];
      n++;
      const i = p % W, j = (p - i) / W;
      if (i < bi0) bi0 = i;
      if (i > bi1) bi1 = i;
      if (j < bj0) bj0 = j;
      if (j > bj1) bj1 = j;
      if (i > 0 && D[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
      if (i < W - 1 && D[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
      if (j > 0 && D[p - W] && !lab[p - W]) { lab[p - W] = id; stack[sp++] = p - W; }
      if (j < H - 1 && D[p + W] && !lab[p + W]) { lab[p + W] = id; stack[sp++] = p + W; }
    }
    comps.push({ id, n, i0: bi0, i1: bi1, j0: bj0, j1: bj1, start: s0 });
  }
}
// The land beyond the roads reaches the raster's edge: those components are not blocks. Gubat's roads are sparse, so
// the open fields between them would otherwise read as one vast raised sidewalk: keep only street-lined islands.
const MAX_BLOCK = 260;
const islands = comps.filter((c) => {
  if (c.n < 40 || c.i0 === 0 || c.j0 === 0 || c.i1 === W - 1 || c.j1 === H - 1) return false;
  const bw = c.i1 - c.i0 + 1, bd = c.j1 - c.j0 + 1;
  return Math.max(bw, bd) <= MAX_BLOCK;
});
log(`${comps.length} components, ${islands.length} curb islands (${islands.reduce((t, c) => t + c.n, 0)} m²)`);

// Property line: square erosion of each island by the sidewalk width (grid blocks stay rectangular)
const ER = Math.round(SIDEWALK);
const prop = new Uint8Array(W * H);
{
  const tmp = new Uint8Array(W * H);
  const left = new Int32Array(W), right = new Int32Array(W);
  for (let j = 0; j < H; j++) {
    const row = j * W;
    let run = 0;
    for (let i = 0; i < W; i++) { const L = lab[row + i]; run = L && i > 0 && lab[row + i - 1] === L ? run + 1 : L ? 1 : 0; left[i] = run; }
    run = 0;
    for (let i = W - 1; i >= 0; i--) { const L = lab[row + i]; run = L && i < W - 1 && lab[row + i + 1] === L ? run + 1 : L ? 1 : 0; right[i] = run; }
    for (let i = 0; i < W; i++) tmp[row + i] = lab[row + i] && left[i] > ER && right[i] > ER ? 1 : 0;
  }
  const up = new Int32Array(H), dn = new Int32Array(H);
  for (let i = 0; i < W; i++) {
    let run = 0;
    for (let j = 0; j < H; j++) { const k = j * W + i, L = lab[k]; run = L && j > 0 && lab[k - W] === L ? run + 1 : L ? 1 : 0; up[j] = run; }
    run = 0;
    for (let j = H - 1; j >= 0; j--) { const k = j * W + i, L = lab[k]; run = L && j < H - 1 && lab[k + W] === L ? run + 1 : L ? 1 : 0; dn[j] = run; }
    for (let j = 0; j < H; j++) prop[j * W + i] = tmp[j * W + i] && up[j] > ER && dn[j] > ER ? 1 : 0;
  }
}

// Contour of one island (corner walk keeping the island on the right, as Raster.traceOuter)
function traceComponent(c) {
  const at = (i, j) => (i >= 0 && j >= 0 && i < W && j < H && lab[j * W + i] === c.id ? 1 : 0);
  const si = c.start % W, sj = (c.start - si) / W;
  const DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1];
  let cx = si, cz = sj, dir = 0;
  const pts = [];
  const start = cx + ',' + cz + ',' + dir;
  let guard = 0;
  do {
    pts.push([R.x0 + cx, R.z0 + cz]);
    cx += DX[dir];
    cz += DZ[dir];
    let left, right;
    if (dir === 0) { left = at(cx, cz - 1); right = at(cx, cz); }
    else if (dir === 1) { left = at(cx, cz); right = at(cx - 1, cz); }
    else if (dir === 2) { left = at(cx - 1, cz); right = at(cx - 1, cz - 1); }
    else { left = at(cx - 1, cz - 1); right = at(cx, cz - 1); }
    if (left && right) dir = (dir + 3) % 4;
    else if (!right) dir = (dir + 1) % 4;
    if (++guard > 4e6) break;
  } while (cx + ',' + cz + ',' + dir !== start);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[(i + pts.length - 1) % pts.length], q = pts[i], n = pts[(i + 1) % pts.length];
    if ((q[0] - p[0]) * (n[1] - q[1]) - (q[1] - p[1]) * (n[0] - q[0]) !== 0) out.push(q);
  }
  return destair(out, 1.5);
}

// Greedy axis-aligned lot rects in an island's property region (largest rectangle in a histogram)
function maskRects(m, w, h, maxRects = 8, minSide = 8) {
  let total = 0;
  for (let k = 0; k < w * h; k++) total += m[k];
  const rects = [];
  const hist = new Int32Array(w);
  const stack = new Int32Array(w + 1);
  let covered = 0;
  for (let it = 0; it < maxRects; it++) {
    hist.fill(0);
    let best = 0, bi0 = 0, bi1 = 0, bj0 = 0, bj1 = 0;
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) hist[i] = m[j * w + i] ? hist[i] + 1 : 0;
      let sp = 0;
      for (let i = 0; i <= w; i++) {
        const hh = i < w ? hist[i] : 0;
        while (sp && hist[stack[sp - 1]] >= hh) {
          const top = stack[--sp];
          const height = hist[top];
          const left = sp ? stack[sp - 1] + 1 : 0;
          const width = i - left;
          if (height >= minSide && width >= minSide) {
            const area = height * width;
            if (area > best) { best = area; bi0 = left; bi1 = i - 1; bj0 = j - height + 1; bj1 = j; }
          }
        }
        stack[sp++] = i;
      }
    }
    if (best < 120 || (rects.length && best < total * 0.06)) break;
    rects.push([bi0, bi1, bj0, bj1]);
    covered += best;
    for (let j = bj0; j <= bj1; j++) for (let i = bi0; i <= bi1; i++) m[j * w + i] = 0;
    if (covered > total * 0.93) break;
  }
  return rects;
}
function lotRects(c) {
  const w = c.i1 - c.i0 + 1, h = c.j1 - c.j0 + 1;
  const m = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (c.j0 + j) * W + c.i0 + i;
    if (prop[k] && lab[k] === c.id) m[j * w + i] = 1;
  }
  return maskRects(m, w, h).map(([i0, i1, j0, j1]) => [
    R.x0 + c.i0 + i0, R.x0 + c.i0 + i1 + 1, R.z0 + c.j0 + j0, R.z0 + c.j0 + j1 + 1
  ]);
}

const blocks = [];
for (const c of islands) {
  let poly = traceComponent(c);
  poly = rdpRing(poly, 0.5);
  if (poly.length < 3) continue;
  if (ringArea(poly) > 0) poly.reverse();
  const bw = c.i1 - c.i0 + 1, bd = c.j1 - c.j0 + 1;
  const rects = c.n >= 300 ? lotRects(c) : [];
  blocks.push({
    poly, rect: c.n / (bw * bd) > 0.985, rects
  });
}
log(`${blocks.length} blocks (${blocks.filter((b) => b.rect).length} rectangular)`);

// =====================================================================================================================
// 4. Landmarks: named OSM features (schools, the hospital, the park, cemeteries) for labels & teleports
// =====================================================================================================================
const landmarks = {};
for (const w of ways) {
  const t = tagsOf(w);
  // `operator` catches Christ The King Park, tagged with the park's name there instead of `name`
  const name = t.name || t.operator;
  if (!name || !(t.amenity || t.leisure || t.landuse || t.man_made || t.tourism)) continue;
  const ring = geomOf(w);
  if (ring.length < 3) continue;
  const b = bbox(ring);
  const area = Math.abs(ringArea(ring));
  const prev = landmarks[name];
  if (prev && prev.area >= area) continue;
  landmarks[name] = {
    x: q((b.x0 + b.x1) / 2), z: q((b.z0 + b.z1) / 2), w: q(b.x1 - b.x0), d: q(b.z1 - b.z0),
    h: null, area: Math.round(area), ring: flat(rdpRing(ring.slice(0, -1), 0.4))
  };
}
log(`${Object.keys(landmarks).length} landmarks`);

// =====================================================================================================================
// 5. Assemble
// =====================================================================================================================
const CENTRAL_PARK_EMPTY = {
  bounds: { minX: 1, maxX: 0, minZ: 1, maxZ: 0 }, // inverted: no Central Park here (street-details.js adds no park trees)
  outline: [], water: [], lawns: [], drives: [], paths: [], sites: []
};

// Only the keys the runtime reads (city-config.js, city-grid.js, nyc-map.js, buildings.js): Gubat has no boroughs,
// islands, piers, bridges, numbered streets, avenues, Broadway or plazas, so there are no keys for them.
const GEO = {
  version: 1,
  frame: {
    bearingDeg: FRAME.bearing, origin: `${FRAME.lat}, ${FRAME.lon}`, units: 'm',
    cutZ: q(bbox(landRing).z0), strip: STRIP, sidewalk: SIDEWALK
  },
  manhattan: flat(landRing),
  roads: roads.map((r) => [r.name, r.w, r.dir, r.lanes, r.hw, flat(r.pts)]),
  roadGraph: { nodes: graphNodes, links: graphLinks, names },
  blocks: blocks.map((b) => [flat(b.poly), b.rects.map((r) => r.map(q)), 0, '', b.rect ? 1 : 0, 0]),
  water: water.map((w) => [w.name, flat(w.ring)]),
  parks: [],
  centralPark: CENTRAL_PARK_EMPTY,
  landmarks
};

const header = `// js/gubat-geodata.js — GENERATED by tools/build-gubat.mjs, do not edit by hand.
// Gubat, Sorsogon in the simulation's world frame: 1 unit = 1 m, x = east, z = south (north = -z), origin at
// ${GEO.frame.origin}, -z pointing ${FRAME.bearing}° from true north (poles & polygons flat [x0, z0, x1, z1, ...]).
// Sources: OpenStreetMap (coastline, roads, blocks) © OpenStreetMap contributors, ODbL 1.0
// (https://www.openstreetmap.org/copyright).
`;
fs.writeFileSync(OUT, `${header}export const GEO = ${JSON.stringify(GEO)};\n`);
log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);

// Street trees, in the one export tree-placements.js reads (flat [x0, z0, x1, z1, ...] metres)
const TREES_OUT = path.join(ROOT, 'js/tree-geodata.js');
const treeHeader = `// js/tree-geodata.js — GENERATED by tools/build-gubat.mjs, do not edit by hand.
// Street-tree candidates along Gubat's named roads; tree-placements.js snaps each onto the block it fronts.
// © OpenStreetMap contributors, ODbL 1.0 (road centreline © OSM; the tree positions are derived from it).
`;
fs.writeFileSync(TREES_OUT, `${treeHeader}export const REAL_TREES = new Float32Array([${treePoints.join(',')}]);\n`);
log(`wrote ${TREES_OUT} (${(fs.statSync(TREES_OUT).size / 1024).toFixed(0)} KB, ${treePoints.length / 2} candidates)`);

// =====================================================================================================================
// 6. Checks: every M1 building & water body must sit on the land ring
// =====================================================================================================================
function pointInRing([x, z], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
{
  const buildings = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/data/gubat-osm.json'), 'utf8'))
    .elements.filter((e) => e.type === 'way' && (e.tags || {}).building);
  let inside = 0, outside = 0;
  for (const w of buildings) {
    const pts = geomOf(w);
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x; cz += z; }
    if (pointInRing([cx / pts.length, cz / pts.length], landRing)) inside++;
    else if (outside++ < 5) log(`  outside: building ${w.id} at ${(cx / pts.length).toFixed(0)}, ${(cz / pts.length).toFixed(0)}`);
  }
  log(`OSM footprints in the cached bbox response: ${inside} inside the land ring, ${outside} outside (the app renders the satellite-derived set — tools/build-buildings-sat.mjs)`);
  let wIn = 0, wOut = 0;
  for (const w of ways.filter((e) => (e.tags || {}).natural === 'water' || (e.tags || {}).landuse === 'aquaculture')) {
    const pts = geomOf(w);
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x; cz += z; }
    if (pointInRing([cx / pts.length, cz / pts.length], landRing)) wIn++;
    else wOut++;
  }
  log(`water bodies: ${wIn} inside, ${wOut} outside`);
  if (outside || wOut) process.exitCode = 1;
}
