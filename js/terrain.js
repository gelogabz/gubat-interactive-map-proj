// js/terrain.js — the ground around the town, from SRTM 30 m (stage 1 of the terrain work).
//
// The town itself stays flat: the DEM says the poblacion spans 2–12 m over 1.5 km, so the existing flat plate is
// already truthful, and every road, building, tree, prop, vehicle and pedestrian in the scene is placed against it.
// What was missing is everything around the town:
//
//   * the inland hills — 30–100 m, starting about 3 km west, inside the land ring;
//   * the horizon — the ridges and Mount Bulusan, 1,491 m, 17 km to the south-west, from a coarse grid 30 km out.
//
// The near mesh sits *over* the flat plate and is drawn only where the ground actually rises, so the coastline, the
// beach, the fishponds and the whole town keep their exact geometry. Where a roadway runs, the ground is held level
// (a road is cut into the land, not buried by it) and it climbs to the real hills over a few hundred metres either
// side — which is also why no road ribbon, marking or building has to move.

import * as THREE from 'three/webgpu';
import { GEO } from './gubat-geodata.js';
import { MANHATTAN_COASTLINE, roadClearance } from './city-config.js';
import { pointInPolygon } from './polygon.js';
import { createGroundMaterial, createFarTerrainMaterial } from './tsl-materials.js';
import { NEAR, FAR, terrainHeightAt } from './terrain-geodata.js';
import { REAL_BUILDINGS } from './building-geodata.js';

const TOWN_BASE = 2.5;  // the town's own level in SRTM: everything is measured from it, so the town maps to 0
const CORRIDOR = 70;    // m either side of a roadway kept level — its graded shoulders
const RISE = 120;       // m over which the ground climbs from those shoulders to the real hills
const PAD = 30;         // m around a building kept level: a house stands on a pad, not on a slope
const PAD_RISE = 70;    // m over which the ground climbs away from that pad
const COAST = 260;      // m inland over which the shore stays level: the beach and the bay's edge
const POND = 120;       // m around a water body, which has to stay at its own level
const SKIP = 0.3;       // m of relief below which nothing is drawn — the flat plate underneath already covers it
const MASK_CELL = 100;  // m: how finely the "keep this level" mask is sampled

const smoothstep = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance from a point to a polyline, in metres (used for the coast) */
function distanceToRing(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len));
    const d = Math.hypot(a.x + t * dx - x, a.z + t * dz - z);
    if (d < best) best = d;
  }
  return best;
}

/** Water bodies as bounding boxes first, so only the few near a point are measured */
function waterBoxes() {
  const boxes = [];
  for (const [, flat] of GEO.water) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      minX = Math.min(minX, flat[i]); maxX = Math.max(maxX, flat[i]);
      minZ = Math.min(minZ, flat[i + 1]); maxZ = Math.max(maxZ, flat[i + 1]);
    }
    boxes.push({ minX, maxX, minZ, maxZ });
  }
  return boxes;
}

/**
 * The surveyed footprints, bucketed by centre so the mask can ask "how far is the nearest building" cheaply. A house
 * on a slope is a house half buried: every footprint gets a level pad, and the ground climbs away from it.
 */
function buildingIndex(cell = 128) {
  const buckets = new Map();
  for (const b of REAL_BUILDINGS) {
    const key = `${Math.floor(b.cx / cell)},${Math.floor(b.cz / cell)}`;
    const list = buckets.get(key);
    if (list) list.push(b); else buckets.set(key, [b]);
  }
  return { buckets, cell };
}

function distanceToBuilding(index, x, z) {
  const { buckets, cell } = index;
  const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
  const reach = PAD + PAD_RISE;
  let best = Infinity;
  const span = Math.ceil(reach / cell);
  for (let ix = cx - span; ix <= cx + span; ix++) {
    for (let iz = cz - span; iz <= cz + span; iz++) {
      const list = buckets.get(`${ix},${iz}`);
      if (!list) continue;
      for (const b of list) {
        const d = Math.max(b.minX - x, x - b.maxX, 0, b.minZ - z, z - b.maxZ, 0);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

/**
 * How much of the real relief to show at a point: 0 where the ground must stay as it is (over a roadway, along the
 * shore, around a pond, under a house), 1 out in the hills. Sampled into a grid once, then read bilinearly.
 */
function buildReliefMask() {
  const cols = Math.ceil((NEAR.maxX - NEAR.minX) / MASK_CELL) + 1;
  const rows = Math.ceil((NEAR.maxZ - NEAR.minZ) / MASK_CELL) + 1;
  const mask = new Float32Array(cols * rows);
  const ponds = waterBoxes();
  const houses = buildingIndex();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = NEAR.minX + c * MASK_CELL, z = NEAR.minZ + r * MASK_CELL;
      let w = pointInPolygon(MANHATTAN_COASTLINE, x, z) ? 1 : 0; // the sea is the water plane's business
      if (w > 0) w = smoothstep(CORRIDOR, RISE, roadClearance(x, z, RISE));
      if (w > 0) w *= smoothstep(PAD, PAD + PAD_RISE, distanceToBuilding(houses, x, z));
      if (w > 0) w *= smoothstep(0, COAST, distanceToRing(MANHATTAN_COASTLINE, x, z));
      if (w > 0) {
        for (const b of ponds) {
          if (x < b.minX - POND || x > b.maxX + POND || z < b.minZ - POND || z > b.maxZ + POND) continue;
          const d = Math.max(b.minX - x, x - b.maxX, 0, b.minZ - z, z - b.maxZ, 0);
          w *= smoothstep(0, POND, d);
          if (w <= 0) break;
        }
      }
      mask[r * cols + c] = w;
    }
  }
  return { cols, rows, mask };
}

/** Metres the ground rises above the town's own level at a world point */
function makeReliefAt(grid) {
  const { cols, rows, mask } = grid;
  const sample = (x, z) => {
    const fx = (x - NEAR.minX) / MASK_CELL, fz = (z - NEAR.minZ) / MASK_CELL;
    // Past the town's box we are outside the land ring as well: full relief, but the shore stays level as it does inside
    if (fx < 0 || fz < 0 || fx > cols - 1 || fz > rows - 1) return smoothstep(0, COAST, distanceToRing(MANHATTAN_COASTLINE, x, z));
    const c0 = Math.min(cols - 2, Math.floor(fx)), r0 = Math.min(rows - 2, Math.floor(fz));
    const tx = fx - c0, tz = fz - r0;
    const at = (r, c) => mask[r * cols + c];
    return (at(r0, c0) * (1 - tx) + at(r0, c0 + 1) * tx) * (1 - tz) + (at(r0 + 1, c0) * (1 - tx) + at(r0 + 1, c0 + 1) * tx) * tz;
  };
  return (x, z) => {
    const w = sample(x, z);
    if (w <= 0.001) return 0;
    return Math.max(0, terrainHeightAt(x, z) - TOWN_BASE) * w;
  };
}

/** A displaced grid mesh over `grid`, keeping only the cells where the ground actually rises */
function terrainMesh(grid, reliefAt, material, keep) {
  const cols = Math.floor((grid.maxX - grid.minX) / grid.cell) + 1;
  const rows = Math.floor((grid.maxZ - grid.minZ) / grid.cell) + 1;
  const heights = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) heights[r * cols + c] = reliefAt(grid.minX + c * grid.cell, grid.minZ + r * grid.cell);
  }
  const position = [];
  const index = [];
  const vertex = new Map();
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const h = [heights[r * cols + c], heights[r * cols + c + 1], heights[(r + 1) * cols + c], heights[(r + 1) * cols + c + 1]];
      if (!keep(h, grid, c, r)) continue;
      const ids = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]].map(([rr, cc]) => {
        const key = rr * cols + cc;
        let id = vertex.get(key);
        if (id === undefined) {
          id = position.length / 3;
          vertex.set(key, id);
          position.push(grid.minX + cc * grid.cell, heights[key], grid.minZ + rr * grid.cell);
        }
        return id;
      });
      index.push(ids[0], ids[2], ids[1], ids[0], ids[3], ids[2]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = grid === NEAR ? 'GubatNearTerrain' : 'GubatFarTerrain';
  return mesh;
}

/**
 * Builds the terrain around the town. Returns the relief query so anything else that wants to sit on the ground can
 * ask for it (nothing does yet: stage 1 keeps every existing placement flat, on purpose).
 */
function buildTerrain(scene) {
  const group = new THREE.Group();
  group.name = 'GubatTerrain';
  const reliefAt = makeReliefAt(buildReliefMask());

  // 1. The hills: a 40 m grid over the world, drawn only where the ground rises above the flat plate it sits on
  const rising = (grid, c, r) => reliefAt(grid.minX + (c + 0.5) * grid.cell, grid.minZ + (r + 0.5) * grid.cell) > SKIP;
  const near = terrainMesh(NEAR, reliefAt, createGroundMaterial(), (h, grid, c, r) => rising(grid, c, r));
  group.add(near);

  // 2. The horizon: the same relief on a 400 m grid, only outside the near grid (which already covers the middle) and
  //    only where it is land — the sea is the water plane's business
  const far = terrainMesh(FAR, reliefAt, createFarTerrainMaterial(), (h, grid, c, r) => {
    const x = grid.minX + (c + 0.5) * grid.cell, z = grid.minZ + (r + 0.5) * grid.cell;
    if (!rising(grid, c, r)) return false;
    // everything outside the land ring: inside it the 40 m grid is the better surface, and the two never overlap
    return !pointInPolygon(MANHATTAN_COASTLINE, x, z);
  });
  group.add(far);

  scene.add(group);
  return { group, near, far, reliefAt };
}

/**
 * How far the nearest surveyed footprint is, in metres — the beach uses it to stop at the first house, the same way it
 * stops at the first street or the first fishpond.
 */
let footprintIndex = null;
function nearestBuildingDistance(x, z) {
  if (!footprintIndex) footprintIndex = buildingIndex();
  return distanceToBuilding(footprintIndex, x, z);
}

/** Metres the ground rises above the town's own level — what anything standing on the land has to be lifted by */
let landRelief = null;
function landReliefAt(x, z) {
  if (!landRelief) landRelief = makeReliefAt(buildReliefMask());
  return landRelief(x, z);
}

export { buildTerrain, nearestBuildingDistance, landReliefAt };
