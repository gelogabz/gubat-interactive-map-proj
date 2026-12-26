import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFireEscapes } from './fire-escapes.js';
import { addBuildingDetails } from './building-details.js';
import { createStorefrontDetails } from './storefront-details.js';
import {
  Fn,
  vec2,
  color,
  uv,
  normalWorldGeometry,
  abs,
  fract,
  step,
  smoothstep,
  fwidth,
  max,
  min,
  mix,
  length
} from 'three/tsl';
import {
  CENTRAL_PARK_BOUNDS,
  ISLAND_BOUNDS,
  SIDEWALK_WIDTH,
  blockAt,
  nearestRoadEdge
} from './city-config.js';
import {
  createPreWarBuildingMaterial,
  createTropicalBuildingMaterial,
  createCurtainWallMaterial,
  createStorefrontMaterial,
  filteredPulse
} from './tsl-materials.js';
import { REAL_BUILDINGS } from './building-geodata.js';
import { KIT_LOTS } from './gubat-landmarks.js';
import { manookNearest, bonifacioNearest } from './gubat-anchors.js';
import { createBuildingFootprints } from './building-footprints.js';
import { polygonContains, polygonBoxOverlaps } from './building-collision.js';
import { pavedPlazaRects, parkTreeSites, sidewalkBlocks } from './city-grid.js';
import { mulberry32 } from './random.js';

// Surveyed footprints define buildings and collisions; architectural details stream around the player.


/**
 * Spatial 2D quadtree for range queries around the active player/camera position.
 */
class Quadtree {
  constructor(bounds, capacity = 6, maxDepth = 6, depth = 0) {
    this.bounds = bounds; // { minX, maxX, minZ, maxZ }
    this.capacity = capacity;
    this.maxDepth = maxDepth;
    this.depth = depth;
    this.items = [];
    this.divided = false;
    this.nw = null;
    this.ne = null;
    this.sw = null;
    this.se = null;
  }

  containsPoint(x, z) {
    const b = this.bounds;
    return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  }

  intersectsCircle(cx, cz, radius) {
    const b = this.bounds;
    const closestX = Math.max(b.minX, Math.min(cx, b.maxX));
    const closestZ = Math.max(b.minZ, Math.min(cz, b.maxZ));
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return (dx * dx + dz * dz) <= (radius * radius);
  }

  subdivide() {
    const b = this.bounds;
    const midX = (b.minX + b.maxX) * 0.5;
    const midZ = (b.minZ + b.maxZ) * 0.5;
    const nextDepth = this.depth + 1;

    this.nw = new Quadtree({ minX: b.minX, maxX: midX, minZ: b.minZ, maxZ: midZ }, this.capacity, this.maxDepth, nextDepth);
    this.ne = new Quadtree({ minX: midX, maxX: b.maxX, minZ: b.minZ, maxZ: midZ }, this.capacity, this.maxDepth, nextDepth);
    this.sw = new Quadtree({ minX: b.minX, maxX: midX, minZ: midZ, maxZ: b.maxZ }, this.capacity, this.maxDepth, nextDepth);
    this.se = new Quadtree({ minX: midX, maxX: b.maxX, minZ: midZ, maxZ: b.maxZ }, this.capacity, this.maxDepth, nextDepth);
    this.divided = true;

    for (const item of this.items) {
      this._insertIntoChildren(item);
    }
    this.items.length = 0;
  }

  _insertIntoChildren(item) {
    if (this.nw.containsPoint(item.cx, item.cz)) return this.nw.insert(item);
    if (this.ne.containsPoint(item.cx, item.cz)) return this.ne.insert(item);
    if (this.sw.containsPoint(item.cx, item.cz)) return this.sw.insert(item);
    if (this.se.containsPoint(item.cx, item.cz)) return this.se.insert(item);
    return false;
  }

  insert(item) {
    if (!this.containsPoint(item.cx, item.cz)) return false;

    if (!this.divided) {
      if (this.items.length < this.capacity || this.depth >= this.maxDepth) {
        this.items.push(item);
        return true;
      }
      this.subdivide();
    }
    return this._insertIntoChildren(item);
  }

  queryRange(cx, cz, radius, found = []) {
    if (!this.intersectsCircle(cx, cz, radius)) return found;

    const rSq = radius * radius;
    if (!this.divided) {
      for (let i = 0; i < this.items.length; i++) {
        const item = this.items[i];
        const dx = item.cx - cx;
        const dz = item.cz - cz;
        if (dx * dx + dz * dz <= rSq) {
          found.push(item);
        }
      }
      return found;
    }

    this.nw.queryRange(cx, cz, radius, found);
    this.ne.queryRange(cx, cz, radius, found);
    this.sw.queryRange(cx, cz, radius, found);
    this.se.queryRange(cx, cz, radius, found);
    return found;
  }
}

/**
 * OSM footprints in the Philippines are routinely drawn over the roadway or across the sidewalk band. Pull any
 * footprint that reaches the kerb back off the street: first slide the whole outline away from the road (when it can
 * move without landing on a neighbour), else trim the part that crosses the setback line, and throw out what is left
 * as a sliver. On a block the setback leaves the full 3 m raised sidewalk band plus a 0.3 m margin clear; off-block
 * footprints only need to clear the kerb line itself.
 *
 * The test walks the *edges*, not just the corners: a long wall can clear every corner and still lie across a lane
 * between two of them, which is exactly what a house sitting in a street looks like from above.
 */
function worstKerbPoint(polygons) {
  let worst = Infinity, nx = 0, nz = 0, wx = 0, wz = 0, onBlock = false;
  for (const polygon of polygons) {
    for (const ring of [polygon.outer, ...polygon.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], c = ring[(i + 1) % ring.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 3));
        for (let k = 0; k < steps; k++) {
          const t = k / steps;
          const px = a.x + (c.x - a.x) * t, pz = a.z + (c.z - a.z) * t;
          if (!onBlock && blockAt(px, pz)) onBlock = true;
          const edge = nearestRoadEdge(px, pz, 40);
          if (edge && edge.gap < worst) {
            worst = edge.gap; nx = edge.nx; nz = edge.nz; wx = px; wz = pz;
          }
        }
      }
    }
  }
  return { gap: worst, nx, nz, wx, wz, onBlock };
}
function pushDirection(w, cx, cz) {
  if (Math.hypot(w.nx, w.nz) > 0.2) return [w.nx, w.nz];
  const edge = nearestRoadEdge(w.wx, w.wz, 40);
  const vx = cx - (edge ? edge.x : w.wx), vz = cz - (edge ? edge.z : w.wz);
  const l = Math.hypot(vx, vz) || 1;
  return [vx / l, vz / l];
}
function translatePolygons(polygons, dx, dz) {
  for (const polygon of polygons) {
    for (const ring of [polygon.outer, ...polygon.holes]) {
      for (const p of ring) { p.x += dx; p.z += dz; }
    }
  }
}
function boundsOf(polygons) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const polygon of polygons) for (const p of polygon.outer) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}
/** Keep the part of a ring on the `n` side of the line through (cx, cz) */
function clipRing(ring, cx, cz, nx, nz) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const da = (a.x - cx) * nx + (a.z - cz) * nz;
    const db = (b.x - cx) * nx + (b.z - cz) * nz;
    if (da >= 0) out.push({ x: a.x, z: a.z });
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  const clean = [];
  for (const p of out) {
    if (!clean.length || Math.hypot(p.x - clean[clean.length - 1].x, p.z - clean[clean.length - 1].z) > 1e-4) clean.push(p);
  }
  if (clean.length > 1 && Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].z - clean[clean.length - 1].z) < 1e-4) clean.pop();
  return clean;
}
function footprintHits(n, bb, hx, hz) {
  if (n.maxX < bb.minX || n.minX > bb.maxX || n.maxZ < bb.minZ || n.minZ > bb.maxZ) return false;
  if (n.minX >= bb.minX && n.maxX <= bb.maxX && n.minZ >= bb.minZ && n.maxZ <= bb.maxZ) return true;
  return n.polygons.some((p) => polygonBoxOverlaps(p, bb.cx, bb.cz, hx, hz));
}
function fitBuildingsOffRoads(buildings) {
  const KEEP_BAND = SIDEWALK_WIDTH + 0.3; // on a block: clear the whole raised sidewalk band plus a margin
  const KEEP_EDGE = 1.5; // off-block footprints: just clear of the kerb line
  // Spatial hash of the original bounds (generous pad: a footprint may slide up to ~9 m)
  const CELL = 64, PAD = 24;
  const grid = new Map();
  const cellKey = (ix, iz) => ix * 100000 + iz;
  buildings.forEach((b, i) => {
    for (let ix = Math.floor((b.minX - PAD) / CELL); ix <= Math.floor((b.maxX + PAD) / CELL); ix++) {
      for (let iz = Math.floor((b.minZ - PAD) / CELL); iz <= Math.floor((b.maxZ + PAD) / CELL); iz++) {
        const k = cellKey(ix, iz);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
    }
  });
  const nearby = (minX, maxX, minZ, maxZ) => {
    const found = new Set();
    for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++) {
      for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
        for (const i of grid.get(cellKey(ix, iz)) || []) found.add(i);
      }
    }
    return found;
  };
  let kept = 0, moved = 0, trimmed = 0, dropped = 0;
  const result = [];
  buildings.forEach((b, index) => {
    let w = worstKerbPoint(b.polygons);
    const onBlock = w.onBlock || !!blockAt(b.cx, b.cz);
    const keep = onBlock ? KEEP_BAND : KEEP_EDGE;
    if (w.gap >= keep) {
      kept++;
      result.push(b);
      return;
    }
    const start = boundsOf(b.polygons);
    // 1. Slide the whole footprint away from the road, if it can do so without landing on a neighbour
    let dx = 0, dz = 0, clear = false;
    for (let pass = 0; pass < 6; pass++) {
      w = worstKerbPoint(b.polygons);
      if (w.gap >= keep) { clear = true; break; }
      const [nx, nz] = pushDirection(w, start.cx, start.cz);
      const step = Math.min(4, keep - w.gap + 0.05);
      translatePolygons(b.polygons, nx * step, nz * step);
      const bb = boundsOf(b.polygons);
      const hx = (bb.maxX - bb.minX) / 2, hz = (bb.maxZ - bb.minZ) / 2;
      let hit = false;
      for (const ni of nearby(bb.minX - 1, bb.maxX + 1, bb.minZ - 1, bb.maxZ + 1)) {
        if (ni === index) continue;
        const n = buildings[ni];
        if (n.minX === undefined) continue; // dropped neighbour
        if (footprintHits(n, bb, hx, hz)) { hit = true; break; }
      }
      const after = hit ? null : worstKerbPoint(b.polygons);
      if (hit || after.gap <= w.gap + 1e-3) {
        translatePolygons(b.polygons, -nx * step, -nz * step);
        break;
      }
      dx += nx * step; dz += nz * step;
    }
    if (!clear) clear = worstKerbPoint(b.polygons).gap >= keep;
    if (clear) {
      moved++;
      Object.assign(b, boundsOf(b.polygons));
      result.push(b);
      return;
    }
    translatePolygons(b.polygons, -dx, -dz);
    // 2. Trim the part that crosses the setback line
    for (let pass = 0; pass < 12; pass++) {
      w = worstKerbPoint(b.polygons);
      if (w.gap >= keep) break;
      const [nx, nz] = pushDirection(w, start.cx, start.cz);
      const shift = keep - w.gap + 0.02;
      const cx = w.wx + nx * shift, cz = w.wz + nz * shift;
      for (const polygon of b.polygons) {
        polygon.outer = clipRing(polygon.outer, cx, cz, nx, nz);
        polygon.holes = polygon.holes.map((h) => clipRing(h, cx, cz, nx, nz)).filter((h) => h.length >= 3);
      }
      b.polygons = b.polygons.filter((p) => p.outer.length >= 3);
      if (!b.polygons.length) break;
    }
    if (!b.polygons.length) { b.minX = undefined; dropped++; return; }
    const bb = boundsOf(b.polygons);
    if (Math.min(bb.maxX - bb.minX, bb.maxZ - bb.minZ) < 2.5) { b.minX = undefined; dropped++; return; }
    if (worstKerbPoint(b.polygons).gap < 0) { b.minX = undefined; dropped++; return; }
    trimmed++;
    Object.assign(b, bb);
    result.push(b);
  });
  fitBuildingsOffRoads.stats = { kept, moved, trimmed, dropped };
  return result;
}

function buildCityBlocks(scene, landmarkColliders = []) {
  const group = new THREE.Group();
  group.name = 'GubatCityBlocks';
  const colliders = [];

  // Stream nearby architectural details.
  const quadtree = new Quadtree({
    minX: ISLAND_BOUNDS.minX - 50,
    maxX: ISLAND_BOUNDS.maxX + 50,
    minZ: ISLAND_BOUNDS.minZ - 50,
    maxZ: ISLAND_BOUNDS.maxZ + 50
  }, 6, 9);
  const allBlocks = [];

  const facades = [
    // 0: Pre-War Limestone & Buff Brick (5th Ave / Madison Ave / Upper East Side style)
    [createPreWarBuildingMaterial, {
      stoneColor: 0xd8cdb8,
      trimColor: 0x9e937f,
      windowGlassColor: 0x1a2836,
      windowWidth: 2.6,
      floorHeight: 3.7,
      litProbability: 0.54,
      warmth: 0.80,
      seed: 12.4
    }],
    // 1: Historic Warm Red/Terracotta Brick (Garment District / Chelsea / SoHo / Upper West Side)
    [createPreWarBuildingMaterial, {
      stoneColor: 0xa45a45,
      trimColor: 0xcab9a0,
      windowGlassColor: 0x16222e,
      windowWidth: 2.4,
      floorHeight: 3.5,
      litProbability: 0.56,
      warmth: 0.86,
      seed: 27.8
    }],
    // 2: Blue-Teal Curtain-Wall Glass (Park Ave / 6th Ave / Financial District modernism)
    [createCurtainWallMaterial, {
      glassTint: 0x1a3a52,
      frameTint: 0x3b4c5b,
      windowWidth: 2.7,
      floorHeight: 3.9,
      litProbability: 0.60,
      warmth: 0.52,
      reflectivity: 0.92,
      seed: 63.5
    }],
    // 3: Dark Bronze / Charcoal Miesian Glass (Avenue of the Americas / Midtown West)
    [createCurtainWallMaterial, {
      glassTint: 0x242220,
      frameTint: 0x3c3631,
      windowWidth: 2.5,
      floorHeight: 3.8,
      litProbability: 0.64,
      warmth: 0.72,
      reflectivity: 0.88,
      seed: 81.9
    }],
    // 4: Silver / Ice-Blue Contemporary Supertall Glass (Billionaires' Row / Hudson Yards / WTC)
    [createCurtainWallMaterial, {
      glassTint: 0x264664,
      frameTint: 0xb0bcc8,
      windowWidth: 2.9,
      floorHeight: 4.1,
      litProbability: 0.58,
      warmth: 0.48,
      reflectivity: 0.95,
      seed: 94.3
    }]
  ];
  const materials = facades.map(([create, opts]) => create({ ...opts, footprintLocal: true }));
  const storeys = facades.map(([, opts]) => opts.floorHeight);

  // Gubat's own street-wall palette near Manook Street: painted cement shop-houses and houses under rusty or
  // galvanised corrugated iron, swapped in for the Manhattan masonry & curtain-wall buckets below.
  const tropicalStyles = [
    { wallColor: 0xe3ddca, trimColor: 0xf4efe4, roofColor: 0x8a4b33, seed: 11.4, windowWidth: 2.1, floorHeight: 3.05 },
    { wallColor: 0xb9c8ae, trimColor: 0xe7e8db, roofColor: 0x6b7377, seed: 23.8, windowWidth: 2.05, floorHeight: 3.05 },
    { wallColor: 0xa9c3cf, trimColor: 0xeef1ee, roofColor: 0x89503a, seed: 37.2, windowWidth: 2.15, floorHeight: 3.1 },
    { wallColor: 0xd9b79b, trimColor: 0xf0e5d6, roofColor: 0x747b7d, seed: 49.6, windowWidth: 2.0, floorHeight: 3.0 },
    { wallColor: 0xd9d7cf, trimColor: 0xf2efe8, roofColor: 0x7d4a35, seed: 61.1, windowWidth: 2.2, floorHeight: 3.1 },
    { wallColor: 0xdccb9c, trimColor: 0xf2ecd9, roofColor: 0x656d70, seed: 73.5, windowWidth: 2.1, floorHeight: 3.05 },
    { wallColor: 0xc9a9a0, trimColor: 0xeee1d7, roofColor: 0x824831, seed: 85.9, windowWidth: 2.0, floorHeight: 3.0 },
    { wallColor: 0xa7c5b7, trimColor: 0xe9eee6, roofColor: 0x72797b, seed: 97.3, windowWidth: 2.15, floorHeight: 3.1 }
  ];
  const tropicalMaterials = tropicalStyles.map((opts) =>
    createTropicalBuildingMaterial({ ...opts, footprintLocal: true, cornerPier: 0.65 }));
  const tropicalStoreys = tropicalStyles.map((opts) => opts.floorHeight);
  const allMaterials = [...materials, ...tropicalMaterials];
  const allStoreys = [...storeys, ...tropicalStoreys];
  const TROPICAL = materials.length;

  // Keep authored landmarks clear of surveyed buildings and architectural details.
  // Keep the schools, the town kit and the park clear of surveyed buildings: the buildings in gubat-landmarks.js stand
  // there, and the ML footprint set is dense enough to bury a school yard in houses otherwise.
  const LANDMARK_RESERVE = KIT_LOTS;
  const hitsReserve = (b) => LANDMARK_RESERVE.some((h) => b.minX < h.x1 && b.maxX > h.x0 && b.minZ < h.z1 && b.maxZ > h.z0);
  // Keep the authored landmark models; the survey supplies the surrounding buildings.
  let surveyedBuildings = REAL_BUILDINGS.filter((b) => !hitsReserve(b)
    && !landmarkColliders.some((c) => b.minX < c.maxX && b.maxX > c.minX && b.minZ < c.maxZ && b.maxZ > c.minZ
      && b.polygons.some((p) => polygonBoxOverlaps(p, (c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2,
        (c.maxX - c.minX) / 2, (c.maxZ - c.minZ) / 2))));
  // OSM drew some footprints over the roadway: pull them back off the street (see fitBuildingsOffRoads)
  const surveyedBefore = surveyedBuildings.length;
  const reservedBefore = REAL_BUILDINGS.length - surveyedBefore;
  surveyedBuildings = fitBuildingsOffRoads(surveyedBuildings);
  console.info(`[buildings] ${surveyedBuildings.length} of ${surveyedBefore} surveyed buildings clear of the streets;`
    + ` ${reservedBefore} kept out of the ${KIT_LOTS.length} building kit pieces`);
  const fitStats = fitBuildingsOffRoads.stats;
  console.info(`[buildings] setbacks: ${fitStats.moved} moved, ${fitStats.trimmed} trimmed, ${fitStats.dropped} dropped`);
  const landmarkReserves = [...LANDMARK_RESERVE, ...landmarkColliders.map((c) =>
    ({ x0: c.minX, x1: c.maxX, z0: c.minZ, z1: c.maxZ, height: c.maxY ?? Infinity }))];
  const hitR = (a, x0, x1, z0, z1) => a.x0 < x1 && a.x1 > x0 && a.z0 < z1 && a.z1 > z0;
  const buildingReserves = [];
  const reserveCells = new Map();
  function addReserve(r) {
    const index = buildingReserves.length;
    buildingReserves.push(r);
    for (let ix = Math.floor(r.x0 / 128); ix <= Math.floor(r.x1 / 128); ix++) {
      for (let iz = Math.floor(r.z0 / 128); iz <= Math.floor(r.z1 / 128); iz++) {
        const key = ix + ',' + iz;
        if (!reserveCells.has(key)) reserveCells.set(key, []);
        reserveCells.get(key).push(index);
      }
    }
  }
  for (const b of surveyedBuildings) addReserve({
    x0: b.minX, x1: b.maxX, z0: b.minZ, z1: b.maxZ, height: b.height + 0.22, polygons: b.polygons
  });
  function nearbyReserves(b, padding = 0) {
    const minX = b.minX - padding, maxX = b.maxX + padding;
    const minZ = b.minZ - padding, maxZ = b.maxZ + padding;
    const found = new Set();
    for (let ix = Math.floor(minX / 128); ix <= Math.floor(maxX / 128); ix++) {
      for (let iz = Math.floor(minZ / 128); iz <= Math.floor(maxZ / 128); iz++) {
        for (const index of reserveCells.get(ix + ',' + iz) || []) {
          if (hitR(buildingReserves[index], minX, maxX, minZ, maxZ)) found.add(index);
        }
      }
    }
    return Array.from(found, (index) => buildingReserves[index]);
  }
  function overlapsParkOrLandmark(minX, maxX, minZ, maxZ) {
    const cp = CENTRAL_PARK_BOUNDS;
    if (maxX > cp.minX && minX < cp.maxX && maxZ > cp.minZ && minZ < cp.maxZ) return true;
    return LANDMARK_RESERVE.some((h) => hitR(h, minX, maxX, minZ, maxZ));
  }

  for (const r of landmarkReserves) {
    addReserve({ ...r, polygons: [{ outer: [
      { x: r.x0, z: r.z0 }, { x: r.x1, z: r.z0 }, { x: r.x1, z: r.z1 }, { x: r.x0, z: r.z1 }
    ], holes: [] }] });
  }
  function reserveFireEscape(fe) {
    const cs = Math.cos(fe.facing), sn = Math.sin(fe.facing);
    const outer = [[-1.7, -0.55], [1.7, -0.55], [1.7, 0.57], [-1.7, 0.57]].map(([x, z]) =>
      ({ x: fe.x + x * cs + z * sn, z: fe.z - x * sn + z * cs }));
    const xs = outer.map((p) => p.x), zs = outer.map((p) => p.z);
    const r = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs),
      height: 0, polygons: [{ outer, holes: [] }] };
    addReserve(r);
    return r;
  }

  function addSurveyedFireEscapes(b, detail, storey, neighbours) {
    if (!b.year || b.year >= 1945 || b.height > 30) return;
    const floors = Math.floor((b.height + 0.22) / storey);
    if (floors < 3) return;
    const landings = Math.min(floors - 1, 7), h = (landings - 1) * storey + 1;
    for (const polygon of b.polygons) {
      for (const ring of [polygon.outer, ...polygon.holes]) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], c = ring[(i + 1) % ring.length];
          const dx = c.x - a.x, dz = c.z - a.z, length = Math.hypot(dx, dz);
          if (length < 4.6) continue;
          const nx = dz / length, nz = -dx / length;
          const count = length >= 15 ? 2 : 1;
          for (let k = 0; k < count; k++) {
            const t = (k + 0.5) / count, x = a.x + dx * t, z = a.z + dz * t;
            // The clearance box starts just outside the wall, including on concave footprints.
            if (neighbours.some((r) => r.polygons.some((p) =>
              polygonBoxOverlaps(p, x + nx * 0.75, z + nz * 0.75, 1.9, 0.65, nz, nx)))) continue;
            const fe = {
              x: x + nx * 0.55, y: storey + 0.1, z: z + nz * 0.55, h, storey, landings,
              facing: Math.atan2(nx, nz)
            };
            detail.fireEscapes.push(fe);
            neighbours.push(reserveFireEscape(fe));
            if (detail.fireEscapes.length === 4) return;
          }
        }
      }
    }
  }

  const surveyedBuckets = allMaterials.map(() => []);
  const detailsToPlace = [];
  for (const b of surveyedBuildings) {
    const seed = Math.round(b.cx * 31 + b.cz * 17);
    const rand = mulberry32(seed);
    const tone = rand();
    // Near Manook Street the survey's buildings are Gubat's low painted concrete shop-houses, not Manhattan glass
    // or limestone. The tropical set covers the whole poblacion (130 m either side of the high street) and the streets
    // that run beside it (Bonifacio, 130 m too); taller outliers stay on the masonry set.
    const nearManook = manookNearest(b.cx, b.cz);
    const nearBonifacio = bonifacioNearest(b.cx, b.cz);
    const tropical = (nearManook.d < 130 || nearBonifacio.d < 130) && b.height <= 16;
    let mat;
    if (tropical) {
      const pick = Math.abs(Math.sin(b.cx * 12.9898 + b.cz * 78.233 + 4.7) * 43758.5453) % 1;
      mat = TROPICAL + Math.floor(pick * tropicalStyles.length);
    } else {
      mat = b.year && b.year < 1945 ? (tone < 0.8 ? 0 : 1)
        : b.year && b.year < 1980 ? (tone < 0.55 ? 0 : 3)
          : tone < 0.6 ? 2 : 4;
    }
    // The survey has no building-use data; choose retail independently of facade style and roof details. The Manook
    // and Bonifacio commercial strips are shopfront-heavy, the residential ends are not.
    const shopRoll = mulberry32(seed ^ 0x53544f52)();
    const strip = (nearManook.d < 26 && b.cz > -370 && b.cz < 280) || (nearBonifacio.d < 18 && b.cz > -300 && b.cz < 170);
    const storefronts = b.height >= 6 && shopRoll < (strip ? 0.78 : 0.55);
    const record = { ...b, tone, storefronts };
    surveyedBuckets[mat].push(record);
    const detail = {
      cx: b.cx, cz: b.cz, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ,
      cornices: [], waterTowers: [], hvacUnits: [], fireEscapes: [], awnings: [], scaffoldSheds: [], footprints: []
    };
    // Filled by addBuildingDetails below: shops under an awning leave the name to it (createBuildingFootprints)
    record.awnings = detail.awnings;
    const top = b.height + 0.22;
    for (const polygon of b.polygons) {
      const xs = polygon.outer.map((p) => p.x), zs = polygon.outer.map((p) => p.z);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      colliders.push({ minX, maxX, minZ, maxZ, minY: 0, maxY: top, polygon });
      detail.footprints.push({ h: top, pts: polygon.outer, holes: polygon.holes });
    }
    const neighbours = nearbyReserves(b, 6);
    if (mat < TROPICAL) addSurveyedFireEscapes(b, detail, allStoreys[mat], neighbours);
    detailsToPlace.push({ b: record, detail, masonry: mat >= TROPICAL ? false : mat < 2, rand, groundFloor: allStoreys[mat] });
    allBlocks.push(detail);
  }
  // Reserve every fire escape before placing storefronts on neighbouring buildings.
  for (const { b, detail, masonry, rand, groundFloor } of detailsToPlace) {
    const neighbours = nearbyReserves(b, 6);
    for (const reserve of addBuildingDetails(b, detail, { masonry, rand, neighbours, groundFloor })) addReserve(reserve);
    quadtree.insert(detail);
  }
  // Shop walls draw their ground floor with the storefront material, at each facade's own storey height
  group.add(createBuildingFootprints(surveyedBuckets.map((records, i) => ({ material: allMaterials[i], records,
    getNeighbours: (i < 2 || i >= TROPICAL) ? b => nearbyReserves(b, 2) : undefined, groundFloor: allStoreys[i] })),
  createStorefrontMaterial()));

  // Narrow empty lots become sitting areas with trees.
  {
    const plazas = pavedPlazaRects || [];
    const sites = parkTreeSites;
    const hit = (r, x0, x1, z0, z1) => r.minX < x1 && r.maxX > x0 && r.minZ < z1 && r.maxZ > z0;
    for (const s of (sites && sidewalkBlocks) || []) {
      const x0 = s.cx - s.w / 2;
      const x1 = s.cx + s.w / 2;
      const z0 = s.cz - s.d / 2;
      const z1 = s.cz + s.d / 2;
      if (s.cover || (s.block && (s.block.median || s.block.park > 0.6))) continue;
      const narrow = Math.min(s.w, s.d);
      if (narrow < 8 || narrow > 26 || Math.max(s.w, s.d) < 20) continue;
      if (allBlocks.some((b) => hit(b, x0 + 2, x1 - 2, z0 + 2, z1 - 2)) || plazas.some((r) => hit(r, x0, x1, z0, z1))) continue;
      if (overlapsParkOrLandmark(x0, x1, z0, z1)) continue;
      const alongX = s.w > s.d;
      const len = alongX ? s.w : s.d;
      const n = Math.max(1, Math.floor((len - 6) / 8));
      const lanes = narrow >= 15 ? [-narrow / 4, narrow / 4] : [0];
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n - 0.5;
        for (const [j, o] of lanes.entries()) {
          const u = (len - 6) * t + (j % 2) * 2;
          const x = alongX ? s.cx + u : s.cx + o;
          const z = alongX ? s.cz + o : s.cz + u;
          const h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
          sites.push({ x, y: 0, z, scale: 0.8 + h * 0.3, species: h < 0.55 ? 1 : 0, tier: 1 });
        }
      }
    }
  }

  // ============================================================================
  // SHARED INSTANCING PRIMITIVES (a unit box & transform scratch for the streamed details below)
  // ============================================================================
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const dummy = new THREE.Object3D();

  // ============================================================================
  // STREAMED ARCHITECTURAL DETAILS
  // ============================================================================
  const MAX_CORNICES = 7000;
  const MAX_WATER_TOWERS = 1400;
  const MAX_HVAC = 1600;
  const MAX_AWNINGS = 1800;
  const MAX_SHEDS = 300;

  // 1. Projecting horizontal stone cornices & parapet ledges
  const corniceMat = new THREE.MeshStandardNodeMaterial({ color: 0xc8bca6, roughness: 0.78, metalness: 0.08 });
  const corniceInst = new THREE.InstancedMesh(unitBox, corniceMat, MAX_CORNICES);
  corniceInst.castShadow = true;
  corniceInst.receiveShadow = true;
  corniceInst.frustumCulled = false;
  group.add(corniceInst);

  // 2. 3-part rooftop cedar water towers with steel hoop bands & open 4-leg steel trestle
  const woodMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.78 });
  woodMat.colorNode = Fn(() => {
    const u = uv();
    // Preserve the average width of seams and hoops when they become smaller than a pixel.
    const staveCoord = u.x.mul(28.0);
    const staveSeam = filteredPulse(fract(staveCoord), 0.46, 0.54, fwidth(staveCoord));
    const staveTone = mix(color(0x8e6343), color(0x5c3e26), staveSeam.mul(0.55));
    const bandCoord = u.y.mul(5.0);
    const isHoop = filteredPulse(fract(bandCoord), 0.42, 0.58, fwidth(bandCoord));
    return mix(staveTone, color(0x1f2328), isHoop);
  })();
  const roofCapMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b4045, roughness: 0.65, metalness: 0.3 });
  const legMat = new THREE.MeshStandardNodeMaterial({ color: 0x262b30, roughness: 0.45, metalness: 0.68 });
  const barrelGeo = new THREE.CylinderGeometry(1.65, 1.75, 3.6, 12);
  const coneGeo = new THREE.ConeGeometry(1.9, 1.5, 12);

  // Open 4-leg structural steel trestle with cross-bracing and top chime deck
  const trestleParts = [];
  const legPostGeo = new THREE.BoxGeometry(0.24, 2.75, 0.24);
  const legPositions = [
    [-1.05, 0, -1.05],
    [1.05, 0, -1.05],
    [-1.05, 0, 1.05],
    [1.05, 0, 1.05],
  ];
  for (const [lx, ly, lz] of legPositions) {
    const g = legPostGeo.clone();
    g.rotateZ(lx > 0 ? 0.08 : -0.08);
    g.rotateX(lz > 0 ? -0.08 : 0.08);
    g.translate(lx, ly, lz);
    trestleParts.push(g);
  }
  const deckRingGeo = new THREE.CylinderGeometry(1.88, 1.88, 0.22, 12);
  deckRingGeo.translate(0, 1.22, 0);
  trestleParts.push(deckRingGeo);
  const braceX1 = new THREE.BoxGeometry(2.15, 0.14, 0.14);
  braceX1.translate(0, 0.2, -1.02);
  trestleParts.push(braceX1);
  const braceX2 = new THREE.BoxGeometry(2.15, 0.14, 0.14);
  braceX2.translate(0, 0.2, 1.02);
  trestleParts.push(braceX2);
  const braceZ1 = new THREE.BoxGeometry(0.14, 0.14, 2.15);
  braceZ1.translate(-1.02, -0.45, 0);
  trestleParts.push(braceZ1);
  const braceZ2 = new THREE.BoxGeometry(0.14, 0.14, 2.15);
  braceZ2.translate(1.02, -0.45, 0);
  trestleParts.push(braceZ2);
  const riserPipe = new THREE.CylinderGeometry(0.24, 0.24, 2.6, 8);
  trestleParts.push(riserPipe);
  const legsGeo = mergeGeometries(trestleParts, false);

  const barrelInst = new THREE.InstancedMesh(barrelGeo, woodMat, MAX_WATER_TOWERS);
  const coneInst = new THREE.InstancedMesh(coneGeo, roofCapMat, MAX_WATER_TOWERS);
  const legsInst = new THREE.InstancedMesh(legsGeo, legMat, MAX_WATER_TOWERS);
  barrelInst.castShadow = barrelInst.receiveShadow = true;
  coneInst.castShadow = coneInst.receiveShadow = true;
  legsInst.castShadow = legsInst.receiveShadow = true;
  barrelInst.frustumCulled = coneInst.frustumCulled = legsInst.frustumCulled = false;
  group.add(legsInst, barrelInst, coneInst);

  // 3. Rooftop mechanical penthouses & HVAC chillers with top exhaust fans & side louvers
  const hvacMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.52, metalness: 0.45 });
  hvacMat.colorNode = Fn(() => {
    const u = uv();
    const isTop = step(0.7, normalWorldGeometry.y);
    const fan1 = length(u.sub(vec2(0.3, 0.5)));
    const fan2 = length(u.sub(vec2(0.7, 0.5)));
    const fanDist = min(fan1, fan2);
    const inFanWell = smoothstep(0.19, 0.17, fanDist);
    // Average subpixel slats and fan rings instead of letting them shimmer at a distance.
    const fanCoord = fanDist.mul(16.0);
    const fanRing = filteredPulse(fract(fanCoord), 0.4835, 0.5165, fwidth(fanCoord)).mul(inFanWell);
    const topCol = mix(color(0x889098), color(0x1b2026), inFanWell.mul(0.82).sub(fanRing.mul(0.45)));

    const inLouverBox = step(0.12, u.x).mul(step(u.x, 0.88)).mul(step(0.18, u.y)).mul(step(u.y, 0.82));
    const slatCoord = u.y.mul(14.0);
    const louverSlat = filteredPulse(fract(slatCoord), 0.45, 1.0, fwidth(slatCoord)).mul(inLouverBox);
    const panelSeam = smoothstep(0.03, 0.0, abs(fract(u.x.mul(3.0)).sub(0.5)));
    const sideCol = mix(color(0x7c848c), color(0x282e36), max(louverSlat.mul(0.72), panelSeam.mul(0.35)));
    return mix(sideCol, topCol, isTop);
  })();
  const hvacInst = new THREE.InstancedMesh(unitBox, hvacMat, MAX_HVAC);
  hvacInst.castShadow = hvacInst.receiveShadow = true;
  hvacInst.frustumCulled = false;
  group.add(hvacInst);

  // 4. Instanced fire escapes: real steps nearby, lightweight silhouettes in the distance.
  const fireEscapeSystem = createFireEscapes(group);

  // 5. Ground-floor shop awnings and projecting blade signs, hung on the shops the storefront material paints, and the
  //    lights under the nearest awnings
  const storefrontDetails = createStorefrontDetails(group, scene, MAX_AWNINGS);

  // 6. Sidewalk construction scaffolding sheds
  const shedMat = new THREE.MeshStandardNodeMaterial({ color: 0x214f37, roughness: 0.6, metalness: 0.25 });
  const shedInst = new THREE.InstancedMesh(unitBox, shedMat, MAX_SHEDS);
  shedInst.castShadow = shedInst.receiveShadow = true;
  shedInst.frustumCulled = false;
  group.add(shedInst);

  // ============================================================================
  // STREAMING AROUND THE PLAYER / CAMERA
  // ============================================================================
  let lastStreamX = Infinity;
  let lastStreamZ = Infinity;
  const STREAM_RADIUS = 560; // High-detail architectural radius around player in meters

  // Streaming rewrites only the active prefix; unused pool capacity need not cross the GPU queue.
  function flagRange(attribute, count) {
    if (count === 0) return;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  function update(focusX, focusZ, force = false) {
    const dx = focusX - lastStreamX;
    const dz = focusZ - lastStreamZ;
    if (!force && (dx * dx + dz * dz) < 324) {
      // Player moved less than 18m since last Quadtree stream update
      return;
    }
    lastStreamX = focusX;
    lastStreamZ = focusZ;

    const nearbyBlocks = quadtree.queryRange(focusX, focusZ, STREAM_RADIUS);
    // Sort closest blocks first so if any pool hits capacity, closest blocks around the player always win
    nearbyBlocks.sort((a, b) => {
      const da = (a.cx - focusX) * (a.cx - focusX) + (a.cz - focusZ) * (a.cz - focusZ);
      const db = (b.cx - focusX) * (b.cx - focusX) + (b.cz - focusZ) * (b.cz - focusZ);
      return da - db;
    });

    let corniceCount = 0;
    let wtCount = 0;
    let hvacCount = 0;
    fireEscapeSystem.begin(focusX, focusZ);
    let awningBlocks = 0;
    let shedCount = 0;
    storefrontDetails.begin();

    for (const blk of nearbyBlocks) {
      const collectNearLights = blk.awnings.length > 0 && awningBlocks++ < 20;

      // 1. Stone cornices & setback ledges, hung just below their roof line (top 0.1h under it, so no two ledges or
      //    roofs share a plane) so roofs & terraces keep their own roofing instead of a stone lid
      for (let i = 0; i < blk.cornices.length && corniceCount < MAX_CORNICES; i++) {
        const c = blk.cornices[i];
        dummy.rotation.set(0, c.ry || 0, 0);
        dummy.position.set(c.x, c.y - c.h * 0.6, c.z);
        dummy.scale.set(c.w, c.h, c.d);
        dummy.updateMatrix();
        corniceInst.setMatrixAt(corniceCount++, dummy.matrix);
      }

      // 2. Rooftop cedar water towers
      for (let i = 0; i < blk.waterTowers.length && wtCount < MAX_WATER_TOWERS; i++) {
        const wt = blk.waterTowers[i];
        dummy.rotation.set(0, wt.ry || 0, 0);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(wt.x, wt.y + 1.3, wt.z);
        dummy.updateMatrix();
        legsInst.setMatrixAt(wtCount, dummy.matrix);

        dummy.position.set(wt.x, wt.y + 4.2, wt.z);
        dummy.updateMatrix();
        barrelInst.setMatrixAt(wtCount, dummy.matrix);

        dummy.position.set(wt.x, wt.y + 6.7, wt.z);
        dummy.updateMatrix();
        coneInst.setMatrixAt(wtCount, dummy.matrix);
        wtCount++;
      }

      // 3. Rooftop HVAC & mechanical bulkheads
      for (let i = 0; i < blk.hvacUnits.length && hvacCount < MAX_HVAC; i++) {
        const u = blk.hvacUnits[i];
        dummy.rotation.set(0, u.ry || 0, 0);
        dummy.position.set(u.x, u.y + u.h * 0.5, u.z);
        dummy.scale.set(u.w, u.h, u.d);
        dummy.updateMatrix();
        hvacInst.setMatrixAt(hvacCount++, dummy.matrix);
      }

      // 4. Wrought-iron fire escapes
      for (const fe of blk.fireEscapes) fireEscapeSystem.add(fe);

      // 5. Shop awnings & blade signs
      for (let i = 0; i < blk.awnings.length; i++) {
        if (!storefrontDetails.add(blk.awnings[i], collectNearLights)) break;
      }

      // 6. Sidewalk construction sheds
      for (let i = 0; i < blk.scaffoldSheds.length && shedCount < MAX_SHEDS; i++) {
        const s = blk.scaffoldSheds[i];
        dummy.rotation.set(0, s.ry || 0, 0);
        dummy.position.set(s.x, s.y + 3.6, s.z);
        dummy.scale.set(s.w, 0.85, s.d);
        dummy.updateMatrix();
        shedInst.setMatrixAt(shedCount++, dummy.matrix);
      }
    }
    dummy.rotation.set(0, 0, 0);

    corniceInst.count = corniceCount;
    flagRange(corniceInst.instanceMatrix, corniceCount);

    legsInst.count = wtCount;
    barrelInst.count = wtCount;
    coneInst.count = wtCount;
    flagRange(legsInst.instanceMatrix, wtCount);
    flagRange(barrelInst.instanceMatrix, wtCount);
    flagRange(coneInst.instanceMatrix, wtCount);

    hvacInst.count = hvacCount;
    flagRange(hvacInst.instanceMatrix, hvacCount);

    fireEscapeSystem.end();

    storefrontDetails.end();

    shedInst.count = shedCount;
    flagRange(shedInst.instanceMatrix, shedCount);
  }

  // Initial quadtree stream centred on the town centre (the player's own position drives it from the first frame)
  update(0, 62, true);

  scene.add(group);
  return {
    group,
    colliders,
    allBlocks,
    update,
    updateLights: storefrontDetails.updateLights
  };
}

export { buildCityBlocks };
