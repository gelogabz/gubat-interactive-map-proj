const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

const random = loadModule(readFileSync(join(__dirname, '../js/random.js'), 'utf8'));
const source = readFileSync(join(__dirname, '../js/land-trees.js'), 'utf8');

// forest.js is two sines; the stub lets a test decide where the groves are.
const load = (forestCover) => loadModule(source, {
  imports: { './random.js': random, './forest.js': { forestCover } }
}).scatterLandTrees;

const anywhere = () => ({ isFree: () => true, y: () => 0, centre: [0, 0] });

test('the scatter is deterministic for a given seed and free of duplicates', () => {
  const scatter = load(() => 1);
  const a = scatter({ ...anywhere(), max: 400 });
  const b = scatter({ ...anywhere(), max: 400 });
  assert.deepEqual(a, b);
  assert.equal(a.length, 400);
  assert.equal(new Set(a.map((s) => `${s.x},${s.z}`)).size, 400);
});

test('the max stops the sweep early rather than being overshot', () => {
  const scatter = load(() => 1);
  assert.equal(scatter({ ...anywhere(), max: 25 }).length, 25);
});

test('nothing is planted on ground the caller says is not free', () => {
  const scatter = load(() => 1);
  const free = (x, z) => x > 0;
  const sites = scatter({ ...anywhere(), isFree: free, max: 500 });
  assert.ok(sites.length > 0);
  for (const s of sites) assert.ok(free(s.x, s.z));
});

test('trees stand on the height the caller reports', () => {
  const scatter = load(() => 1);
  const y = (x, z) => Math.round(x / 100) / 2;
  for (const s of scatter({ ...anywhere(), y, max: 300 })) assert.equal(s.y, y(s.x, s.z));
});

test('groves are denser than clearings', () => {
  const scatter = load(() => 1);
  const grove = scatter({ ...anywhere(), near: 24, mid: 24, far: 24, max: 500000 });
  const clearing = load(() => 0)({ ...anywhere(), near: 24, mid: 24, far: 24, max: 500000 });
  assert.ok(grove.length > clearing.length * 3, `${grove.length} vs ${clearing.length}`);
});

test('spacing follows the caller, so the hills can be tighter than the fields', () => {
  const scatter = load(() => 1);
  const wide = scatter({ ...anywhere(), spacing: () => 40, max: 500000 }).length;
  const tight = scatter({ ...anywhere(), spacing: () => 20, max: 500000 }).length;
  assert.ok(tight > wide * 2, `${tight} vs ${wide}`);
});
