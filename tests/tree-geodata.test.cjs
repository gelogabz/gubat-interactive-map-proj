const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');

// The tree candidates are generated inline by tools/build-gubat.mjs (a Float32Array of x, z pairs), not fetched from a
// gzip sidecar as the upstream Manhattan set was.
const source = readFileSync(join(__dirname, '../js/tree-geodata.js'), 'utf8');
const trees = new Function(`${source.replace('export const REAL_TREES', 'const REAL_TREES')}\nreturn REAL_TREES;`)();
const geo = new Function(`${readFileSync(join(__dirname, '../js/gubat-geodata.js'), 'utf8').replace('export const GEO', 'const GEO')}\nreturn GEO;`)();

function inside(ring, x, z) {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if ((ring[i + 1] > z) !== (ring[j + 1] > z) &&
      x < (ring[j] - ring[i]) * (z - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit;
  }
  return hit;
}

test('tree candidates are unique, quantized, and on the Gubat land ring', () => {
  assert.ok(trees instanceof Float32Array);
  assert.ok(trees.length >= 2 && trees.length % 2 === 0);
  const ring = geo.manhattan;
  const seen = new Set();
  for (let i = 0; i < trees.length; i += 2) {
    const x = trees[i], z = trees[i + 1];
    assert.ok(Number.isFinite(x) && Number.isFinite(z));
    // the array is Float32, so a 0.1 m quantum comes back a hair off the decimal
    const tenth = (v) => Math.abs(v * 10 - Math.round(v * 10)) < 5e-3;
    assert.ok(tenth(x) && tenth(z), 'positions are quantized to 0.1 m');
    const key = `${x},${z}`;
    assert.ok(!seen.has(key), 'quantized locations must not create duplicate trees');
    seen.add(key);
    // the ring closes inland at x = -5,600, past the national road the western candidates line
    assert.ok(inside(ring, x, z), `(${x}, ${z}) is on the land ring, not out over nothing`);
  }
});

test('the candidates cover the town, not one street', () => {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < trees.length; i += 2) {
    minX = Math.min(minX, trees[i]); maxX = Math.max(maxX, trees[i]);
    minZ = Math.min(minZ, trees[i + 1]); maxZ = Math.max(maxZ, trees[i + 1]);
  }
  // the named roads run from the fishponds in the north to the shore in the south
  assert.ok(maxZ - minZ > 3000, `the candidates span the town's streets north to south (${maxZ - minZ} m)`);
  assert.ok(maxX - minX > 800, `and west to east (${maxX - minX} m)`);
});
