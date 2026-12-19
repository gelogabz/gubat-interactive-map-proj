#!/usr/bin/env node
// tools/qa-osm-overlay.mjs — writes qa/osm-overlay.html: the real OpenStreetMap raster map of the Gubat bbox with our
// own geometry (city-config.js ROADS, BLOCKS, water, landmarks) drawn on top, so a resident can check the port's
// streets against the place itself. Screenshot it with a browser (see qa/README.md).
//
// usage: node tools/qa-osm-overlay.mjs [zoom]   (zoom 14..17, default 16)
//
// Map data © OpenStreetMap contributors, ODbL 1.0 (tile.openstreetmap.org — light, one-off use, attribution kept).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, 'qa');
const argv = process.argv.slice(2).map(Number);
const Z = Math.max(14, Math.min(18, Number.isFinite(argv[0]) ? argv[0] : 16));
const TILE = 256;

// The world frame (tools/build-osm.mjs createFrame): x = east metres, z = south metres, bearing 0
const LAT0 = 12.92;
const LON0 = 124.1245;
const A = 6378137.0, E2 = 6.69437999014e-3;
const phi = (LAT0 * Math.PI) / 180, s = Math.sin(phi);
const KX = (Math.PI / 180) * (A / Math.sqrt(1 - E2 * s * s)) * Math.cos(phi);
const KY = (Math.PI / 180) * ((A * (1 - E2)) / Math.pow(1 - E2 * s * s, 1.5));
const toLatLon = (x, z) => [LAT0 - z / KY, LON0 + x / KX];

const n = 2 ** Z;
const worldToPixel = ([lat, lon]) => {
  const latRad = (lat * Math.PI) / 180;
  return [
    ((lon + 180) / 360) * n * TILE,
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n * TILE
  ];
};

const { ROADS, BLOCKS, LANDMARK_SITES } = await import(new URL('../js/city-config.js', import.meta.url).href);
const { GEO } = await import(new URL('../js/gubat-geodata.js', import.meta.url).href);

// The surveyed building footprints: the final set the app renders (qa/buildings-world.json, written by
// tools/build-buildings-sat.mjs), else the raw OpenStreetMap ones straight from the Overpass response
const osmToWorld = (g) => [(g.lon - LON0) * KX, -(g.lat - LAT0) * KY];
const finalBuildings = fs.existsSync(path.join(ROOT, 'qa/buildings-world.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'qa/buildings-world.json'), 'utf8'))
  : null;
const rawBuildings = finalBuildings || JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/data/gubat-osm.json'), 'utf8')).elements
  .filter((e) => e.type === 'way' && (e.tags || {}).building && e.geometry && e.geometry.length > 2)
  .map((e) => e.geometry.map(osmToWorld));

// The town sheet: the area a resident checks first (the poblacion, the shore and the fishponds). Roads beyond it are
// clipped by the viewport. usage: node tools/qa-osm-overlay.mjs [zoom] [minX minZ maxX maxZ]
const BOX = argv.length >= 5
  ? { minX: argv[1], minZ: argv[2], maxX: argv[3], maxZ: argv[4] }
  : { minX: -1250, maxX: 1250, minZ: -1950, maxZ: 1950 };

const corners = [[BOX.minX, BOX.minZ], [BOX.maxX, BOX.minZ], [BOX.minX, BOX.maxZ], [BOX.maxX, BOX.maxZ]]
  .map(([x, z]) => worldToPixel(toLatLon(x, z)));
const pad = 24;
const px0 = Math.floor((Math.min(...corners.map((c) => c[0])) - pad) / TILE);
const px1 = Math.ceil((Math.max(...corners.map((c) => c[0])) + pad) / TILE);
const py0 = Math.floor((Math.min(...corners.map((c) => c[1])) - pad) / TILE);
const py1 = Math.ceil((Math.max(...corners.map((c) => c[1])) + pad) / TILE);
const width = (px1 - px0) * TILE;
const height = (py1 - py0) * TILE;
const origin = [px0 * TILE, py0 * TILE];
const q = (v) => Math.round(v * 10) / 10;

// Tiles
let tiles = '';
for (let tx = px0; tx < px1; tx++) {
  for (let ty = py0; ty < py1; ty++) {
    tiles += `<img src="https://tile.openstreetmap.org/${Z}/${tx}/${ty}.png" style="left:${(tx - px0) * TILE}px;top:${(ty - py0) * TILE}px" alt="">\n`;
  }
}

// Our geometry, in image pixels
const poly = (pts, close = false) => pts.map(([x, z], i) => {
  const p = worldToPixel(toLatLon(x, z));
  return `${i ? 'L' : 'M'}${q(p[0] - origin[0])} ${q(p[1] - origin[1])}`;
}).join(' ') + (close ? ' Z' : '');

const layers = [];
layers.push(`<g fill="rgba(255,255,255,0.42)">`);
for (const ring of rawBuildings) layers.push(`<path d="${poly(ring, true)}"/>`);
layers.push('</g>');

layers.push(`<g fill="none" stroke="#ff00ff" stroke-width="2.5" stroke-dasharray="7 4" opacity="0.95">`);
const gapRuns = fs.existsSync(path.join(ROOT, 'qa/road-gaps-world.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'qa/road-gaps-world.json'), 'utf8'))
  : [];
for (const run of gapRuns) layers.push(`<path d="${poly(run)}"/>`);
layers.push('</g>');

layers.push(`<g fill="none" stroke="#ff2d55" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity="0.95">`);
for (const r of ROADS) layers.push(`<path d="${poly(r.pts.map((p) => [p.x, p.z]))}"/>`);
layers.push('</g>');

layers.push(`<g fill="none" stroke="#00e5ff" stroke-width="1.4" opacity="0.9">`);
for (const b of BLOCKS) layers.push(`<path d="${poly(b.poly.map((p) => [p.x, p.z]), true)}"/>`);
layers.push('</g>');

layers.push(`<g fill="rgba(0,229,255,0.18)" stroke="#00e5ff" stroke-width="1.2">`);
for (const [, flat] of GEO.water) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  layers.push(`<path d="${poly(pts, true)}"/>`);
}
layers.push('</g>');

layers.push(`<g fill="rgba(255,214,10,0.10)" stroke="#ffd60a" stroke-width="2">`);
const labels = [];
for (const [name, s] of Object.entries(LANDMARK_SITES)) {
  if (!s.ring) continue;
  const pts = [];
  for (let i = 0; i < s.ring.length; i += 2) pts.push([s.ring[i], s.ring[i + 1]]);
  layers.push(`<path d="${poly(pts, true)}"/>`);
  const p = worldToPixel(toLatLon(s.x, s.z));
  labels.push(`<text x="${q(p[0] - origin[0])}" y="${q(p[1] - origin[1])}" fill="#ffd60a" font="700 13px -apple-system, sans-serif" text-anchor="middle">${name}</text>`);
}
layers.push('</g>');
layers.push(`<g font="700 13px -apple-system, sans-serif" paint-order="stroke" stroke="#000" stroke-width="3">${labels.join('')}</g>`);

// Street names at the middle of each named polyline
const names = [];
for (const r of ROADS) {
  if (!r.name) continue;
  const mid = r.pts[Math.floor(r.pts.length / 2)];
  const p = worldToPixel(toLatLon(mid.x, mid.z));
  names.push(`<text x="${q(p[0] - origin[0])}" y="${q(p[1] - origin[1])}" fill="#fff" font="700 12px -apple-system, sans-serif" text-anchor="middle" paint-order="stroke" stroke="#000" stroke-width="3">${r.name}</text>`);
}

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Gubat Interactive Map — OSM overlay QA</title>
<style>
  html, body { margin: 0; background: #0b0f14; }
  #sheet { position: relative; width: ${width}px; height: ${height}px; }
  #sheet img { position: absolute; width: ${TILE}px; height: ${TILE}px; }
  #sheet svg { position: absolute; inset: 0; }
  #legend { position: fixed; left: 12px; top: 12px; z-index: 5; padding: 10px 12px; border-radius: 8px;
    background: rgba(8,12,16,0.88); color: #e8eef5; font: 600 13px -apple-system, sans-serif; line-height: 1.7; }
  #legend b { font-size: 14px; }
  #legend span { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
  #credit { position: fixed; right: 12px; bottom: 10px; z-index: 5; color: #cfd8e3; background: rgba(8,12,16,0.8);
    padding: 4px 8px; border-radius: 6px; font: 500 12px -apple-system, sans-serif; }
</style></head>
<body>
<div id="sheet">
${tiles}
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${layers.join('\n')}
${names.join('\n')}
</svg>
</div>
<div id="legend">
  <b>Gubat Interactive Map — our geometry on the real map</b><br>
  zoom ${Z} · box ${BOX.minX},${BOX.minZ} .. ${BOX.maxX},${BOX.maxZ} m (world x east, z south)<br>
  <span style="background:#ff2d55"></span>roads in our data (city-config.js ROADS)<br>
  <span style="background:#ff00ff"></span>stretches the imagery says are road but we have none within 20 m (tools/qa-road-diff.mjs)<br>
  <span style="background:#00e5ff"></span>sidewalk blocks &amp; fishponds / water<br>
  <span style="background:#ffd60a"></span>landmarks (schools, hospital, park, cemeteries)<br>
  <span style="background:rgba(255,255,255,0.45)"></span>${finalBuildings
    ? 'the building footprints the app renders (Microsoft + Google satellite-derived; the ones on a road are pulled back at load)'
    : 'OpenStreetMap building footprints (the app renders the satellite-derived set — run tools/build-buildings-sat.mjs)'}<br>
  <span style="background:#8a8f98"></span>OSM raster underneath
</div>
<div id="credit">Map data © OpenStreetMap contributors (ODbL)</div>
</body></html>
`;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'osm-overlay.html'), html);
console.log(`[qa] qa/osm-overlay.html — ${width}x${height} px, zoom ${Z}, ${(px1 - px0) * (py1 - py0)} tiles`);
console.log(`[qa] our data: ${ROADS.length} roads (${ROADS.filter((r) => r.name).length} named), ${BLOCKS.length} blocks, ${GEO.water.length} water bodies, ${Object.keys(LANDMARK_SITES).length} landmarks`);
