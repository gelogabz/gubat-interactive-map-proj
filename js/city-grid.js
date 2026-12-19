import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ISLAND_BOUNDS, MANHATTAN_COASTLINE, BLOCKS, ROADS } from './city-config.js';
import {
  createRoadSurfaceMaterial,
  createSidewalkMaterial,
  createCurbMaterial,
  createWaterMaterial,
  createGroundMaterial,
  createSandMaterial,
  createParkLawnMaterial,
  createParkPavingMaterial
} from './tsl-materials.js';
import { createRoadPaintChunkBuilder } from './road-paint.js';
import { pointInPolygon, polygonArea, polygonBounds } from './polygon.js';
import { batchStaticGroupMeshes, geometryFromArrays } from './batching.js';
import { GEO } from './gubat-geodata.js';

// Gubat's ground: Gubat Bay, the land's seawall & roadway deck, and the raised sidewalk islands (curbs) the roads run
// between. Boroughs, islands, piers, Central Park & the numbered-street furniture are all absent here.
//
// Live construction data consumed by the building and street-detail builders after buildCityGrid().
let centralParkClearings;
let parkTreeSites;
let parkLampSites;
let pavedPlazaRects;
let sidewalkBlocks;
let streetGroundSurfaces = [];

// Raised surfaces (park paving, the Christ The King Park lawn) that stand above the sidewalk, and the ground queries
// that follow them
function addStreetGround(poly, height) {
  streetGroundSurfaces.push({ poly, height, ...polygonBounds(poly) });
}

function createWorldXZShape(pts) {
  const shape = new THREE.Shape();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i === 0) shape.moveTo(p.x, -p.z);
    else shape.lineTo(p.x, -p.z);
  }
  shape.closePath();
  return shape;
}

function createExtrudedPolygonMesh(pts, bottomY, height, material, receiveShadow = true, castShadow = false) {
  const shape = createWorldXZShape(pts);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 1
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bottomY, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = receiveShadow;
  mesh.castShadow = castShadow;
  return mesh;
}

function createFlatPolygonMesh(pts, y, material, receiveShadow = true) {
  const shape = createWorldXZShape(pts);
  const geo = new THREE.ShapeGeometry(shape, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = receiveShadow;
  return mesh;
}

/** A simple polygon ([{x, z}], either winding) offset inward by d with mitred corners (miters clamped to 3d) */
function offsetPolygonInward(pts, d) {
  const n = pts.length;
  if (n < 3) return null;
  const area = polygonArea(pts);
  const s = area > 0 ? 1 : -1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n];
    const q = pts[i];
    const r = pts[(i + 1) % n];
    let ax = q.x - p.x, az = q.z - p.z;
    let bx = r.x - q.x, bz = r.z - q.z;
    const la = Math.hypot(ax, az) || 1e-9;
    const lb = Math.hypot(bx, bz) || 1e-9;
    ax /= la; az /= la; bx /= lb; bz /= lb;
    const n1x = -az * s, n1z = ax * s;
    const n2x = -bz * s, n2z = bx * s;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { out.push({ x: q.x + n1x * d, z: q.z + n1z * d }); continue; }
    mx /= ml; mz /= ml;
    const len = Math.min(3 * d, d / Math.max(1e-3, mx * n1x + mz * n1z));
    out.push({ x: q.x + mx * len, z: q.z + mz * len });
  }
  const a2 = polygonArea(out);
  return a2 * area > 0 && Math.abs(a2) < Math.abs(area) ? out : null;
}

/**
 * A road centreline as one flat ribbon polygon: every vertex offset to both kerbs, mitred at the bends (so the
 * asphalt of consecutive roads meets at a junction instead of leaving a wedge of ground between them).
 */
function roadRibbon(pts, half) {
  const n = pts.length;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[i > 0 ? i - 1 : i];
    const b = pts[i + 1 < n ? i + 1 : i];
    let ax = p.x - a.x, az = p.z - a.z;
    let bx = b.x - p.x, bz = b.z - p.z;
    const la = Math.hypot(ax, az) || 1e-9;
    const lb = Math.hypot(bx, bz) || 1e-9;
    ax /= la; az /= la; bx /= lb; bz /= lb;
    const n1x = -az, n1z = ax;
    const n2x = -bz, n2z = bx;
    let mx = n1x + n2x, mz = n1z + n2z;
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) { mx = n1x; mz = n1z; } else { mx /= ml; mz /= ml; }
    const scale = Math.min(3, 1 / Math.max(0.35, mx * n1x + mz * n1z));
    left.push({ x: p.x + mx * half * scale, z: p.z + mz * half * scale });
    right.push({ x: p.x - mx * half * scale, z: p.z - mz * half * scale });
  }
  right.reverse();
  return [...left, ...right];
}

/**
 * Builds Gubat's ground: the sea, the seawall bulkhead, the land as ground, every road as an asphalt ribbon, the
 * fishponds, and the raised sidewalk islands (city-config.js BLOCKS). Returns the sidewalk strips the roads are
 * bounded by, the ground footprints traffic must keep clear of, and the shared road-marking builder.
 */
function buildCityGrid(scene) {
  streetGroundSurfaces = [];
  const group = new THREE.Group();
  group.name = 'GubatCityGrid';

  const dummy = new THREE.Object3D();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  // Ground footprints that traffic and pedestrians must keep clear of
  const footprints = [];
  const addFootprint = (x, z, w, d) => footprints.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });

  // Static sub-meshes merged by material, in batches small enough to stay one draw call each
  const mergeInto = (geos, mat, cast = false) => {
    for (let i = 0; i < geos.length; i += 400) {
      const m = new THREE.Mesh(mergeGeometries(geos.slice(i, i + 400), false), mat);
      m.receiveShadow = true;
      m.castShadow = cast;
      group.add(m);
    }
  };

  // 1. GUBAT BAY
  const waterMat = createWaterMaterial();
  const waterGeo = new THREE.PlaneGeometry(60000, 60000, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(0, ISLAND_BOUNDS.waterLevel, -50);
  group.add(waterMesh);

  // 2. THE BEACH: Gubat Bay is a beachfront, not a walled harbour. A wide band of sand runs along the coast — inland
  //    over the ground, and out under the water so the land's edge is the sand's own slope rather than a quay wall
  const sandMat = createSandMaterial(ISLAND_BOUNDS.waterLevel - 0.3, 0.09);
  {
    const ring = MANHATTAN_COASTLINE;
    const coast = ring.map((p) => [p.x, p.z]);
    const inner = [];
    const outer = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const a = ring[(i + ring.length - 1) % ring.length];
      const b = ring[(i + 1) % ring.length];
      let ax = p.x - a.x, az = p.z - a.z;
      let bx = b.x - p.x, bz = b.z - p.z;
      const la = Math.hypot(ax, az) || 1e-9;
      const lb = Math.hypot(bx, bz) || 1e-9;
      ax /= la; az /= la; bx /= lb; bz /= lb;
      let nx = -(az + bz), nz = ax + bx;
      const nl = Math.hypot(nx, nz) || 1e-9;
      nx /= nl; nz /= nl;
      if (!pointInPolygon(ring, p.x + nx * 3, p.z + nz * 3)) { nx = -nx; nz = -nz; }
      inner.push([p.x + nx * 35, p.z + nz * 35]);
      outer.push([p.x - nx * 8, p.z - nz * 8]);
    }
    const sandStrip = (aPts, bPts, ya, yb) => {
      const pos = [], nor = [], uv = [];
      for (let i = 0; i < aPts.length; i++) {
        const j = (i + 1) % aPts.length;
        for (const [p, y] of [[aPts[i], ya], [aPts[j], ya], [bPts[j], yb], [aPts[i], ya], [bPts[j], yb], [bPts[i], yb]]) {
          pos.push(p[0], y, p[1]);
          nor.push(0, 1, 0);
          uv.push(0, 0);
        }
      }
      return geometryFromArrays(pos, nor, uv);
    };
    const upper = new THREE.Mesh(sandStrip(inner, coast, 0.09, 0.02), sandMat);
    const lower = new THREE.Mesh(sandStrip(coast, outer, 0.02, ISLAND_BOUNDS.waterLevel - 0.3), sandMat);
    upper.receiveShadow = lower.receiveShadow = true;
    group.add(upper, lower);
  }

  // 3. THE TOWN GROUND, every roadway as an asphalt ribbon, the fishponds, and the raised sidewalks
  const roadMat = createRoadSurfaceMaterial();
  const groundMat = createGroundMaterial();
  group.add(createFlatPolygonMesh(MANHATTAN_COASTLINE, 0.0, groundMat, true));

  // 2a. ROADWAYS: every real road centreline (city-config.js ROADS) as an asphalt ribbon on the ground, so a street
  //     reads as a street even where no block (sidewalk island) was kept beside it
  const ROAD_Y = 0.012;
  const ribbonGeos = [];
  for (const r of ROADS) {
    if (r.pts.length < 2) continue;
    const ribbon = roadRibbon(r.pts, Math.max(r.w, 7) * 0.5); // the same width the block raster kept clear
    if (ribbon.length >= 3) ribbonGeos.push(createFlatPolygonMesh(ribbon, ROAD_Y, roadMat, true).geometry);
  }
  mergeInto(ribbonGeos, roadMat);

  // 2b. FISHPONDS, PONDS & THE RIVER (city-config.js GEO.water): flat water on the deck, inside a low kerb bank
  const WATER_Y = 0.06;
  const toPts = (flat) => {
    const out = [];
    for (let i = 0; i < flat.length; i += 2) out.push({ x: flat[i], z: flat[i + 1] });
    return out;
  };
  for (const [, flat] of GEO.water) group.add(createFlatPolygonMesh(toPts(flat), WATER_Y, waterMat, true));

  // 3. RAISED SIDEWALKS & GRANITE CURBSTONES: every curb island between the roadways (city-config.js BLOCKS)
  const sidewalkMat = createSidewalkMaterial();
  const curbMat = createCurbMaterial();
  const blockSidewalks = []; // { cx, cz, w, d, block } axis-aligned slabs (irregular islands: their lot cover)
  const roadSidewalks = []; // the curbs road-network.js bounds the roads with
  const slabGeos = [];
  const curbGeos = [];
  const SW_TOP = 0.22;
  for (const b of BLOCKS) {
    if (b.rect) {
      const slab = { cx: (b.minX + b.maxX) * 0.5, cz: (b.minZ + b.maxZ) * 0.5, w: b.maxX - b.minX, d: b.maxZ - b.minZ, block: b };
      blockSidewalks.push(slab);
      if (b.median) addFootprint(slab.cx, slab.cz, slab.w, slab.d);
      else roadSidewalks.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
    } else {
      // curb (granite) ring under a sidewalk slab inset by 0.25 m, like the instanced pair above
      curbGeos.push(createExtrudedPolygonMesh(b.poly, 0.0, 0.18, curbMat).geometry);
      const inner = offsetPolygonInward(b.poly, 0.25);
      if (inner) slabGeos.push(createExtrudedPolygonMesh(inner, 0.03, SW_TOP - 0.03, sidewalkMat).geometry);
      // rect cover for the consumers that work on rectangles: the lot rects grown back out to the curb
      for (const [x0, x1, z0, z1] of b.rects) {
        const r = { minX: x0 - 4.4, maxX: x1 + 4.4, minZ: z0 - 4.4, maxZ: z1 + 4.4 };
        blockSidewalks.push({ cx: (r.minX + r.maxX) * 0.5, cz: (r.minZ + r.maxZ) * 0.5, w: r.maxX - r.minX, d: r.maxZ - r.minZ, block: b, cover: true });
        roadSidewalks.push(r);
      }
      if (b.median) addFootprint((b.minX + b.maxX) * 0.5, (b.minZ + b.maxZ) * 0.5, b.maxX - b.minX, b.maxZ - b.minZ);
    }
  }
  mergeInto(curbGeos, curbMat, false);
  mergeInto(slabGeos, sidewalkMat);

  const rectSlabs = blockSidewalks.filter((s) => !s.cover);
  if (rectSlabs.length) {
    const swInstanced = new THREE.InstancedMesh(unitBox, sidewalkMat, rectSlabs.length);
    const curbInstanced = new THREE.InstancedMesh(unitBox, curbMat, rectSlabs.length);
    swInstanced.receiveShadow = true;
    curbInstanced.receiveShadow = true;
    rectSlabs.forEach((blk, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.position.set(blk.cx, 0.125, blk.cz);
      dummy.scale.set(blk.w - 0.5, 0.19, blk.d - 0.5);
      dummy.updateMatrix();
      swInstanced.setMatrixAt(i, dummy.matrix);

      dummy.position.set(blk.cx, 0.095, blk.cz);
      dummy.scale.set(blk.w, 0.17, blk.d);
      dummy.updateMatrix();
      curbInstanced.setMatrixAt(i, dummy.matrix);
    });
    swInstanced.instanceMatrix.needsUpdate = true;
    curbInstanced.instanceMatrix.needsUpdate = true;
    group.add(swInstanced, curbInstanced);
  }

  // Park & plaza tree and lamp sites, read by street-details.js after the city grid is built
  centralParkClearings = null;
  parkTreeSites = [];
  parkLampSites = [];
  pavedPlazaRects = [];
  sidewalkBlocks = blockSidewalks;

  // 5. CHRIST THE KING PARK (city-config.js GEO.landmarks): granite apron, a lawn with trees, and lamps
  const park = GEO.landmarks['Christ The King Park'];
  if (park) {
    const ring = toPts(park.ring);
    const lawnMat = createParkLawnMaterial();
    group.add(createExtrudedPolygonMesh(ring, 0.0, 0.24, curbMat, true, false));
    const apron = offsetPolygonInward(ring, 0.4);
    if (apron) group.add(createExtrudedPolygonMesh(apron, 0.0, 0.24, createParkPavingMaterial(), true, false));
    const lawn = offsetPolygonInward(ring, 4.5);
    if (lawn) {
      group.add(createExtrudedPolygonMesh(lawn, 0.24, 0.18, lawnMat, true, false));
      addStreetGround(lawn, 0.42);
      const b = polygonBounds(lawn);
      for (let gx = b.minX + 3; gx <= b.maxX - 3; gx += 9) {
        for (let gz = b.minZ + 3; gz <= b.maxZ - 3; gz += 9) {
          const x = gx + (Math.sin(gx * 12.9898 + gz * 78.233) * 0.5 + 0.5) * 4 - 2;
          const z = gz + (Math.sin(gz * 7.233 + gx * 39.425) * 0.5 + 0.5) * 4 - 2;
          if (!pointInPolygon(lawn, x, z)) continue;
          const r = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
          parkTreeSites.push({ x, y: 0.42, z, scale: 0.8 + r * 0.25, species: r < 0.55 ? 1 : 0 });
        }
      }
      for (const [px, pz] of [[b.minX + 2, b.minZ + 2], [b.maxX - 2, b.minZ + 2], [b.minX + 2, b.maxZ - 2], [b.maxX - 2, b.maxZ - 2]]) {
        parkLampSites.push({ x: px, y: 0.24 + 4.17, z: pz });
      }
      pavedPlazaRects.push(b);
    }
    addFootprint((park.x), (park.z), park.w, park.d);
  }

  // Road markings, built once the traffic network is known (main.js buildRoadPaint)
  const roadPaint = createRoadPaintChunkBuilder('RoadMarkings');

  // Batch static sub-meshes by material to reduce per-frame WebGPU draw calls
  batchStaticGroupMeshes(group, new Set([waterMat, roadMat, groundMat]));

  scene.add(group);
  return { group, sidewalks: roadSidewalks, footprints, highwayLanes: [], colliders: [], roadPaint };
}

export {
  buildCityGrid,
  centralParkClearings,
  parkTreeSites,
  parkLampSites,
  pavedPlazaRects,
  sidewalkBlocks
};
