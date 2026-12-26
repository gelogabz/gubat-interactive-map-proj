import * as THREE from 'three/webgpu';
import { GEO } from './gubat-geodata.js';
import { roadClearance, blockAt } from './city-config.js';
import { parkTreeSites } from './city-grid.js';
import { batchStaticGroupMeshes } from './batching.js';
import { createCivicWallMaterial } from './tsl-materials.js';
import { ANCHORS, LOT_OVERRIDE } from './gubat-anchors.js';

// Gubat's public buildings. Two sources, both checked against the town itself:
//
//  * the nine school/college lots OpenStreetMap outlines (js/gubat-geodata.js landmarks), and
//  * ANCHORS below — hand-placed landmarks Gelo (a Gubat resident) confirmed and we cross-checked against OpenStreetMap
//    and Google's own place data: the parish church beside the park, the municipal hall on Quezon Street, the public
//    market on Manook Street, the transport terminal, and the schools and colleges OSM is missing.
//
// A Philippine public building is a recognisable kit: whitewashed walls, steel or tiled roofs, covered walkways,
// concrete fences and a flagpole. Every building is placed from a lot box, so it follows the data if the outlines
// change, and KIT_LOTS is exported so js/buildings.js keeps the (dense) satellite footprint set out of these lots.
// Yard trees go to street-details.js through city-grid's parkTreeSites.

const SCHOOLS = [
  'Gubat National High School', 'Gubat North Central School', 'Bonifacio Elementary School',
  'Aguinaldo Elementary School', 'Gubat South Central Elementary School', 'Ariman Elementary School',
  'Cogon Elementary School', 'Saint Louise de Marillac College of Sorsogon - Gubat', 'Bicol University Gubat Campus'
];


/**
 * The lot a site gets: the largest box that fits, whole, inside the **curb island** (the land between the roads) the
 * site stands on — every corner and edge of it on the island's property line and at least SETBACK from a kerb, plus
 * OVERHANG for the eaves, roofs and gate rails that overshoot a lot a little. Nothing a kit builds from that box can
 * reach a street.
 *
 * An island's bounding box is not enough on its own: a diagonal or notched island's bbox covers roadway it does not
 * own, which is how a white roof ended up lying across a street. So the box is *proved* by sampling, and shrunk until
 * it passes. Placements are tried from the site outwards, so the box shrinks *in place* before it moves, and a site
 * whose centre is on the roadway is nudged up to 30 m to the nearest island. Most of the town's schools and the high
 * school campus lie *outside* the generated islands, so a second pass fits them to the kerbs around the site instead —
 * the point either way is that no classroom, hall, market or court ends up standing in the road.
 */
const SETBACK = 2.0;   // clear of the kerb …
const OVERHANG = 2.0;  // … for the box a piece can reach: eaves, roofs, gate rails all overshoot their lot a little
const SCALES = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.34];

/** Is `w` x `d` at (cx, cz) on the island (`block`, or any land when null) and SETBACK clear of every kerb? */
const lotFits = (block, cx, cz, w, d) => {
  const ok = (px, pz) => (!block || blockAt(px, pz) === block) && roadClearance(px, pz) >= SETBACK;
  const nx = Math.max(2, Math.ceil(w / 3));
  const nz = Math.max(2, Math.ceil(d / 3));
  // the perimeter, every 3 m: this is what decides whether a kerb is reached
  for (let i = 0; i <= nx; i++) {
    const px = cx - w / 2 + (i / nx) * w;
    if (!ok(px, cz - d / 2) || !ok(px, cz + d / 2)) return false;
  }
  for (let j = 1; j < nz; j++) {
    const pz = cz - d / 2 + (j / nz) * d;
    if (!ok(cx - w / 2, pz) || !ok(cx + w / 2, pz)) return false;
  }
  // the interior, coarsely: catches a roadway cutting clean across the island
  const mx = Math.max(1, Math.ceil(w / 8));
  const mz = Math.max(1, Math.ceil(d / 8));
  for (let i = 1; i < mx; i++) {
    for (let j = 1; j < mz; j++) {
      if (!ok(cx - w / 2 + (i / mx) * w, cz - d / 2 + (j / mz) * d)) return false;
    }
  }
  return true;
};
const lotGrid = (lo, hi, pitch = 8) => {
  if (hi <= lo) return [(lo + hi) / 2];
  const n = Math.max(1, Math.min(10, Math.round((hi - lo) / pitch)));
  const out = [];
  for (let i = 0; i <= n; i++) out.push(lo + (i / n) * (hi - lo));
  return out;
};
/** The first, nearest-to-the-site placement that passes, shrinking the box until one does */
const fitLot = (block, x, z, wantW, wantD, centre, maxShift = Infinity) => {
  for (const s of SCALES) {
    const w = Math.max(16, wantW * s);
    const d = Math.max(12, wantD * s);
    // the fit is proved on the lot *plus* the piece overhang, so an eave or a gate rail can overshoot its box safely
    const fw = w + 2 * OVERHANG, fd = d + 2 * OVERHANG;
    const [x0, x1, z0, z1] = centre(fw, fd);
    const cands = [];
    for (const cx of lotGrid(x0, x1)) {
      for (const cz of lotGrid(z0, z1)) {
        const away = Math.hypot(cx - x, cz - z);
        if (away <= maxShift) cands.push({ cx, cz, away });
      }
    }
    cands.sort((a, b) => a.away - b.away);
    for (const c of cands) {
      if (lotFits(block, c.cx, c.cz, fw, fd)) return { x: c.cx, z: c.cz, w, d, onBlock: !!block };
    }
  }
  return null;
};
function lotOnBlock(x, z, wantW, wantD) {
  let block = blockAt(x, z);
  for (let r = 6; !block && r <= 30; r += 6) {
    for (let a = 0; a < 6.28 && !block; a += 0.4) block = blockAt(x + Math.cos(a) * r, z + Math.sin(a) * r);
  }
  // A placement near the site is worth more than a large one across town — a school belongs on its own ground, and the
  // hand-placed anchors are at coordinates Gelo confirmed — so the box shrinks *in place* first, and only goes looking
  // further afield if the ground right there cannot hold it.
  const onIsland = (fw, fd) => [block.minX + fw / 2, block.maxX - fw / 2, block.minZ + fd / 2, block.maxZ - fd / 2];
  const around = (fw, fd) => [x - Math.max(fw, 40) / 2, x + Math.max(fw, 40) / 2, z - Math.max(fd, 40) / 2, z + Math.max(fd, 40) / 2];
  for (const shift of [12, 30, 60]) {
    // inside the island the site stands on …
    if (block) {
      const r = fitLot(block, x, z, wantW, wantD, onIsland, shift);
      if (r) return r;
    }
    // … else on the land around the site. The high school campus and the rural barangay schools have no generated
    // island, but the kerbs are still there, and a classroom must not stand in one.
    const r = fitLot(null, x, z, wantW, wantD, around, shift);
    if (r) return r;
  }
  // nothing near the site fits: a road-free lot anywhere on the island beats both position and size
  return (block && fitLot(block, x, z, wantW, wantD, onIsland))
    || fitLot(null, x, z, wantW, wantD, around)
    || { x, z, w: Math.max(16, wantW * 0.34), d: Math.max(12, wantD * 0.34), onBlock: false };
}

// A stable stream per site, so a rebuild lays the same school out
const hash = (a, b) => Math.abs(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1;

/** The painted concrete name board over a gate, a door or the front of a civic building */
function signTexture(name) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2efe6';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.strokeStyle = '#1c3f8f';
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, 1008, 240);
  ctx.fillStyle = '#1c3f8f';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const words = name.split(' ');
  let size = 78;
  ctx.font = `800 ${size}px Archivo, Arial, sans-serif`;
  while (ctx.measureText(name).width > 930 && size > 26) { size -= 4; ctx.font = `800 ${size}px Archivo, Arial, sans-serif`; }
  if (ctx.measureText(name).width <= 930) ctx.fillText(name, 512, 132);
  else {
    const half = Math.ceil(words.length / 2);
    ctx.font = `800 ${Math.min(size, 56)}px Archivo, Arial, sans-serif`;
    ctx.fillText(words.slice(0, half).join(' '), 512, 84);
    ctx.fillText(words.slice(half).join(' '), 512, 176);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildGubatLandmarks(scene) {
  const group = new THREE.Group();
  group.name = 'GubatLandmarks';
  const colliders = [];

  // Whitewashed walls with windows in every bay, a trim band per floor and a painted plinth — see createCivicWallMaterial
  const wallMat = createCivicWallMaterial({});
  const stoneMat = createCivicWallMaterial({ wallColor: 0xdcd6c6, trimColor: 0xc2baa6, floorHeight: 3.6, bayWidth: 2.6, plinth: 1.2 });
  const churchWallMat = createCivicWallMaterial({ wallColor: 0xf1ede1, trimColor: 0xd8d2c2, floorHeight: 5.4, bayWidth: 4.6, plinth: 1.4, glassColor: 0x2b2f36 });
  const roofMat = new THREE.MeshStandardNodeMaterial({ color: 0x767e83, roughness: 0.66, metalness: 0.3 }); // steel sheet
  const tileMat = new THREE.MeshStandardNodeMaterial({ color: 0x8a5a48, roughness: 0.8 }); // church roof tiles
  const colMat = new THREE.MeshStandardNodeMaterial({ color: 0xd9d3c5, roughness: 0.84 });
  const slabMat = new THREE.MeshStandardNodeMaterial({ color: 0xbdb7ab, roughness: 0.9 });
  const fenceMat = new THREE.MeshStandardNodeMaterial({ color: 0xb4aea1, roughness: 0.88 });
  const poleMat = new THREE.MeshStandardNodeMaterial({ color: 0xb9bec2, roughness: 0.4, metalness: 0.6 });
  const flagMat = new THREE.MeshStandardNodeMaterial({ color: 0x1c3f8f, roughness: 0.7, side: THREE.DoubleSide });
  const boardMat = new THREE.MeshStandardNodeMaterial({ color: 0xf2efe6, roughness: 0.8 });
  const doorMat = new THREE.MeshStandardNodeMaterial({ color: 0x4a3626, roughness: 0.75 });
  const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x1d2b36, roughness: 0.25, metalness: 0.2 });

  const add = (mat, x, y, z, w, h, d, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    // Anything sizeable keeps the satellite footprint set out from under it — a tight box per piece, not the whole lot,
    // so a school ground stays part of the town instead of becoming a bald patch with a few white buildings in it
    if (w * d >= 30) KIT_LOTS.push({ x0: x - w / 2 - 2, x1: x + w / 2 + 2, z0: z - d / 2 - 2, z1: z + d / 2 + 2 });
    return m;
  };
  const collide = (x, z, w, d, top) => colliders.push({
    minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, minY: 0, maxY: top
  });

  /**
   * A gable roof over a `wU` x `wV` footprint at height y: two slanted planes with the ridge along the long axis.
   * `alongZ` says whether that long axis runs along world z.
   */
  const gable = (mat, cx, cz, y, wU, wV, rise, alongZ) => {
    const across = alongZ ? wV : wV; // the slope spans the short axis either way
    const span = alongZ ? wU : wU;
    const slope = Math.atan2(rise, across / 2);
    const planeLen = Math.hypot(rise, across / 2) + 0.2;
    for (const s of [-1, 1]) {
      const geo = alongZ ? new THREE.BoxGeometry(planeLen, 0.24, span) : new THREE.BoxGeometry(span, 0.24, planeLen);
      const m = new THREE.Mesh(geo, mat);
      if (alongZ) { m.position.set(cx + s * across / 4, y + rise / 2, cz); m.rotation.z = s * slope; }
      else { m.position.set(cx, y + rise / 2, cz + s * across / 4); m.rotation.x = -s * slope; }
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
  };

  /** A board with the place's name on it, its face along (sin facing, cos facing) */
  const sign = (name, x, z, facing, w = 5.3, y = 3.5) => {
    const board = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 1.5, 0.16), boardMat);
    board.position.set(x, y, z);
    board.rotation.y = facing;
    board.castShadow = true;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.35), new THREE.MeshStandardNodeMaterial({
      map: signTexture(name), roughness: 0.8, side: THREE.DoubleSide
    }));
    face.position.set(x, y, z);
    face.rotation.y = facing;
    group.add(board, face);
  };

  const flagpole = (x, z) => {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 9.5, 8), poleMat);
    pole.position.set(x, 0.22 + 4.75, z);
    pole.castShadow = true;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.0), flagMat);
    flag.position.set(x + 0.78, 8.9, z);
    flag.castShadow = true;
    group.add(pole, flag);
    collide(x, z, 0.4, 0.4, 9.7);
  };

  /** The side of a lot that faces a street: { facing, x, z } just inside that edge */
  const streetSide = (cx, cz, w, d) => {
    const sides = [
      { facing: Math.PI, x: cx, z: cz - d / 2 + 1.2, nx: 0, nz: -1 },
      { facing: 0, x: cx, z: cz + d / 2 - 1.2, nx: 0, nz: 1 },
      { facing: -Math.PI / 2, x: cx - w / 2 + 1.2, z: cz, nx: -1, nz: 0 },
      { facing: Math.PI / 2, x: cx + w / 2 - 1.2, z: cz, nx: 1, nz: 0 }
    ];
    let best = sides[0], bestDist = Infinity;
    for (const s of sides) {
      const dist = roadClearance(s.x + s.nx * 6, s.z + s.nz * 6, 90);
      if (dist < bestDist) { bestDist = dist; best = s; }
    }
    return best;
  };

  /** The covered court: one steel roof on columns over a concrete slab (world-space dims) */
  const coveredCourt = (cx, cz, W, D) => {
    add(slabMat, cx, 0.22, cz, W, 0.3, D);
    add(roofMat, cx, 6.6, cz, W + 1.8, 0.28, D + 1.8);
    for (const su of [-1, 1]) for (const sv of [-1, 0, 1]) add(colMat, cx + su * (W / 2 - 0.6), 0.3, cz + sv * (D / 2 - 0.6), 0.42, 6.3, 0.42);
    // low parapet walls with an opening on the long sides: an open hall, not a floating roof
    for (const sv of [-1, 1]) {
      add(fenceMat, cx, 0.3, cz + sv * (D / 2 - 0.15), W, 1.0, 0.24);
      for (const su of [-1, 1]) add(fenceMat, cx + su * (W / 2 - 0.15), 0.3, cz, 0.24, 1.0, D * 0.42);
    }
  };

  // --- the school kit ----------------------------------------------------------------------------------------------
  const school = (name, lot, { court = true } = {}) => {
    const { x: cx, z: cz, w, d } = lot;
    const alongZ = d > w;
    const L = Math.max(w, d), S = Math.min(w, d);
    const rnd = (k) => hash(cx + k * 1.7, cz + k);
    const at = (u, v) => (alongZ ? { x: cx - v, z: cz + u } : { x: cx + u, z: cz + v });
    const put = (u, v, wU, wV, h, y, mat) => {
      const p = at(u, v);
      return add(mat, p.x, y, p.z, alongZ ? wV : wU, h, alongZ ? wU : wV);
    };
    const lotCollide = (u, v, wU, wV, top) => {
      const p = at(u, v);
      collide(p.x, p.z, alongZ ? wV : wU, alongZ ? wU : wV, top);
    };

    // A small lot gets a compact compound: one short row of classrooms and no covered court, so the pieces don't pile up
    const tight = S < 44 || L < 55;
    // A big OSM lot mostly runs to the street: keep the classrooms back from the kerb and use only the near part of it
    const Lcap = Math.min(L, 150), Scap = Math.min(S, 110);
    const blocks = tight ? 2 : Math.max(2, Math.min(4, Math.round(Lcap / 46)));
    const blockLen = Math.min(tight ? 20 : 36, (Lcap - 22) / blocks - 4);
    const blockDepth = tight ? Math.min(8, Scap * 0.3) : Math.min(10, Math.max(7, Scap * 0.16));
    const rowV = tight ? 0 : -Scap * 0.2;
    const step = (Lcap - 22) / blocks;
    const blockH = (L > 95 && S > 65 ? 2 : 1) * 3.4 + 0.5;
    const walkW = tight ? 1.8 : 2.6;
    for (let i = 0; i < blocks; i++) {
      const u = -Lcap / 2 + 11 + (i + 0.5) * step;
      // Vary the blocks (length, depth, storeys) so a campus doesn't read as a row of identical slabs
      const vary = rnd(i * 7 + 11);
      const len = blockLen * (0.78 + vary * 0.34);
      const depth = blockDepth * (0.9 + rnd(i * 7 + 12) * 0.22);
      const storeys = blockH > 4 ? (rnd(i * 7 + 13) < 0.55 ? 2 : 1) : 1;
      const h = storeys * 3.4 + 0.5;
      put(u, rowV, len, depth, h, 0.22, wallMat);
      put(u, rowV, len + 0.9, depth + 0.9, 0.34, 0.22 + h, roofMat);
      lotCollide(u, rowV, len, depth, 0.22 + h);
      // covered walkway along the yard side of the block
      const walkV = rowV + depth / 2 + 1.2;
      put(u, walkV, len + 0.9, walkW, 0.2, 3.5, roofMat);
      const n = Math.max(2, Math.round(len / 5));
      for (let k = 0; k < n; k++) {
        const cu = u - len / 2 + ((k + 0.5) / n) * len;
        for (const o of [-1, 1]) {
          const q = at(cu, walkV + o * (walkW / 2 - 0.3));
          add(colMat, q.x, 0.22, q.z, 0.32, 3.28, 0.32);
        }
      }
    }
    if (court && Scap >= 40) {
      const p = at(Lcap * 0.08, Scap * 0.22);
      const cW = Math.min(30, Math.max(16, Scap * 0.55)), cD = Math.min(16, Math.max(11, Scap * 0.3));
      coveredCourt(p.x, p.z, alongZ ? cD : cW, alongZ ? cW : cD);
    }
    // gate + name board + flagpole on the side nearest a street, and a frontage fence flanking the gate
    const side = streetSide(cx, cz, w, d);
    const alongX = !(Math.abs(side.nx) > 0.5); // the frontage runs across x when the gate faces north or south
    const frontHalf = (alongX ? w : d) / 2 - 3; // how far the fence may run each way before it reaches the lot's corner
    const run = Math.max(0, Math.min(20, frontHalf - 2));
    for (const s of [-1, 1]) {
      const gx = side.x + (alongX ? s * 2.6 : 0), gz = side.z + (alongX ? 0 : s * 2.6);
      add(fenceMat, gx, 0.22, gz, 0.7, 2.7, 0.7);
    }
    sign(name, side.x + side.nx * 0.9, side.z + side.nz * 0.9, side.facing, 5.4, 3.4);
    flagpole(side.x - side.nx * 4, side.z - side.nz * 4);
    // A low frontage fence flanking the gate, and a short return on each side: a school yard, not a walled compound
    if (run > 1) for (const s of [-1, 1]) {
      const ax = side.x + (alongX ? s * 2.6 : 0), az = side.z + (alongX ? 0 : s * 2.6);
      for (let k = 0; k < Math.round(run / 4); k++) {
        const t = 2 + (k + 0.5) * 4;
        add(fenceMat, ax + (alongX ? s * t : 0), 0.22, az + (alongX ? 0 : s * t), 0.3, 1.5, 0.3);
      }
      add(fenceMat, ax + (alongX ? s * (run / 2 + 2) : 0), 0.22, az + (alongX ? 0 : s * (run / 2 + 2)), alongX ? run : 0.16, 0.6, alongX ? 0.16 : run);
      // the return, running back from the frontage
      add(fenceMat, ax + (alongX ? s * (run + 2) : -side.nx * 6), 0.22, az + (alongX ? -side.nz * 6 : s * (run + 2)), alongX ? 0.16 : 12, 0.6, alongX ? 12 : 0.16);
    }
    const trees = Math.max(6, Math.round((L * S) / 600));
    for (let i = 0; i < trees; i++) {
      const p = at(-Lcap / 2 + 9 + rnd(i * 3 + 1) * (Lcap - 18), -Scap / 2 + 9 + rnd(i * 3 + 2) * (Scap - 18));
      const r = rnd(i * 3 + 3);
      parkTreeSites.push({ x: p.x, y: 0.22, z: p.z, scale: 0.8 + r * 0.3, species: r < 0.5 ? 1 : 0 });
    }
  };

  // --- the town's own buildings -------------------------------------------------------------------------------------
  const buildChurch = (a) => {
    const { x: cx, z: cz } = a;
    const naveLen = 32, naveW = 13, naveH = 9;
    const faceZ = cz + naveLen / 2; // the facade looks south, at the park
    add(churchWallMat, cx, 0.22, cz, naveW, naveH, naveLen);
    gable(tileMat, cx, cz, 0.22 + naveH, naveLen, naveW, 4.2, true);
    collide(cx, cz, naveW, naveLen, 0.22 + naveH);
    add(churchWallMat, cx, 0.22, cz + 8, naveW + 8, naveH - 0.6, 9);
    gable(tileMat, cx, cz + 8, 0.22 + naveH - 0.6, naveW + 8, 9, 3.4, false);
    collide(cx, cz + 8, naveW + 8, 9, 0.22 + naveH);
    add(stoneMat, cx, 0.22, faceZ + 0.6, naveW + 2.4, naveH + 1.8, 1.6);
    add(doorMat, cx, 0.22, faceZ + 1.5, 4.4, 4.2, 0.5);
    add(glassMat, cx, naveH - 2.2, faceZ + 1.5, 3.4, 3.4, 0.4);
    // belfry and its cap, on the plaza side
    const bz = faceZ - 3.2;
    add(stoneMat, cx, 0.22, bz, 5.4, naveH + 7, 5.4);
    add(glassMat, cx, naveH + 1.4, bz + 2.75, 2.4, 3.2, 0.4);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(4.1, 4.4, 4), tileMat);
    cap.position.set(cx, 0.22 + naveH + 7 + 2.2, bz);
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    group.add(cap);
    collide(cx, bz, 5.4, 5.4, 0.22 + naveH + 11.6);
    add(stoneMat, cx, naveH + 12.6, bz, 0.24, 2.2, 0.24);
    add(stoneMat, cx, naveH + 13.2, bz, 1.2, 0.24, 0.24);
    // the convento beside it, with a covered walkway towards the church
    const convX = cx - 13.5, convZ = cz + 2;
    add(wallMat, convX, 0.22, convZ, 9, 7.2, 22);
    add(roofMat, convX, 7.42, convZ, 9.8, 0.3, 22.8);
    collide(convX, convZ, 9, 22, 7.42);
    add(roofMat, convX + 5.2, 3.5, convZ, 2.4, 0.2, 22);
    for (let k = 0; k < 5; k++) add(colMat, convX + 5.2, 0.22, convZ - 8 + k * 4, 0.34, 3.3, 0.34);
    sign(a.name, cx, faceZ + 2.1, 0, 6.6, 3.3);
    flagpole(cx + 10, faceZ + 5);
    for (const [wx, wz, wu, wv] of [
      [cx, cz - (a.d / 2 - 2), a.w - 4, 0.4], [cx, cz + (a.d / 2 - 2), a.w - 4, 0.4],
      [cx - (a.w / 2 - 2), cz - 8, 0.4, a.d - 20], [cx + (a.w / 2 - 2), cz - 8, 0.4, a.d - 20]
    ]) add(fenceMat, wx, 0.22, wz, wu, 0.85, wv);
  };

  const buildSteps = (cx, cz, width) => {
    for (let i = 0; i < 4; i++) add(slabMat, cx, 0.22 + i * 0.12, cz - i * 0.7, width, 0.24, 0.8);
  };

  const buildHall = (a) => {
    const { x: cx, z: cz } = a;
    const side = streetSide(cx, cz, a.w, a.d);
    const nx = side.nx, nz = side.nz; // the outward normal, unit
    const alongX = Math.abs(nx) > 0.5; // the face looks east or west, so the front spans z
    const frontLen = alongX ? a.d : a.w; // the lot's extent along the front
    const sideDepth = alongX ? a.w : a.d; // and across it, along the normal
    const ANTE = 5.5; // colonnade and steps in front of the wall
    const edge = sideDepth / 2 - SETBACK; // the lot edge worth using, the one near the street
    // Sized from the lot it was given, so a small island gets a small hall rather than a wing over the kerb
    const W = Math.max(12, Math.min(34, frontLen - 4));
    const D = Math.max(8, Math.min(15, edge - ANTE + 2));
    const off = edge - ANTE - D / 2; // the mass sits back from the lot centre to leave room for the entrance
    const mx = cx + nx * off, mz = cz + nz * off;
    const at = (o, x, z) => (alongX ? { x: cx + nx * o, z: cz + x } : { x: cx + x, z: cz + nz * o });
    add(stoneMat, mx, 0.22, mz, alongX ? D : W, 8.6, alongX ? W : D);
    add(roofMat, mx, 8.82, mz, alongX ? D + 1 : W + 1, 0.4, alongX ? W + 1 : D + 1);
    collide(mx, mz, alongX ? D : W, alongX ? W : D, 8.82);
    // colonnade, entrance and steps on the street side
    const co = off + D / 2 + 0.8;
    const cols = Math.max(3, Math.min(7, Math.round(W / 5)));
    for (let k = 0; k < cols; k++) {
      const o = -(W / 2 - 2) + k * ((W - 4) / Math.max(1, cols - 1));
      const p = at(co, o, 0);
      add(colMat, p.x, 0.22, p.z, 0.62, 4.6, 0.62);
    }
    const canopy = at(co, 0, 0);
    add(stoneMat, canopy.x, 4.82, canopy.z, alongX ? 3.4 : W, 0.5, alongX ? W : 3.4);
    const door = at(off + D / 2 + 0.15, 0, 0);
    add(doorMat, door.x, 0.22, door.z, alongX ? 0.5 : 3.6, 3.4, alongX ? 3.6 : 0.5);
    for (let k = 0; k < 6; k++) {
      const o = -(W / 2 - 2) + k * ((W - 4) / 5);
      const p = at(co - 0.6, o, 0);
      add(glassMat, p.x, 5.6, p.z, alongX ? 0.3 : 2.6, 2.0, alongX ? 2.6 : 0.3);
    }
    for (let i = 0; i < 3; i++) {
      const p = at(co + 0.5 + i * 0.6, 0, 0);
      add(slabMat, p.x, 0.22 + i * 0.12, p.z, alongX ? 4.4 : W, 0.24, alongX ? W : 4.4);
    }
    sign(a.name, side.x + nx * 0.9, side.z + nz * 0.9, side.facing, 7.2, 6.6);
    flagpole(side.x - nx * 5, side.z - nz * 5);
  };

  const buildMarket = (a) => {
    const { x: cx, z: cz } = a;
    const W = Math.max(20, a.w - 6), D = Math.max(14, a.d - 6);
    add(slabMat, cx, 0.22, cz, W, 0.34, D);
    add(roofMat, cx, 6.2, cz, W + 2, 0.3, D + 2);
    for (const su of [-1, -1 / 3, 1 / 3, 1]) for (const sv of [-1, 1]) add(colMat, cx + su * (W / 2 - 1), 0.3, cz + sv * (D / 2 - 1), 0.5, 5.9, 0.5);
    for (const sv of [-1, 0, 1]) for (const su of [-1, 1]) add(colMat, cx + su * (W / 2 - 1), 0.3, cz + sv * (D * 0.32), 0.5, 5.9, 0.5);
    const rows = Math.max(1, Math.min(3, Math.floor((D - 6) / 9)));
    const perRow = Math.max(2, Math.min(9, Math.floor((W - 6) / 5.4)));
    for (let row = 0; row < rows; row++) {
      const rz = cz + (row - (rows - 1) / 2) * (D * 0.7 / rows);
      for (let i = 0; i < perRow; i++) add(slabMat, cx - ((perRow - 1) / 2) * 5.4 + i * 5.4, 0.56, rz, 4.4, 0.95, 1.1);
    }
    for (const sz of [-1, 1]) {
      add(fenceMat, cx, 0.22, cz + sz * (D / 2 - 1), W, 1.1, 0.3);
      for (const s of [-1, 1]) add(fenceMat, cx + s * (W / 4), 0.22, cz + sz * (D / 2 - 1), W / 2, 1.1, 0.3);
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(fenceMat, cx + sx * (W / 2), 0.22, cz + sz * (D / 4), 0.3, 1.1, D / 2);
    const side = streetSide(cx, cz, a.w, a.d);
    sign(a.name, side.x, side.z, side.facing, 7.6, 3.2);
    flagpole(side.x - side.nx * 5, side.z - side.nz * 5);
  };

  const buildTerminal = (a) => {
    const { x: cx, z: cz } = a;
    const W = Math.max(18, a.w - 6), D = Math.max(12, a.d - 6);
    add(slabMat, cx, 0.22, cz, W, 0.34, D);
    add(roofMat, cx, 5.6, cz, W + 2, 0.28, D + 2);
    for (const su of [-1, -0.5, 0, 0.5, 1]) for (const sv of [-1, 1]) add(colMat, cx + su * (W / 2 - 1), 0.3, cz + sv * (D / 2 - 1), 0.46, 5.3, 0.46);
    for (let i = 0; i < 7; i++) add(slabMat, cx - (W / 2 - 4) + i * ((W - 8) / 6), 0.56, cz - D * 0.3, 4.4, 0.28, D * 0.6);
    for (const sz of [-1, 1]) add(fenceMat, cx, 0.22, cz + sz * (D / 2), W, 0.9, 0.28);
    add(wallMat, cx - W * 0.36, 0.22, cz + D * 0.3, 9, 3.6, 6);
    add(roofMat, cx - W * 0.36, 3.82, cz + D * 0.3, 9.6, 0.24, 6.6);
    collide(cx - W * 0.36, cz + D * 0.3, 9, 6, 3.82);
    const side = streetSide(cx, cz, a.w, a.d);
    sign(a.name, side.x, side.z, side.facing, 6.6, 3.1);
    flagpole(side.x - side.nx * 5, side.z - side.nz * 5);
  };

  const buildBarangay = (a) => {
    const { x: cx, z: cz } = a;
    const side = streetSide(cx, cz, a.w, a.d);
    const nx = side.nx, nz = side.nz;
    add(wallMat, cx, 0.22, cz, 14, 7.0, 10);
    add(roofMat, cx, 7.22, cz, 15.2, 0.3, 11.2);
    collide(cx, cz, 14, 10, 7.22);
    for (const s of [-1, 1]) add(colMat, cx + (nx ? nx * 5.6 : s * 6), 0.22, cz + (nx ? s * 6 : nz * 5.6), 0.4, 3.4, 0.4);
    add(roofMat, cx + nx * 5.6, 3.6, cz + nz * 5.6, nx ? 3.2 : 14.4, 0.24, nx ? 14.4 : 3.2);
    add(doorMat, cx + nx * 5.2, 0.22, cz + nz * 5.2, nx ? 0.4 : 2.2, 2.8, nx ? 2.2 : 0.4);
    sign(a.name, side.x, side.z, side.facing, 5.6, 4.4);
    flagpole(side.x - nx * 4.5, side.z - nz * 4.5);
  };

  // --- place everything ---------------------------------------------------------------------------------------------
  for (const name of SCHOOLS) {
    const override = LOT_OVERRIDE.get(name);
    let want = override ? { ...override } : null;
    let at0 = want;
    if (!want) {
      const site = GEO.landmarks[name];
      if (!site || !site.ring) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (let i = 0; i < site.ring.length; i += 2) {
        minX = Math.min(minX, site.ring[i]); maxX = Math.max(maxX, site.ring[i]);
        minZ = Math.min(minZ, site.ring[i + 1]); maxZ = Math.max(maxZ, site.ring[i + 1]);
      }
      at0 = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, w: maxX - minX + 6, d: maxZ - minZ + 6 };
    }
    const lot = lotOnBlock(at0.x, at0.z, at0.w, at0.d);
    // the high school's court stands on its own (see ANCHORS), so its yard gets only the classrooms
    school(name, lot, { court: name !== 'Gubat National High School' });
  }
  for (const a of ANCHORS) {
    // every anchor is placed on the curb island it belongs to, so a hall or a market can't spill onto a street
    const lot = lotOnBlock(a.x, a.z, a.w, a.d);
    const site = { ...a, x: lot.x, z: lot.z, w: lot.w, d: lot.d };
    if (a.kind === 'church') buildChurch(site);
    else if (a.kind === 'hall') buildHall(site);
    else if (a.kind === 'market') buildMarket(site);
    else if (a.kind === 'terminal') buildTerminal(site);
    else if (a.kind === 'barangay') buildBarangay(site);
    // A district hospital is the same civic form as the hall — a two-storey block behind a colonnade and canopy
    else if (a.kind === 'hospital') buildHall(site);
    else if (a.kind === 'school') school(a.name, site, { court: true });
    else if (a.kind === 'court') coveredCourt(site.x, site.z, Math.min(30, site.w - 6), Math.min(18, site.d - 6));
  }

  // One draw call per material instead of one per wall and roof
  batchStaticGroupMeshes(group, new Set([flagMat, glassMat]));
  scene.add(group);
  return { group, colliders };
}

// The boxes the kit actually built in, filled by buildGubatLandmarks as it places each piece: js/buildings.js reads
// this (it runs after the landmarks, before the city blocks) and keeps the satellite footprint set clear of them
const KIT_LOTS = [];

export { buildGubatLandmarks, KIT_LOTS };
