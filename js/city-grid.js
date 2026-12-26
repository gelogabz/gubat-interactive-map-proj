import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ISLAND_BOUNDS, MANHATTAN_COASTLINE, BLOCKS, ROADS, roadClearance, SIDEWALK_WIDTH } from './city-config.js';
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
import { terrainHeightAt } from './terrain-geodata.js';
import { nearestBuildingDistance } from './terrain.js';

// Gubat's ground: Gubat Bay, the land's seawall & roadway deck, and the raised sidewalk islands (curbs) the roads run
// between. Boroughs, islands, piers, Central Park & the numbered-street furniture are all absent here.
//
// Live construction data consumed by the building and street-detail builders after buildCityGrid().
let centralParkClearings;
let parkTreeSites;
let beachInnerEdge; // the beach's inland edge ([{x, z}]): trees stop here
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

function extrudeShape(shape, bottomY, height, material, receiveShadow = true, castShadow = false) {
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

function createExtrudedPolygonMesh(pts, bottomY, height, material, receiveShadow = true, castShadow = false) {
  return extrudeShape(createWorldXZShape(pts), bottomY, height, material, receiveShadow, castShadow);
}

/** A polygon ring extruded from `bottomY`: `hole` is the inner ring cut out of it (a curbstone ring, say) */
function createExtrudedRingMesh(outer, hole, bottomY, height, material, receiveShadow = true, castShadow = false) {
  const shape = createWorldXZShape(outer);
  if (hole) shape.holes.push(createWorldXZShape(hole));
  return extrudeShape(shape, bottomY, height, material, receiveShadow, castShadow);
}

/**
 * A block's raised sidewalk band: the flat strip at `y` between `outer` (the ring just inside the curbstone) and
 * `inner` (the ring at the back of the band), the outer lip that steps down to the curbstone top (`lipBottomY`), and
 * the inner drop from the band down to the lot ground (`innerBottomY`). Both rings have the same vertex count & order
 * (offsetPolygonInward keeps them). uv = (metres from the kerb line, metres along the kerb), so the pavers run with the
 * kerb and the concrete banding squares up with the corners.
 */
function createSidewalkBandGeometry(outer, inner, y, lipBottomY, innerBottomY, uOuter, uInner) {
  const n = outer.length;
  const positions = [], uvs = [], indices = [];
  const arcOf = (ring) => {
    const arc = [0];
    for (let i = 1; i <= n; i++) {
      const a = ring[i - 1], b = ring[i % n];
      arc.push(arc[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    return arc;
  };
  const arcOut = arcOf(outer), arcIn = arcOf(inner);
  const CCW = polygonArea(outer) > 0; // signed area in (x, z): +1 means interior is left of each edge
  // quad(p0, p1, p2, p3): triangles (p0, p1, p2) and (p1, p3, p2), flipped when their normal misses `want`
  const quad = (pts, uv, want) => {
    const [a, b, c] = pts;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const flip = nx * want[0] + ny * want[1] + nz * want[2] < 0;
    const o = positions.length / 3;
    for (const p of pts) positions.push(p[0], p[1], p[2]);
    for (const t of uv) uvs.push(t[0], t[1]);
    if (flip) indices.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    else indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = outer[i], b = outer[j], c = inner[i], d = inner[j];
    const ex = b.x - a.x, ez = b.z - a.z;
    const outward = CCW ? [ez, 0, -ex] : [-ez, 0, ex];
    // top strip: outer ring -> inner ring, facing up
    quad([[a.x, y, a.z], [b.x, y, b.z], [c.x, y, c.z], [d.x, y, d.z]],
      [[uOuter, arcOut[i]], [uOuter, arcOut[i + 1]], [uInner, arcIn[i]], [uInner, arcIn[i + 1]]], [0, 1, 0]);
    // outer lip: curbstone top -> paver edge, facing the roadway
    quad([[a.x, y, a.z], [b.x, y, b.z], [a.x, lipBottomY, a.z], [b.x, lipBottomY, b.z]],
      [[uOuter, arcOut[i]], [uOuter, arcOut[i + 1]], [uOuter, arcOut[i]], [uOuter, arcOut[i + 1]]], outward);
    // inner drop: paver edge down to the lot ground, facing the block interior
    quad([[c.x, y, c.z], [d.x, y, d.z], [c.x, innerBottomY, c.z], [d.x, innerBottomY, d.z]],
      [[uInner, arcIn[i]], [uInner, arcIn[i + 1]], [uInner, arcIn[i]], [uInner, arcIn[i + 1]]],
      [-outward[0], -outward[1], -outward[2]]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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
/** The water bodies of one kind, as rings with a bounding box and a distance — the beach needs both */
function waterRings(kind) {
  return GEO.water.filter(([k]) => k === kind).map(([, flat]) => {
    const pts = [];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < flat.length; i += 2) {
      pts.push({ x: flat[i], z: flat[i + 1] });
      minX = Math.min(minX, flat[i]); maxX = Math.max(maxX, flat[i]);
      minZ = Math.min(minZ, flat[i + 1]); maxZ = Math.max(maxZ, flat[i + 1]);
    }
    return {
      pts,
      inBox: (x, z) => x > minX - 4 && x < maxX + 4 && z > minZ - 4 && z < maxZ + 4,
      distanceTo(x, z) {
        if (x < minX - 400 || x > maxX + 400 || z < minZ - 400 || z > maxZ + 400) return Infinity;
        let best = Infinity;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const a = pts[j], b = pts[i];
          const dx = b.x - a.x, dz = b.z - a.z;
          const l2 = dx * dx + dz * dz || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
          const d = Math.hypot(a.x + t * dx - x, a.z + t * dz - z);
          if (d < best) best = d;
        }
        return best;
      }
    };
  });
}

const smoothstep = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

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

  // 2. THE BEACH: Gubat Bay is a beachfront, not a walled harbour. How wide the sand runs is not a constant: it is as
  //    wide as the land stays low. Marching inland from each coast point until the ground rises above the sand flat (or
  //    a fishpond starts) gives a narrow beach under the town and a broad one across the estuary — and, where the river
  //    comes out, the sand reaches out past the mouth as the bar Gelo photographed, water on both sides of it.
  const sandMat = createSandMaterial(ISLAND_BOUNDS.waterLevel - 0.3, 0.09);
  {
    const ring = MANHATTAN_COASTLINE;
    const coast = ring.map((p) => [p.x, p.z]);
    const BEACH_MIN = 7, BEACH_MAX = 95, BEACH_TOP = 3.0; // metres inland, and the ground height that ends the sand
    const BAR_MAX = 46, BAR_NEAR = 70, BAR_FAR = 260; // the bar's seaward reach, and where it fades out from the river
    const ponds = waterRings('Fishpond');
    const river = waterRings('Water');

    const inland = (x, z) => {
      for (const r of ponds) if (r.inBox(x, z) && pointInPolygon(r.pts, x, z)) return true;
      return false;
    };
    const toRiver = (x, z) => {
      let best = Infinity;
      for (const r of river) best = Math.min(best, r.distanceTo(x, z));
      return best;
    };

    const normals = [];
    const widths = [];
    const bars = [];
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
      normals.push([nx, nz]);
      // inland: how far the ground stays at beach height
      let w = BEACH_MIN;
      for (let d = 4; d <= BEACH_MAX; d += 4) {
        const px = p.x + nx * d, pz = p.z + nz * d;
        if (terrainHeightAt(px, pz) > BEACH_TOP) break; // the sand flat ends where the ground climbs
        if (inland(px, pz)) break; // a fishpond's dike is not sand
        if (roadClearance(px, pz, 12) < 7) break; // the seafront street marks the built edge
        if (nearestBuildingDistance(px, pz) < 6) break; // and so does the first house
        w = d;
      }
      widths.push(w);
      // seaward: the bar at the river mouth, and the ordinary slope everywhere else
      bars.push(BAR_MAX * (1 - smoothstep(BAR_NEAR, BAR_FAR, toRiver(p.x, p.z))));
    }
    // smooth both along the coast, so the band and the bar read as one continuous shore rather than steps
    const smooth = (values, taps) => values.map((_, i) => {
      let sum = 0;
      for (let k = -taps; k <= taps; k++) sum += values[(i + k + values.length) % values.length];
      return sum / (2 * taps + 1);
    });
    const widthS = smooth(smooth(widths, 2), 2);
    const barS = smooth(bars, 3);

    const inner = [];
    const outer = [];
    const outerY = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i];
      const [nx, nz] = normals[i];
      inner.push([p.x + nx * widthS[i], p.z + nz * widthS[i]]);
      const reach = 8 + barS[i];
      outer.push([p.x - nx * reach, p.z - nz * reach]);
      // the bar stands above the waterline; the ordinary slope goes under it
      outerY.push(barS[i] > 3 ? 0.02 : ISLAND_BOUNDS.waterLevel - 0.3);
    }
    // The coast ring is not consistently wound, so every quad is wound here by its own signed area in xz: a face that
    // came out clockwise (pointing down) would be culled, and a down-facing one left double-sided would light black.
    const sandStrip = (aPts, aY, bPts, bY) => {
      const pos = [], nor = [], uv = [];
      for (let i = 0; i < aPts.length; i++) {
        const j = (i + 1) % aPts.length;
        const ya = Array.isArray(aY) ? aY[i] : aY, ya2 = Array.isArray(aY) ? aY[j] : aY;
        const yb = Array.isArray(bY) ? bY[i] : bY, yb2 = Array.isArray(bY) ? bY[j] : bY;
        const A = [aPts[i][0], ya, aPts[i][1]];
        const B = [aPts[j][0], ya2, aPts[j][1]];
        const C = [bPts[j][0], yb2, bPts[j][1]];
        const D = [bPts[i][0], yb, bPts[i][1]];
        const area = (B[0] - A[0]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[0] - A[0]);
        const tri = area <= 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C];
        for (const p of tri) {
          pos.push(p[0], p[1], p[2]);
          nor.push(0, 1, 0);
          uv.push(0, 0);
        }
      }
      return geometryFromArrays(pos, nor, uv);
    };
    beachInnerEdge = inner;
    const upper = new THREE.Mesh(sandStrip(inner, 0.09, coast, 0.02), sandMat);
    const lower = new THREE.Mesh(sandStrip(coast, 0.02, outer, outerY), sandMat);
    upper.receiveShadow = lower.receiveShadow = true;
    group.add(upper, lower);
  }

  // 3. THE TOWN GROUND, every roadway as an asphalt ribbon, the fishponds, and the raised sidewalks
  const roadMat = createRoadSurfaceMaterial();
  const groundMat = createGroundMaterial();
  group.add(createFlatPolygonMesh(MANHATTAN_COASTLINE, 0.0, groundMat, true));

  // 2a. ROADWAYS: every real road centreline (city-config.js ROADS) as an asphalt ribbon on the ground, so a street
  //     reads as a street even where no block (sidewalk island) was kept beside it. All of Gubat's roads are asphalt
  //     now, wide street or lane, so there is one surface for the lot.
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
  const dikeGeos = [];
  for (const [kind, flat] of GEO.water) {
    const ring = toPts(flat);
    group.add(createFlatPolygonMesh(ring, WATER_Y, waterMat, true));
    if (kind !== 'Fishpond') continue;
    // a fishpond is a shallow pool inside an earth dike: a low bank around the water, 4 m wide
    const bank = offsetPolygonInward(ring, -4);
    if (bank) dikeGeos.push(createFlatPolygonMesh(bank, WATER_Y + 0.16, groundMat, true).geometry);
  }
  mergeInto(dikeGeos, groundMat);

  // 3. RAISED SIDEWALKS & GRANITE CURBSTONES: every curb island between the roadways (city-config.js BLOCKS).
  //    Each block gets a 0.25 m curbstone ring at 0.18 m, then a 2.75 m paver band out to SIDEWALK_WIDTH from the kerb
  //    at 0.22 m, and the block interior stays at ground level for the buildings and their lots.
  const sidewalkMat = createSidewalkMaterial();
  const curbMat = createCurbMaterial();
  const blockSidewalks = []; // { cx, cz, w, d, block } axis-aligned lot covers (irregular islands: their lot cover)
  const roadSidewalks = []; // the curbs road-network.js bounds the roads with
  const slabGeos = [];
  const curbGeos = [];
  const SW_TOP = 0.22;
  const CURB_TOP = 0.18;
  const KERB_INSET = 0.25;
  for (const b of BLOCKS) {
    const curbInner = offsetPolygonInward(b.poly, KERB_INSET);
    const bandInner = offsetPolygonInward(b.poly, SIDEWALK_WIDTH);
    if (curbInner && bandInner) {
      curbGeos.push(createExtrudedRingMesh(b.poly, curbInner, 0.0, CURB_TOP, curbMat).geometry);
      slabGeos.push(createSidewalkBandGeometry(curbInner, bandInner, SW_TOP, CURB_TOP, 0.0, KERB_INSET, SIDEWALK_WIDTH));
    } else {
      // too tight for a 3 m band (future small blocks): a full curb ring with a paved top slab
      curbGeos.push(createExtrudedPolygonMesh(b.poly, 0.0, CURB_TOP, curbMat).geometry);
      if (curbInner) slabGeos.push(createExtrudedPolygonMesh(curbInner, 0.03, SW_TOP - 0.03, sidewalkMat).geometry);
    }
    if (b.rect) {
      const slab = { cx: (b.minX + b.maxX) * 0.5, cz: (b.minZ + b.maxZ) * 0.5, w: b.maxX - b.minX, d: b.maxZ - b.minZ, block: b };
      blockSidewalks.push(slab);
      if (b.median) addFootprint(slab.cx, slab.cz, slab.w, slab.d);
      else roadSidewalks.push({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
    } else {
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
  beachInnerEdge,
  parkLampSites,
  pavedPlazaRects,
  sidewalkBlocks
};
