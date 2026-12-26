// The shared street-frontage kit: one vertex-coloured bucket per material plus a single canvas sign atlas, so an
// authored street of a few hundred pieces still draws as a handful of meshes. Street-agnostic — the sign styles come
// in from the street module (js/streets/manook.js, js/streets/bonifacio.js) and everything else is machinery.
//
// Used through js/streets/frontage.js, which turns it into the add<Thing> helpers a street layout calls.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SIGN_COLS = 4, SIGN_ROWS = 16, SIGN_CELL_W = 512, SIGN_CELL_H = 128;

function makeBuckets() {
  const spec = {
    wall: { roughness: 0.9, metalness: 0.0 },
    roof: { roughness: 0.64, metalness: 0.28 },
    trim: { roughness: 0.83, metalness: 0.04 },
    dark: { roughness: 0.32, metalness: 0.28 },
    tarp: { roughness: 0.86, metalness: 0.0, side: THREE.DoubleSide },
    cable: { roughness: 0.9, metalness: 0.05 },
    foliage: { roughness: 0.93, metalness: 0.0 },
    accent: { roughness: 0.9, metalness: 0.0 }
  };
  const out = {};
  for (const [key, opts] of Object.entries(spec)) {
    out[key] = { geos: [], cast: key !== 'cable', material: new THREE.MeshStandardNodeMaterial({ vertexColors: true, ...opts }) };
  }
  out.cable.cast = false;
  return out;
}

function colorize(geo, hex) {
  const c = new THREE.Color(hex);
  const arr = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) c.toArray(arr, i);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
  return geo;
}

function narrow(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') g.deleteAttribute(key);
  }
  return g;
}

export function createKit(signStyles) {
  const buckets = makeBuckets();
  // Sign atlas is filled as the frontage is laid out, then painted into one canvas texture.
  const signCells = new Map();
  const signQueue = [];
  let dynamicStyles = 0;

  function addPart(key, color, geo, x, y, z, opts = {}) {
    const { basis = null, ry = 0, rx = 0, rz = 0 } = opts;
    if (rx) geo.rotateX(rx);
    if (rz) geo.rotateZ(rz);
    if (ry) geo.rotateY(ry);
    if (basis) {
      geo.rotateY(basis.ry);
      const c = Math.cos(basis.ry), s = Math.sin(basis.ry);
      geo.translate(basis.x + x * c + z * s, y, basis.z - x * s + z * c);
    } else {
      geo.translate(x, y, z);
    }
    buckets[key].geos.push(narrow(colorize(geo, color)));
  }
  const box = (key, color, basis, x, yc, z, w, h, d, opts) =>
    addPart(key, color, new THREE.BoxGeometry(w, h, d), x, yc, z, { basis, ...opts });
  const cyl = (key, color, basis, x, yc, z, rt, rb, h, opts = {}) =>
    addPart(key, color, new THREE.CylinderGeometry(rt, rb, h, opts.seg ?? 8), x, yc, z, { basis, ...opts });
  const blob = (key, color, basis, x, yc, z, sx, sy, sz) => {
    const geo = new THREE.SphereGeometry(1, 6, 4);
    geo.scale(sx, sy, sz);
    addPart(key, color, geo, x, yc, z, { basis });
  };
  function cable(p0, p1, sag, radius = 0.027) {
    const mid = new THREE.Vector3((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 - sag, (p0[2] + p1[2]) / 2);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...p0), mid, new THREE.Vector3(...p1));
    addPart('cable', 0x141518, new THREE.TubeGeometry(curve, 8, radius, 4, false), 0, 0, 0, {});
  }
  function sign(name, basis, x, y, z, w, h, ry = 0) {
    if (!signCells.has(name)) {
      if (signCells.size >= SIGN_COLS * SIGN_ROWS) return;
      signCells.set(name, signCells.size);
      if (!signStyles[name]) {
        const hue = (dynamicStyles++ * 71 + 15) % 360;
        signStyles[name] = { bg: `hsl(${hue} 55% 32%)`, fg: '#fff8e5', border: '#fff2c9' };
      }
    }
    signQueue.push({ idx: signCells.get(name), name, basis, x, y, z, w, h, ry });
  }

  function finish(group) {
    for (const [key, b] of Object.entries(buckets)) {
      if (!b.geos.length) continue;
      const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, b.material);
      mesh.name = `Manook-${key}`;
      mesh.castShadow = b.cast;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    if (!signQueue.length) return;
    // One canvas atlas for every signboard (4 columns x 12 rows), sampled by remapped plane UVs.
    const canvas = document.createElement('canvas');
    canvas.width = SIGN_COLS * SIGN_CELL_W;
    canvas.height = SIGN_ROWS * SIGN_CELL_H;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#888888'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const [name, idx] of signCells) {
      const col = idx % SIGN_COLS, row = Math.floor(idx / SIGN_COLS);
      const x0 = col * SIGN_CELL_W, y0 = row * SIGN_CELL_H;
      const st = signStyles[name];
      ctx.fillStyle = st.bg; ctx.fillRect(x0, y0, SIGN_CELL_W, SIGN_CELL_H);
      if (st.accent) { ctx.fillStyle = st.accent; ctx.fillRect(x0, y0, SIGN_CELL_W, 13); ctx.fillRect(x0, y0 + SIGN_CELL_H - 10, SIGN_CELL_W, 10); }
      ctx.strokeStyle = st.border; ctx.lineWidth = 9; ctx.strokeRect(x0 + 10, y0 + 10, SIGN_CELL_W - 20, SIGN_CELL_H - 20);
      ctx.fillStyle = st.fg;
      let size = 66;
      const setFont = () => { ctx.font = `800 ${size}px Archivo, Arial, sans-serif`; };
      setFont();
      while (ctx.measureText(name).width > SIGN_CELL_W - 64 && size > 26) { size -= 4; setFont(); }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const words = name.split(' ');
      if (ctx.measureText(name).width <= SIGN_CELL_W - 64 || words.length < 2) {
        ctx.fillText(name, x0 + SIGN_CELL_W / 2, y0 + SIGN_CELL_H / 2 + 2);
      } else {
        const cut = Math.ceil(words.length / 2);
        ctx.font = `800 ${Math.min(size, 52)}px Archivo, Arial, sans-serif`;
        ctx.fillText(words.slice(0, cut).join(' '), x0 + SIGN_CELL_W / 2, y0 + SIGN_CELL_H * 0.34);
        ctx.fillText(words.slice(cut).join(' '), x0 + SIGN_CELL_W / 2, y0 + SIGN_CELL_H * 0.68);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const signMat = new THREE.MeshBasicNodeMaterial({ map: tex, side: THREE.DoubleSide });
    const geos = [];
    for (const q of signQueue) {
      const g = new THREE.PlaneGeometry(q.w, q.h);
      const uv = g.attributes.uv;
      const col = q.idx % SIGN_COLS, row = Math.floor(q.idx / SIGN_COLS);
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        uv.setXY(i, (col + u) / SIGN_COLS, 1 - (row + 1 - v) / SIGN_ROWS);
      }
      uv.needsUpdate = true;
      if (q.ry) g.rotateY(q.ry);
      if (q.basis) {
        g.rotateY(q.basis.ry);
        const c = Math.cos(q.basis.ry), s = Math.sin(q.basis.ry);
        g.translate(q.basis.x + q.x * c + q.z * s, q.y, q.basis.z - q.x * s + q.z * c);
      } else g.translate(q.x, q.y, q.z);
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    if (merged) {
      const mesh = new THREE.Mesh(merged, signMat);
      mesh.name = 'Manook-signs';
      group.add(mesh);
    }
  }
  return { box, cyl, blob, cable, sign, finish };
}
