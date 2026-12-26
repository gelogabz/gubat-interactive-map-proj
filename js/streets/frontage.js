// The shared shop-house / house / wall / pole / tricycle builders an authored street layout calls. Every one of them
// works in the street's own local frame (tangent south, left/east normal on +x) and is split around the street's cross
// streets, so a layout can list its frontage straight down the kerb without thinking about junctions.
//
// Rotated pieces get the engine's oriented collider (`obb`) rather than an axis-aligned box: a street runs at an angle
// to the world axes, and the AABB of anything turned with it is far fatter than the object — that is the invisible
// square you bump into well before you reach the tricycle.

import * as THREE from 'three/webgpu';
import { KIT_LOTS } from '../gubat-landmarks.js';
import { parkTreeSites } from '../city-grid.js';
import { mulberry32 } from '../random.js';
import { frontageSpans } from './junctions.js';

const AWNING_COLORS = [0xb5302c, 0x1f6b45, 0x214e91, 0xc9952b, 0xd7d1bf, 0x2d7f86, 0xbb4f28, 0x7b2d2d];
const TARPS = [0xb5302c, 0xd9822b, 0x245996, 0x2d7f5b, 0xe4dcc6, 0xc9b12f, 0x7c3445];

/**
 * Bind the kit to one street.
 *   kit        the mesh buckets + sign atlas from ./kit.js
 *   colliders  the array the street hands back to main.js
 *   frameAt(z) -> { f, basis } for the street's centreline
 *   pointAt(z, lateral) -> a world point beside it
 *   laterals   { sidewalkOuter, facade, wallLateral, floorH } — measured off the roadway edge, so they follow the
 *              street's class (Manook is 12 m wide, Bonifacio 9 m)
 *   crossings  [z, roadwayWidth] of every cross street the frontage must keep out of
 */
export function createFrontage({ kit, colliders, frameAt, pointAt, laterals, crossings, junctionClear = 3.5 }) {
  const { sidewalkOuter: SIDEWALK_OUTER, facade: FACADE, wallLateral: WALL_LATERAL, floorH: FLOOR_H } = laterals;
  // The furniture and the setback lots are placed off the street's own roadway, not Manook's: a 9 m street keeps its
  // poles, parked tricycles and stall rows 1.5 m nearer the centreline, otherwise they all end up on the sidewalk.
  const POLE_LAT = SIDEWALK_OUTER - 0.22;
  const TRIKE_LAT = SIDEWALK_OUTER - 3.8;
  const BIKE_LAT = SIDEWALK_OUTER - 3.45;
  const HOUSE_LAT = FACADE + 2.85;

  const lzOf = (side, lateral) => -side * lateral;
  const basisPoint = (b, lx, lz) => ({
    x: b.x + lx * Math.cos(b.ry) + lz * Math.sin(b.ry),
    z: b.z - lx * Math.sin(b.ry) + lz * Math.cos(b.ry)
  });
  const pick = (arr, rnd) => arr[Math.min(arr.length - 1, Math.floor(rnd() * arr.length))];
  const spans = (zA, zB) => frontageSpans(zA, zB, crossings, junctionClear);

  function reserveStrip(side, zA, zB, latA, latB, pad = 0.2) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const z of [zA, (zA + zB) / 2, zB]) {
      for (const lat of [latA, latB]) {
        const p = pointAt(z, side * lat);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
      }
    }
    KIT_LOTS.push({ x0: minX - pad, x1: maxX + pad, z0: minZ - pad, z1: maxZ + pad });
    return { minX, maxX, minZ, maxZ };
  }

  // Most of the street furniture stands at an angle to the world axes (Manook runs ~79° to the z-axis), so an
  // axis-aligned box around it is far fatter than the object — the fat square you bump into well before you reach
  // the tricycle. These use the engine's oriented box (`obb`) so the collider follows the object, and their half
  // extents are the real silhouette, not the model's generous canopy footprint.
  function addOrientedCollider(basis, lx, lz, hx, hz, top) {
    const cs = Math.cos(basis.ry), sn = Math.sin(basis.ry);
    const c = basisPoint(basis, lx, lz);
    const ex = hx * Math.abs(cs) + hz * Math.abs(sn);
    const ez = hx * Math.abs(sn) + hz * Math.abs(cs);
    colliders.push({
      obb: { cx: c.x, cz: c.z, cs, sn, hx, hz },
      minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez, minY: 0, maxY: top
    });
  }

  function addAabbReserve(basis, lx0, lx1, lz0, lz1, top, { collider = true, pad = 0.3, collidePad = 0 } = {}) {
    const pts = [[lx0, lz0], [lx1, lz0], [lx1, lz1], [lx0, lz1]].map(([lx, lz]) => basisPoint(basis, lx, lz));
    const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x));
    const minZ = Math.min(...pts.map((p) => p.z)), maxZ = Math.max(...pts.map((p) => p.z));
    KIT_LOTS.push({ x0: minX - pad, x1: maxX + pad, z0: minZ - pad, z1: maxZ + pad });
    if (collider) {
      const c = basisPoint(basis, (lx0 + lx1) / 2, (lz0 + lz1) / 2);
      colliders.push({
        obb: {
          cx: c.x, cz: c.z, cs: Math.cos(basis.ry), sn: Math.sin(basis.ry),
          hx: Math.abs(lx1 - lx0) / 2 + collidePad, hz: Math.abs(lz1 - lz0) / 2 + collidePad
        },
        minX: minX - collidePad, maxX: maxX + collidePad, minZ: minZ - collidePad, maxZ: maxZ + collidePad,
        minY: 0, maxY: top
      });
    }
    return { minX, maxX, minZ, maxZ };
  }

  function addConcreteStrip(side, zA, zB, latA, latB, color = 0xbdb8aa) {
    for (const [a, b] of spans(zA, zB)) addConcreteStripSpan(side, a, b, latA, latB, color);
  }

  function addConcreteStripSpan(side, zA, zB, latA, latB, color = 0xbdb8aa) {
    const n = Math.max(1, Math.ceil((zB - zA) / 8));
    for (let i = 0; i < n; i++) {
      const a = zA + (zB - zA) * i / n, b = zA + (zB - zA) * (i + 1) / n;
      const zm = (a + b) / 2, { f, basis } = frameAt(zm);
      const W = (b - a) / Math.max(0.55, Math.abs(f.tz));
      const latMid = (latA + latB) / 2, depth = Math.abs(latB - latA);
      kit.box('trim', color, basis, 0, 0.105, lzOf(side, latMid), W + 0.04, 0.19, depth);
    }
  }

  function gableRoof(basis, side, lat, depth, W, top, roofColor, rise = 1.05) {
    const span = depth + 1.0, slopeLen = Math.hypot(span / 2 + 0.12, rise);
    const ang = Math.atan2(rise, span / 2);
    const zc = lzOf(side, lat + depth / 2);
    for (const dir of [1, -1]) {
      const lz = zc + dir * side * (span / 4);
      kit.box('roof', roofColor, basis, 0, top + rise / 2 + 0.04, lz, W + 1.05, 0.13, slopeLen + 0.14, { rx: dir * side * ang });
    }
    kit.box('roof', 0x3d3e3c, basis, 0, top + rise + 0.05, zc, W + 1.08, 0.1, 0.3);
  }

  function addShopHouse(side, zA, zB, opts = {}) {
    for (const [a, b] of spans(zA, zB)) addShopHouseSpan(side, a, b, opts);
  }

  function addShopHouseSpan(side, zA, zB, opts = {}) {
    const {
      floors = 2, color = 0xdcd7c6, trim = 0xeeeae0, roofColor = 0x835038, roof = 'flat',
      depth = 9.5, lat = FACADE, signName = null, awning = true, shop = true, reserve = true,
      rng = mulberry32(Math.round(Math.abs(zA * 131.7 + zB * 71.3 + side * 997)))
    } = opts;
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = Math.max(3.4, (zB - zA) / Math.max(0.55, Math.abs(f.tz)));
    const H = floors * FLOOR_H + 0.28;
    const zc = lzOf(side, lat + depth / 2);
    // Concrete forecourt between the sidewalk band and the shop wall
    const foreCol = pick([0xc7c1b2, 0xbfb9aa, 0xcdc7b8, 0xb8b2a4], rng);
    kit.box('trim', foreCol, basis, 0, 0.105, lzOf(side, (SIDEWALK_OUTER + FACADE + 0.35) / 2),
      W + 0.08, 0.19, FACADE + 0.35 - SIDEWALK_OUTER);
    kit.box('wall', color, basis, 0, H / 2, zc, W, H, depth);
    kit.box('trim', 0xb5af9f, basis, 0, 0.29, lzOf(side, lat - 0.025), W + 0.04, 0.56, 0.15);
    for (const s of [-1, 1]) kit.box('trim', trim, basis, s * (W / 2 - 0.15), 1.55, lzOf(side, lat - 0.06), 0.3, 2.65, 0.2);
    for (let fl = 1; fl < floors; fl++) {
      kit.box('trim', trim, basis, 0, fl * FLOOR_H + 0.06, lzOf(side, lat - 0.04), W + 0.06, 0.15, 0.16);
    }
    const bays = Math.max(1, Math.round(W / 3.25)), bayW = W / bays;
    const darkCols = [0x343c3c, 0x212b2d, 0x5b6360, 0x2d3638, 0x6c6f67];
    if (shop) {
      for (let i = 0; i < bays; i++) {
        const lx = -W / 2 + (i + 0.5) * bayW;
        kit.box('dark', pick(darkCols, rng), basis, lx, 1.52, lzOf(side, lat - 0.075), bayW - 0.42, 2.32, 0.11);
        kit.box('trim', trim, basis, lx, 2.79, lzOf(side, lat - 0.1), bayW - 0.34, 0.11, 0.16);
        if (i > 0) kit.box('trim', trim, basis, -W / 2 + i * bayW, 1.5, lzOf(side, lat - 0.09), 0.15, 2.56, 0.13);
      }
    }
    for (let fl = 1; fl < floors; fl++) {
      for (let i = 0; i < bays; i++) {
        const lx = -W / 2 + (i + 0.5) * bayW;
        const ww = Math.min(1.4, Math.max(0.8, bayW - 1.05));
        const wy = fl * FLOOR_H + 1.56;
        kit.box('dark', 0x1b292d, basis, lx, wy, lzOf(side, lat - 0.035), ww, 1.26, 0.1);
        kit.box('trim', trim, basis, lx, wy - 0.69, lzOf(side, lat - 0.065), ww + 0.24, 0.12, 0.19);
        kit.box('trim', trim, basis, lx, wy + 0.69, lzOf(side, lat - 0.05), ww + 0.14, 0.09, 0.14);
        kit.box('trim', trim, basis, lx, wy, lzOf(side, lat - 0.06), 0.055, 1.15, 0.08);
      }
    }
    if (signName) {
      const sw = Math.min(W - 0.7, 7.4), sh = 0.68, sy = 3.06;
      kit.box('trim', 0x333532, basis, 0, sy, lzOf(side, lat - 0.12), sw + 0.17, sh + 0.17, 0.13);
      kit.sign(signName, basis, 0, sy, lzOf(side, lat - 0.2), sw, sh, side > 0 ? 0 : Math.PI);
    }
    if (awning && shop) {
      const aw = Math.max(2.6, Math.min(W - 0.9, 6.4)), proj = 1.35;
      const ac = pick(AWNING_COLORS, rng);
      kit.box('tarp', ac, basis, 0, 2.52, lzOf(side, lat - proj / 2 + 0.02), aw, 0.055, proj, { rx: side * 0.16 });
      kit.box('trim', 0x8c897c, basis, 0, 2.43, lzOf(side, lat - proj + 0.02), aw, 0.055, 0.06);
    }
    if (roof === 'gable') gableRoof(basis, side, lat, depth, W, H, roofColor, 0.95 + rng() * 0.35);
    else {
      kit.box('roof', roofColor, basis, 0, H + 0.11, zc, W + 0.5, 0.22, depth + 0.5);
      kit.box('trim', trim, basis, 0, H + 0.17, lzOf(side, lat - 0.05), W + 0.46, 0.28, 0.2);
    }
    if (reserve) addAabbReserve(basis, -W / 2, W / 2, lzOf(side, lat), lzOf(side, lat + depth), H + 0.6);
    return { basis, W, H };
  }

  function addHouse(side, zA, zB, opts = {}) {
    for (const [a, b] of spans(zA, zB)) addHouseSpan(side, a, b, opts);
  }

  function addHouseSpan(side, zA, zB, opts = {}) {
    const {
      floors = 1, color = 0xd8d3c5, trim = 0xe9e5da, roofColor = 0x86513a, roof = 'gable',
      depth = 8.2, lat = HOUSE_LAT, porch = true, signName = null, rng = mulberry32(Math.round(Math.abs(zA * 97.1 + zB * 31.7 + side * 773))),
      plank = false, reserve = true, wallColor = null
    } = opts;
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = Math.max(4.6, (zB - zA) / Math.max(0.55, Math.abs(f.tz)));
    const fh = 2.85, H = floors * fh + 0.2;
    const zc = lzOf(side, lat + depth / 2);
    kit.box('wall', color, basis, 0, H / 2, zc, W, H, depth);
    kit.box('trim', 0xaeaa9c, basis, 0, 0.26, lzOf(side, lat - 0.02), W + 0.03, 0.5, 0.14);
    if (plank) {
      for (let y = 0.7; y < H - 0.2; y += 0.62) kit.box('trim', 0x5d4630, basis, 0, y, lzOf(side, lat - 0.03), W + 0.02, 0.035, 0.07);
      for (let i = 0; i <= 2; i++) kit.box('trim', 0x6b5138, basis, -W / 2 + i * W / 2, H / 2, lzOf(side, lat - 0.034), 0.14, H, 0.085);
    }
    const bays = Math.max(2, Math.round(W / 3.4)), bayW = W / bays;
    for (let fl = 0; fl < floors; fl++) {
      for (let i = 0; i < bays; i++) {
        const lx = -W / 2 + (i + 0.5) * bayW;
        const wy = fl * fh + 1.48;
        if (fl === 0 && i === Math.floor(bays / 2)) {
          kit.box('trim', trim, basis, lx, wy - 0.05, lzOf(side, lat - 0.04), 1.12, 2.16, 0.12);
          kit.box('dark', 0x2a3331, basis, lx, wy - 0.05, lzOf(side, lat - 0.09), 0.9, 1.98, 0.08);
        } else {
          const ww = Math.min(1.25, bayW - 1.05);
          kit.box('trim', trim, basis, lx, wy, lzOf(side, lat - 0.035), ww + 0.2, 1.28, 0.11);
          kit.box('dark', 0x1b282b, basis, lx, wy, lzOf(side, lat - 0.075), ww, 1.08, 0.08);
          kit.box('trim', trim, basis, lx, wy, lzOf(side, lat - 0.09), 0.05, 1.06, 0.06);
        }
      }
    }
    if (porch) {
      const pc = roofColor;
      kit.box('roof', pc, basis, -W * 0.12, 2.46, lzOf(side, lat - 0.56), W * 0.56, 0.075, 1.22, { rx: side * 0.12 });
      for (const sx of [-0.39, 0.15]) {
        kit.box('trim', 0x6a5a45, basis, sx * W, 1.23, lzOf(side, lat - 1.08), 0.12, 2.44, 0.12);
      }
      if (signName) {
        const sw = Math.min(W * 0.42, 3.2), sh = 0.55, sy = 2.72;
        kit.box('trim', 0x333532, basis, -W * 0.12, sy, lzOf(side, lat - 0.13), sw + 0.14, sh + 0.14, 0.1);
        kit.sign(signName, basis, -W * 0.12, sy, lzOf(side, lat - 0.2), sw, sh, side > 0 ? 0 : Math.PI);
      }
    } else if (signName) {
      const sw = Math.min(W - 0.9, 3.3), sh = 0.58, sy = 2.65;
      kit.box('trim', 0x333532, basis, 0, sy, lzOf(side, lat - 0.12), sw + 0.14, sh + 0.14, 0.11);
      kit.sign(signName, basis, 0, sy, lzOf(side, lat - 0.19), sw, sh, side > 0 ? 0 : Math.PI);
    }
    if (roof === 'gable') gableRoof(basis, side, lat, depth, W, H, roofColor, 0.9 + rng() * 0.35);
    else {
      kit.box('roof', roofColor, basis, 0, H + 0.1, zc, W + 0.45, 0.2, depth + 0.45);
      kit.box('trim', trim, basis, 0, H + 0.36, lzOf(side, lat - 0.03), W + 0.4, 0.5, 0.2);
      for (const sx of [-1, 1]) kit.box('trim', trim, basis, sx * (W / 2 - 0.1), H + 0.34, zc, 0.2, 0.48, depth + 0.36);
    }
    if (reserve) addAabbReserve(basis, -W / 2, W / 2, lzOf(side, lat), lzOf(side, lat + depth), H + 1.1);
    return { basis, W, H };
  }

  function addWallRun(side, zA, zB, color, opts = {}) {
    for (const [a, b] of spans(zA, zB)) addWallRunSpan(side, a, b, color, opts);
  }

  function addWallRunSpan(side, zA, zB, color, opts = {}) {
    const { height = 1.85, gate = null, capColor = 0xe4e0d4, collide = true, postEvery = 5.5 } = opts;
    reserveStrip(side, zA, zB, SIDEWALK_OUTER + 0.25, SIDEWALK_OUTER + 1.05, 0.1);
    // The gate belongs to this run only: a run split around a cross street must not keep a gate that fell outside it,
    // or the wall and its posts carry on into the junction (that is what covered Dote Lane).
    const g = gate && gate[0] >= zA && gate[1] <= zB ? gate : null;
    const spans = g ? [[zA, g[0]], [g[1], zB]] : [[zA, zB]];
    for (const [sa, sb] of spans) {
      if (sb - sa < 0.5) continue;
      const n = Math.max(1, Math.ceil((sb - sa) / postEvery));
      for (let i = 0; i < n; i++) {
        const a = sa + (sb - sa) * i / n, b = sa + (sb - sa) * (i + 1) / n;
        const zm = (a + b) / 2, { f, basis } = frameAt(zm);
        const W = (b - a) / Math.max(0.55, Math.abs(f.tz)) + 0.04;
        kit.box('wall', color, basis, 0, 0.08 + height / 2, lzOf(side, WALL_LATERAL), W, height, 0.26);
        kit.box('trim', capColor, basis, 0, 0.08 + height + 0.06, lzOf(side, WALL_LATERAL), W + 0.07, 0.14, 0.36);
        if (collide) addOrientedCollider(basis, 0, lzOf(side, WALL_LATERAL), W / 2, 0.16, height + 0.25);
      }
    }
    if (g) {
      const [ga, gb] = g;
      for (const gz of [ga, gb]) {
        const { basis } = frameAt(gz);
        kit.box('trim', 0xd5d0c2, basis, 0, 1.2, lzOf(side, WALL_LATERAL), 0.52, 2.34, 0.52);
        kit.box('trim', capColor, basis, 0, 2.44, lzOf(side, WALL_LATERAL), 0.64, 0.15, 0.64);
      }
      const gm = (ga + gb) / 2, { f, basis } = frameAt(gm);
      const gw = Math.max(1.2, (gb - ga) / Math.max(0.55, Math.abs(f.tz)) - 0.62);
      const gateH = 1.72;
      kit.box('trim', 0x22272a, basis, 0, 0.34 + gateH / 2, lzOf(side, WALL_LATERAL), gw, gateH, 0.07);
      for (let i = 1; i < 6; i++) {
        kit.box('trim', 0x50565a, basis, -gw / 2 + gw * i / 6, 0.34 + gateH / 2, lzOf(side, WALL_LATERAL), 0.055, gateH, 0.11);
      }
      kit.box('trim', 0x7a8084, basis, 0, 0.34 + gateH * 0.5, lzOf(side, WALL_LATERAL), gw, 0.07, 0.12);
    }
  }

  function addBougainvillea(side, z, color = 0xd23c86, spread = 1.5) {
    const { basis } = frameAt(z);
    const rnd = mulberry32(Math.round(Math.abs(z * 811.3 + side * 97)));
    for (let i = 0; i < 5; i++) {
      const lx = (rnd() - 0.5) * spread * 2;
      const lat = WALL_LATERAL - 0.12 + (rnd() - 0.5) * 0.55;
      const y = 1.85 + rnd() * 0.95;
      const s = 0.5 + rnd() * 0.45;
      kit.blob('foliage', i % 2 ? 0x2f5d2d : 0x3f7135, basis, lx, y, lzOf(side, lat), s, s * 0.8, s);
    }
    for (let i = 0; i < 5; i++) {
      const lx = (rnd() - 0.5) * spread * 2;
      const lat = WALL_LATERAL - 0.2 + (rnd() - 0.5) * 0.4;
      const y = 2.0 + rnd() * 1.0;
      const s = 0.34 + rnd() * 0.34;
      kit.blob('accent', i % 3 === 0 ? 0xe06a4d : color, basis, lx, y, lzOf(side, lat), s, s * 0.8, s);
    }
  }

  function addTree(z, lateral, scale = 1.15, species = 0, y = 0) {
    const p = pointAt(z, lateral);
    parkTreeSites.push({ x: p.x, y, z: p.z, scale, species, tier: 1 });
  }

  function addPole(side, z, opts = {}) {
    const { f, basis } = frameAt(z);
    const p = basisPoint(basis, 0, lzOf(side, POLE_LAT));
    // concrete pole
    kit.cyl('trim', 0x9b9a92, null, p.x, 0.22 + 4.7, p.z, 0.105, 0.17, 9.4, { seg: 8 });
    // crossarms across the road (local z), two levels
    for (const [y, off] of [[8.52, 0], [7.92, 0.18]]) {
      kit.box('trim', 0x4b4a42, basis, 0, y, lzOf(side, POLE_LAT + off), 0.15, 0.15, 2.5);
      for (const oz of [-0.95, -0.32, 0.32, 0.95]) {
        kit.cyl('trim', 0xcfcabd, basis, 0, y + 0.19, lzOf(side, POLE_LAT + off + oz), 0.06, 0.08, 0.22, { seg: 6 });
      }
    }
    if (opts.transformer) {
      for (const tx of [-0.42, 0.42]) {
        kit.cyl('trim', 0x737779, basis, tx, 6.95, lzOf(side, POLE_LAT - 0.34), 0.3, 0.3, 0.82, { seg: 10 });
        kit.cyl('trim', 0xb3b0a4, basis, tx, 7.45, lzOf(side, POLE_LAT - 0.34), 0.07, 0.09, 0.24, { seg: 6 });
      }
      kit.box('trim', 0x3f4345, basis, 0, 7.5, lzOf(side, POLE_LAT - 0.34), 1.25, 0.08, 0.12);
    }
    colliders.push({
      minX: p.x - 0.21, maxX: p.x + 0.21, minZ: p.z - 0.21, maxZ: p.z + 0.21, minY: 0, maxY: 9.4
    });
    return { x: p.x, z: p.z, basis: { x: p.x, z: p.z, ry: basis.ry }, side, top: 8.82 };
  }

  function addTrike(z, side, color, jitter = 0) {
    const { f } = frameAt(z);
    const wp = pointAt(z, side * TRIKE_LAT);
    const basis = { x: wp.x, z: wp.z, ry: f.ry + jitter };
    const sc = -side; // sidecar on the kerb side
    const wheel = (x, zz, r) => {
      kit.cyl('dark', 0x17181a, basis, x, r + 0.02, zz, r, r, 0.12, { rx: Math.PI / 2, seg: 10 });
      kit.cyl('trim', 0x8d9396, basis, x, r + 0.02, zz, r * 0.42, r * 0.42, 0.145, { rx: Math.PI / 2, seg: 8 });
    };
    wheel(0.72, 0, 0.29); wheel(-0.72, 0, 0.29); wheel(-0.08, sc * 0.62, 0.28);
    // motorcycle
    kit.box('trim', color, basis, -0.04, 0.58, 0, 1.22, 0.24, 0.24);
    kit.box('trim', color, basis, 0.25, 0.82, 0, 0.42, 0.26, 0.3);
    kit.box('dark', 0x1d2022, basis, -0.26, 0.87, 0, 0.64, 0.13, 0.33);
    kit.box('trim', 0x3c4043, basis, -0.8, 0.72, 0, 0.34, 0.08, 0.42);
    kit.box('trim', 0x3c4145, basis, 0.63, 1.06, 0, 0.07, 0.07, 0.66);
    kit.box('trim', 0x7d8285, basis, 0.63, 0.67, 0, 0.07, 0.78, 0.085, { rz: -0.22 });
    kit.box('trim', 0xefd38a, basis, 0.79, 0.93, 0, 0.1, 0.15, 0.17);
    kit.box('trim', 0xb32222, basis, -0.86, 0.74, 0, 0.08, 0.14, 0.16);
    kit.box('dark', 0x9fb9bc, basis, 0.73, 1.34, 0, 0.045, 0.48, 0.58);
    // sidecar
    kit.box('trim', color, basis, -0.05, 0.58, sc * 0.6, 1.18, 0.46, 0.5);
    kit.box('trim', color, basis, 0.52, 0.5, sc * 0.6, 0.25, 0.34, 0.44);
    kit.box('dark', 0x1e2224, basis, -0.22, 0.87, sc * 0.6, 0.58, 0.12, 0.4);
    // canopy and posts
    const roofCol = color === 0xd0d0c8 ? 0x3c4448 : color;
    kit.box('trim', roofCol, basis, -0.05, 1.6, sc * 0.3, 1.54, 0.06, 1.18);
    for (const px of [0.62, -0.64]) for (const pz of [sc * 0.88, -sc * 0.17]) {
      kit.box('trim', 0x666c6f, basis, px, 1.22, pz, 0.055, 0.74, 0.055);
    }
    addOrientedCollider(basis, 0, 0, 1.00, 0.74, 1.65);
  }

  function addMotorbike(z, side, color, jitter = 0) {
    const { f } = frameAt(z);
    const wp = pointAt(z, side * BIKE_LAT);
    const basis = { x: wp.x, z: wp.z, ry: f.ry + jitter };
    for (const x of [0.66, -0.66]) {
      kit.cyl('dark', 0x17181a, basis, x, 0.3, 0, 0.27, 0.27, 0.1, { rx: Math.PI / 2, seg: 10 });
      kit.cyl('trim', 0x8c9295, basis, x, 0.3, 0, 0.12, 0.12, 0.12, { rx: Math.PI / 2, seg: 8 });
    }
    kit.box('trim', color, basis, -0.05, 0.58, 0, 1.05, 0.26, 0.24);
    kit.box('trim', color, basis, 0.2, 0.84, 0, 0.4, 0.25, 0.28);
    kit.box('dark', 0x1d2022, basis, -0.26, 0.88, 0, 0.62, 0.12, 0.3);
    kit.box('trim', 0x3b4044, basis, 0.6, 1.08, 0, 0.06, 0.06, 0.62);
    kit.box('trim', 0x7d8285, basis, 0.59, 0.68, 0, 0.065, 0.75, 0.08, { rz: -0.23 });
    kit.box('trim', 0xefd38a, basis, 0.74, 0.95, 0, 0.09, 0.14, 0.15);
    kit.box('trim', 0xb32222, basis, -0.78, 0.75, 0, 0.07, 0.13, 0.15);
    addOrientedCollider(basis, 0, 0, 0.86, 0.38, 1.2);
  }

  function addTreeAt(side, z, offset, scale, species = 2) {
    addTree(z, side * offset, scale, species);
  }

  function addPalm(z, lateral, height = 7.8, lean = 0.11, seed = 1) {
    const rnd = mulberry32(Math.round(Math.abs(z * 173.1 + lateral * 71.7 + seed * 19)));
    const { f } = frameAt(z);
    const p = pointAt(z, lateral);
    const basis = { x: p.x, z: p.z, ry: f.ry };
    const h = height;
    const ln = lean * (rnd() < 0.5 ? -1 : 1) * (0.55 + rnd() * 0.7);
    kit.cyl('trim', 0x8d7d65, basis, Math.sin(ln) * h / 2, (Math.cos(ln) * h) / 2, 0, 0.145, 0.235, h, { seg: 7, rz: -ln });
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      kit.cyl('trim', i % 2 ? 0x9c8b71 : 0x77684f, basis, Math.sin(ln) * h * t, Math.cos(ln) * h * t, 0,
        0.23 - t * 0.075, 0.25 - t * 0.075, 0.13, { seg: 7, rz: -ln });
    }
    const tx = Math.sin(ln) * h, ty = Math.cos(ln) * h;
    const greens = [0x3c7330, 0x4a8538, 0x2f6429, 0x568e3f];
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (rnd() - 0.5) * 0.28;
      const d1 = 0.2 + rnd() * 0.12, l1 = 1.45 + rnd() * 0.4;
      const d2 = 0.7 + rnd() * 0.35, l2 = 2.2 + rnd() * 0.7;
      const c = pick(greens, rnd);
      const x1 = Math.cos(d1) * Math.cos(a), y1 = -Math.sin(d1), z1 = -Math.cos(d1) * Math.sin(a);
      kit.box('foliage', c, basis, tx + x1 * l1 / 2, ty + y1 * l1 / 2, z1 * l1 / 2, l1, 0.055, 0.34,
        { rz: -d1, ry: a });
      const sx = tx + x1 * l1, sy = ty + y1 * l1, sz = z1 * l1;
      const x2 = Math.cos(d2) * Math.cos(a), y2 = -Math.sin(d2), z2 = -Math.cos(d2) * Math.sin(a);
      kit.box('foliage', c, basis, sx + x2 * l2 / 2, sy + y2 * l2 / 2, sz + z2 * l2 / 2, l2, 0.05, 0.42,
        { rz: -d2, ry: a });
    }
    for (const a of [0.7, 3.6]) {
      const d = 1.22, len = 2.1;
      const x = Math.cos(d) * Math.cos(a), y = -Math.sin(d), z = -Math.cos(d) * Math.sin(a);
      kit.box('foliage', 0x9c7c44, basis, tx + x * len / 2, ty + y * len / 2, z * len / 2, len, 0.05, 0.32,
        { rz: -d, ry: a });
    }
    for (const [bx, bz] of [[0.12, 0.1], [-0.1, -0.12]]) {
      kit.blob('trim', 0x6f5b34, basis, tx + bx, ty - 0.19, bz, 0.15, 0.18, 0.15);
    }
    colliders.push({ minX: p.x - 0.20, maxX: p.x + 0.20, minZ: p.z - 0.20, maxZ: p.z + 0.20, minY: 0, maxY: h });
  }

  function addBooth(side, zA, zB, signName, color = 0xdfd9cb) {
    for (const [a, b] of spans(zA, zB)) addBoothSpan(side, a, b, signName, color);
  }

  function addBoothSpan(side, zA, zB, signName, color = 0xdfd9cb) {
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = Math.max(2.6, (zB - zA) / Math.max(0.55, Math.abs(f.tz)));
    const depth = 2.45, lat = FACADE + 0.4, H = 2.62;
    reserveStrip(side, zA, zB, SIDEWALK_OUTER + 0.3, lat + depth + 0.2, 0.15);
    addConcreteStrip(side, zA, zB, SIDEWALK_OUTER, lat + depth + 0.1, 0xc6c0b1);
    kit.box('wall', color, basis, 0, H / 2, lzOf(side, lat + depth / 2), W, H, depth);
    kit.box('dark', 0x252f31, basis, 0, 1.25, lzOf(side, lat - 0.04), W - 0.75, 2.05, 0.08);
    kit.box('trim', 0x777a77, basis, 0, 2.27, lzOf(side, lat - 0.06), W + 0.06, 0.1, 0.14);
    kit.box('roof', 0x7a4d3a, basis, 0, H + 0.11, lzOf(side, lat + depth / 2), W + 0.7, 0.16, depth + 0.7);
    kit.box('tarp', pick(AWNING_COLORS, mulberry32(Math.round(Math.abs(zm * 31)))), basis, 0, 2.5, lzOf(side, lat - 0.52),
      W - 0.2, 0.05, 1.05, { rx: side * 0.18 });
    const sw = Math.min(W - 0.35, 3.4), sy = 2.9;
    kit.box('trim', 0x343634, basis, 0, sy, lzOf(side, lat - 0.15), sw + 0.14, 0.68, 0.1);
    kit.sign(signName, basis, 0, sy, lzOf(side, lat - 0.22), sw, 0.58, side > 0 ? 0 : Math.PI);
    addOrientedCollider(basis, 0, lzOf(side, lat + depth / 2), W / 2, depth / 2, H + 0.2);
  }

  function addStall(side, zA, zB, signName, rng) {
    for (const [a, b] of spans(zA, zB)) addStallSpan(side, a, b, signName, rng);
  }

  function addStallSpan(side, zA, zB, signName, rng) {
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = Math.max(3.2, (zB - zA) / Math.max(0.55, Math.abs(f.tz)));
    const lat0 = FACADE, lat1 = FACADE + 2.9;
    reserveStrip(side, zA, zB, SIDEWALK_OUTER + 0.35, lat1 + 0.35, 0.15);
    addConcreteStrip(side, zA, zB, SIDEWALK_OUTER, lat1 + 0.25, 0xc5beae);
    const main = 0xe1dbcb, wood = 0x6e583c, metal = 0x5f6668;
    // posts and back board
    for (const lx of [-W / 2 + 0.2, 0, W / 2 - 0.2]) {
      for (const lat of [lat0, lat1]) {
        kit.box('trim', metal, basis, lx, 1.4, lzOf(side, lat), 0.075, 2.72, 0.075);
      }
    }
    kit.box('tarp', pick([0x326b54, 0x8f3b33, 0x3c5f84, 0x7c6b4d], rng), basis, 0, 1.72,
      lzOf(side, lat1 - 0.02), W - 0.15, 2.15, 0.055);
    // counter with a slanted display front and crates of goods
    kit.box('wall', main, basis, 0, 0.62, lzOf(side, lat0 + 0.36), W - 0.32, 1.06, 0.62);
    kit.box('trim', wood, basis, 0, 1.16, lzOf(side, lat0 + 0.36), W - 0.2, 0.07, 0.74);
    const goods = [0xd9852c, 0xb33a2e, 0xe0c044, 0x4c8a3c, 0xded6c4, 0x8d5e35, 0x557f9f];
    const crateCount = Math.max(3, Math.round(W / 1.15));
    for (let i = 0; i < crateCount; i++) {
      const lx = -W / 2 + 0.55 + (i / Math.max(1, crateCount - 1)) * (W - 1.1);
      const ch = 0.24 + rng() * 0.3;
      kit.box('trim', pick(goods, rng), basis, lx, 1.2 + ch / 2, lzOf(side, lat0 + (rng() - 0.5) * 0.3),
        0.62 + rng() * 0.2, ch, 0.42);
    }
    // a couple of hanging garments / sacks at the side
    for (let i = 0; i < 3; i++) {
      kit.box('tarp', pick(goods, rng), basis, -W / 2 + 0.4 + i * 0.38, 1.78, lzOf(side, lat0 + 0.05),
        0.28, 0.7 + rng() * 0.25, 0.05);
    }
    // sloped tarp roof: high at the back, low over the counter
    const span = lat1 - lat0 + 0.55;
    const roofCol = pick(TARPS, rng);
    kit.box('tarp', roofCol, basis, 0, 2.82, lzOf(side, (lat0 + lat1) / 2 - 0.16), W + 0.45, 0.06, span, { rx: side * 0.09 });
    kit.box('tarp', 0xe5dfce, basis, 0, 2.875, lzOf(side, (lat0 + lat1) / 2 - 0.16), (W + 0.45) * 0.3, 0.02, span, { rx: side * 0.09 });
    // sign above the front edge
    const sw = Math.min(W - 0.85, 4.8), sy = 2.44;
    kit.box('trim', 0x343634, basis, 0, sy, lzOf(side, lat0 - 0.18), sw + 0.12, 0.65, 0.075);
    kit.sign(signName, basis, 0, sy, lzOf(side, lat0 - 0.23), sw, 0.56, side > 0 ? 0 : Math.PI);
    addOrientedCollider(basis, 0, lzOf(side, (lat0 + lat1) / 2), W / 2, (lat1 - lat0) / 2 + 0.05, 2.9);
  }

  function addCaltex(side, zA, zB) {
    const PUMP_LAT = SIDEWALK_OUTER + 5.8;
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = (zB - zA) / Math.max(0.55, Math.abs(f.tz));
    const lat0 = SIDEWALK_OUTER + 0.25, lat1 = SIDEWALK_OUTER + 14.8;
    reserveStrip(side, zA, zB, 9.2, lat1 + 0.4, 0.25);
    addConcreteStrip(side, zA, zB, SIDEWALK_OUTER, lat1 + 0.2, 0xbfb9aa);
    // low boundary wall along the back of the lot
    kit.box('wall', 0xcac4b4, basis, 0, 0.62, lzOf(side, lat1 + 0.05), W, 1.05, 0.22);
    kit.box('trim', 0xe2ddd0, basis, 0, 1.19, lzOf(side, lat1 + 0.05), W + 0.04, 0.12, 0.31);
    // canopy over the pump islands
    const canHalf = Math.min(W / 2 - 3.6, 7.4), canLatA = SIDEWALK_OUTER + 2.4, canLatB = SIDEWALK_OUTER + 9.2;
    const canLatMid = (canLatA + canLatB) / 2, canDepth = canLatB - canLatA;
    const postCol = 0xdcd8cc, red = 0xc51f25;
    const canY = 4.82;
    for (const sx of [-canHalf + 0.7, canHalf - 0.7]) {
      for (const lat of [canLatA + 0.9, canLatB - 0.9]) {
        kit.box('trim', postCol, basis, sx, 2.35, lzOf(side, lat), 0.38, 4.7, 0.38);
        kit.box('trim', 0xb8b2a5, basis, sx, 0.45, lzOf(side, lat), 0.62, 0.5, 0.62);
      }
    }
    kit.box('trim', 0xe7e3d8, basis, 0, canY + 0.28, lzOf(side, canLatMid), canHalf * 2 + 1.2, 0.32, canDepth + 1.1);
    // red fascia band around the canopy and white stripe
    const fw = canHalf * 2 + 1.4, fd = canDepth + 1.3;
    for (const lat of [canLatA - 0.55, canLatB + 0.55]) {
      kit.box('trim', red, basis, 0, canY, lzOf(side, lat), fw, 0.56, 0.16);
      kit.box('trim', 0xf1ede2, basis, 0, canY - 0.22, lzOf(side, lat), fw, 0.16, 0.18);
    }
    for (const sx of [-(canHalf + 0.65), canHalf + 0.65]) {
      kit.box('trim', red, basis, sx, canY, lzOf(side, canLatMid), 0.16, 0.56, fd);
    }
    // CALTEX on the street face and at the far end
    kit.box('trim', 0xf3f1e8, basis, 0, canY + 0.08, lzOf(side, canLatA - 0.65), 4.9, 1.04, 0.12);
    kit.sign('CALTEX', basis, 0, canY + 0.08, lzOf(side, canLatA - 0.74), 4.5, 0.82, side > 0 ? 0 : Math.PI);
    kit.sign('CALTEX', basis, canHalf + 0.84, canY, lzOf(side, canLatMid), 4.3, 0.8, side > 0 ? Math.PI / 2 : -Math.PI / 2);
    // pump islands
    for (const sx of [-3.15, 3.15]) {
      kit.box('trim', 0xd1ccc0, basis, sx, 0.32, lzOf(side, PUMP_LAT), 4.6, 0.24, 1.35);
      kit.box('tarp', 0xe2b52e, basis, sx, 0.445, lzOf(side, PUMP_LAT), 4.55, 0.02, 1.3);
      for (const px of [-1.15, 1.15]) {
        kit.box('trim', red, basis, sx + px, 1.35, lzOf(side, PUMP_LAT), 0.72, 1.7, 0.55);
        kit.box('trim', 0xf2efe4, basis, sx + px, 1.55, lzOf(side, PUMP_LAT - 0.29), 0.52, 0.62, 0.06);
        kit.box('dark', 0x1e2d32, basis, sx + px, 1.65, lzOf(side, PUMP_LAT - 0.33), 0.4, 0.26, 0.03);
        kit.box('trim', 0x3c4445, basis, sx + px, 2.27, lzOf(side, PUMP_LAT), 0.79, 0.12, 0.6);
        kit.box('trim', 0x282b2c, basis, sx + px + 0.46, 1.2, lzOf(side, PUMP_LAT), 0.055, 1.08, 0.055, { rz: 0.22 });
      }
      addOrientedCollider(basis, sx, lzOf(side, PUMP_LAT), 2.35, 0.8, 2.4);
    }
    // small convenience store at the back corner
    const kx = canHalf - 2.4, klat = lat1 - 1.4, kw = 6.6, kd = 3.6, kh = 3.25;
    kit.box('wall', 0xe4dfd0, basis, kx, kh / 2, lzOf(side, klat), kw, kh, kd);
    kit.box('roof', 0x8a8d8a, basis, kx, kh + 0.14, lzOf(side, klat), kw + 0.6, 0.2, kd + 0.6);
    kit.box('dark', 0x233134, basis, kx - 0.6, 1.45, lzOf(side, klat - kd / 2 - 0.03), kw - 2.3, 2.2, 0.08);
    kit.box('tarp', red, basis, kx - 0.6, 2.78, lzOf(side, klat - kd / 2 - 0.5), kw - 1.9, 0.055, 1.0, { rx: side * 0.15 });
    kit.box('trim', 0xeeeeea, basis, kx - 0.6, 3.42, lzOf(side, klat - kd / 2 - 1.05), kw - 2.7, 0.34, 0.09);
    addOrientedCollider(basis, kx, lzOf(side, klat), 3.4, 2, kh + 0.2);
  }

  function addConstructionSite(side, zA, zB, rng) {
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = (zB - zA) / Math.max(0.55, Math.abs(f.tz));
    const latFence = SIDEWALK_OUTER + 0.7, latBack = SIDEWALK_OUTER + 12.6;
    reserveStrip(side, zA, zB, SIDEWALK_OUTER + 0.35, latBack, 0.25);
    addConcreteStrip(side, zA, zB, SIDEWALK_OUTER, latBack, 0xb4ada0);
    // Red-orange corrugated construction hoarding in 2.4 m panels with galvanised posts
    const panels = Math.max(1, Math.round(W / 2.4)), pw = W / panels;
    for (let i = 0; i < panels; i++) {
      const lx = -W / 2 + (i + 0.5) * pw;
      const col = i % 3 === 0 ? 0xc0492b : i % 3 === 1 ? 0xb83f26 : 0xca5636;
      kit.box('roof', col, basis, lx, 1.42, lzOf(side, latFence), pw - 0.05, 2.42, 0.065);
      kit.box('trim', 0x9a3520, basis, lx, 2.66, lzOf(side, latFence), pw + 0.02, 0.1, 0.11);
      kit.box('trim', 0x666966, basis, lx - pw / 2, 1.38, lzOf(side, latFence), 0.075, 2.62, 0.11);
      for (let r = 0; r < 5; r++) {
        kit.box('roof', i % 2 ? 0xa13822 : 0xd16845, basis, lx, 0.52 + r * 0.46, lzOf(side, latFence - 0.04),
          pw - 0.1, 0.032, 0.025);
      }
    }
    addOrientedCollider(basis, 0, lzOf(side, latFence), W / 2 + 0.15, 0.14, 2.75);
    // Concrete frame of the building going up behind the fence
    const frameW = W - 6.0, latA = SIDEWALK_OUTER + 4.2, latB = SIDEWALK_OUTER + 11.4, floors = 2, fh = 3.1;
    const cols = 4, rows = 3;
    const lxs = Array.from({ length: cols + 1 }, (_, i) => -frameW / 2 + (i / cols) * frameW);
    const lats = [latA, (latA + latB) / 2, latB];
    for (const lx of lxs) {
      for (const lat of lats) {
        kit.box('trim', 0xb9b4a8, basis, lx, (floors * fh) / 2 + 0.22, lzOf(side, lat), 0.38, floors * fh, 0.38);
      }
    }
    for (let fl = 0; fl <= floors; fl++) {
      const y = 0.22 + fl * fh;
      for (const lat of lats) kit.box('trim', 0xb2ada1, basis, 0, y, lzOf(side, lat), frameW + 0.42, 0.36, 0.32);
      for (const lx of lxs) kit.box('trim', 0xaaa599, basis, lx, y, lzOf(side, (latA + latB) / 2), 0.32, 0.36, latB - latA + 0.4);
    }
    // poured first-floor slab, stacks of hollow blocks and rebar
    kit.box('trim', 0xc2bdb1, basis, 0, 0.22 + fh * 0.82, lzOf(side, (latA + latB) / 2), frameW - 0.4, 0.14, latB - latA - 0.3);
    const stackCols = [0xa9a49a, 0x8e8b83];
    for (let s = 0; s < 3; s++) {
      const sx = -frameW / 2 + 1.2 + s * 1.15, slat = latA - 0.9;
      for (let k = 0; k < 5; k++) {
        kit.box('trim', stackCols[k % 2], basis, sx + (k % 2 ? 0.03 : -0.02), 0.5 + k * 0.2, lzOf(side, slat + (k % 3) * 0.03),
          0.62, 0.19, 0.42);
      }
    }
    for (let i = 0; i < 7; i++) {
      kit.cyl('trim', 0x76695b, basis, frameW / 2 - 1.5 + (i - 3) * 0.07, 3.75, lzOf(side, latA + 0.4),
        0.022, 0.022, 2.3, { seg: 5, rx: (rng() - 0.5) * 0.28, rz: (rng() - 0.5) * 0.35 });
    }
    // sand heap and a wheelbarrow-ish pile
    kit.blob('trim', 0xc9bfa5, basis, -frameW / 2 + 2.4, 0.42, lzOf(side, latA - 1.5), 1.2, 0.5, 1.45);
    addOrientedCollider(basis, 0, lzOf(side, (latA + latB) / 2), frameW / 2 + 0.3, (latB - latA) / 2 + 0.3, 6.5);
  }

  function addMuralWall(side, zA, zB, rng) {
    for (const [a, b] of spans(zA, zB)) addMuralWallSpan(side, a, b, rng);
  }

  function addMuralWallSpan(side, zA, zB, rng) {
    const zm = (zA + zB) / 2, { f, basis } = frameAt(zm);
    const W = (zB - zA) / Math.max(0.55, Math.abs(f.tz));
    const latW = WALL_LATERAL;
    reserveStrip(side, zA, zB, SIDEWALK_OUTER + 0.25, latW + 0.35, 0.1);
    kit.box('wall', 0xe9e1cf, basis, 0, 1.3, lzOf(side, latW + 0.18), W, 2.6, 0.38);
    kit.box('trim', 0x5f615e, basis, 0, 2.66, lzOf(side, latW + 0.18), W + 0.08, 0.14, 0.5);
    // painted mural panels: big flat fields, sun, waves, leaves, and geometric Gubat-sun bands
    const palette = [0x1f8a8a, 0xf0b93c, 0xe35a3a, 0x2f9a62, 0x2e6fb0, 0xf2d06b, 0xc9447a, 0x67b7b0];
    const panels = Math.max(4, Math.round(W / 1.85)), pw = W / panels;
    for (let i = 0; i < panels; i++) {
      const lx = -W / 2 + (i + 0.5) * pw;
      const col = palette[i % palette.length];
      const tall = i % 3 === 0 ? 2.15 : i % 3 === 1 ? 1.35 : 1.75;
      const y0 = i % 3 === 1 ? 1.55 : 0.95;
      kit.box('accent', col, basis, lx, y0, lzOf(side, latW - 0.035), pw - 0.1, tall, 0.035);
    }
    for (let i = 0; i < panels + 1; i++) {
      const lx = -W / 2 + i * pw;
      const col = i % 2 ? 0xf4efe0 : 0x243d42;
      kit.box('accent', col, basis, lx, 0.62, lzOf(side, latW - 0.065), 0.11, 0.78, 0.045);
      kit.box('accent', col, basis, lx, 2.1, lzOf(side, latW - 0.065), 0.11, 0.34, 0.045);
    }
    // painted sunburst and wave motif in relief over the fields
    for (let i = 0; i < 6; i++) {
      const lx = -W / 2 + 1.4 + i * (W - 2.8) / 5;
      const y = 1.4 + (i % 2 ? 0.28 : -0.08);
      kit.blob('accent', i % 2 ? 0xf8e7a2 : 0x246c74, basis, lx, y, lzOf(side, latW - 0.07), 0.28, 0.28, 0.035);
      kit.box('accent', i % 2 ? 0xe35a3a : 0xf0b93c, basis, lx, y + 0.52, lzOf(side, latW - 0.07), 0.1, 0.5, 0.035, { rz: (i % 2 ? 1 : -1) * 0.35 });
    }
    const sw = Math.min(4.8, W - 2.2), sy = 2.12;
    kit.box('trim', 0x2b3334, basis, 0, sy, lzOf(side, latW - 0.18), sw + 0.14, 0.75, 0.08);
    kit.sign('GUBAT MURAL', basis, 0, sy, lzOf(side, latW - 0.24), sw, 0.64, side > 0 ? 0 : Math.PI);
    addOrientedCollider(basis, 0, lzOf(side, latW + 0.18), W / 2, 0.22, 2.9);
  }

  /** A run of hedge or overgrown fence along the kerb — Gubat's side streets grow over everything. Split at junctions. */
  function addHedge(side, zA, zB, { lat = WALL_LATERAL - 0.08, height = 1.55, spread = 1.0 } = {}) {
    const greens = [0x27552b, 0x2b5f2e, 0x357033, 0x3f7d38, 0x4a8a3c];
    for (const [a, b] of spans(zA, zB)) {
      const n = Math.max(3, Math.round((b - a) / 1.4));
      for (let i = 0; i <= n; i++) {
        const zm = a + (b - a) * (i / n), { basis } = frameAt(zm);
        const rnd = mulberry32(Math.round(Math.abs(zm * 733.1 + side * 131)));
        const s = (0.5 + rnd() * 0.9) * spread;
        kit.blob('foliage', greens[Math.floor(rnd() * greens.length)], basis,
          (rnd() - 0.5) * 1.2, height + (rnd() - 0.5) * 0.6 + s * 0.3, lzOf(side, lat + (rnd() - 0.5) * 0.9),
          s, s * (0.65 + rnd() * 0.45), s);
      }
    }
  }

  return {
    spans, lzOf, basisPoint, frameAt, pick, colliders,
    reserveStrip, addOrientedCollider, addAabbReserve, addConcreteStrip, addShopHouse, addHouse, addWallRun,
    addBougainvillea, addHedge, addTree, addTreeAt, addPalm, addPole, addTrike, addMotorbike, addBooth, addStall,
    addCaltex, addConstructionSite, addMuralWall
  };
}
