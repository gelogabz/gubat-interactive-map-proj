const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { Script } = require('node:vm');
const { gunzipSync, gzipSync } = require('node:zlib');

// js/terrain-geodata.js fetches its sidecar like the building set does, so it is evaluated the same way: in a VM with
// a stubbed fetch, over the real compressed file.
const compressed = readFileSync(join(__dirname, '../js/terrain-geodata.bin.gz'));
const source = readFileSync(join(__dirname, '../js/terrain-geodata.js'), 'utf8')
  .replace('import.meta.url', JSON.stringify('https://example.test/city/js/terrain-geodata.js'))
  .replace('export { NEAR, FAR, terrainHeightAt };', '');
const script = new Script(`(async () => { ${source}\nreturn { NEAR, FAR, terrainHeightAt }; })()`);

function loadTerrain(bytes = compressed, status = 200) {
  return script.runInNewContext({
    URL, Response, DecompressionStream, DataView, Int16Array, Math,
    fetch: async (url) => {
      assert.equal(url.href, 'https://example.test/city/js/terrain-geodata.bin.gz');
      return new Response(bytes, { status });
    }
  });
}
const terrain = loadTerrain();

test('the terrain grids decode: two height fields, quantized to 1 m, over the world frame', async () => {
  const { NEAR, FAR } = await terrain;
  assert.equal(NEAR.cell, 40, 'the near grid is fine enough for the town and its hills');
  assert.equal(FAR.cell, 400, 'the far grid is coarse: it is the horizon');
  for (const g of [NEAR, FAR]) {
    assert.ok(g.cols > 2 && g.rows > 2);
    assert.equal(g.heights.length, g.cols * g.rows);
    assert.ok(g.heights instanceof Int16Array);
    for (let i = 0; i < g.heights.length; i += 97) {
      const h = g.heights[i];
      assert.ok(Number.isInteger(h) && h >= 0 && h < 3000, `heights are whole metres above sea level (${h})`);
    }
  }
  // the near grid has to cover the land ring the rest of the app draws on
  assert.ok(NEAR.minX <= -5600 && NEAR.maxX >= 2584, 'x covers the land ring');
  assert.ok(NEAR.minZ <= -3786 && NEAR.maxZ >= 5090, 'z covers the land ring');
});

test('Gubat reads as Gubat: a low coastal town, hills inland, Mount Bulusan on the far grid', async () => {
  const { NEAR, FAR, terrainHeightAt } = await terrain;
  const at = (g, x, z) => {
    const c = Math.round((x - g.minX) / g.cell), r = Math.round((z - g.minZ) / g.cell);
    return g.heights[r * g.cols + c];
  };
  // the poblacion sits on a coastal shelf
  assert.ok(at(NEAR, 43, 4) < 20, `the parish church is low (${at(NEAR, 43, 4)} m)`);
  assert.ok(at(NEAR, -175, -137) < 20, 'so is the public market');
  // the hills start a few kilometres inland
  let highest = 0;
  for (const h of NEAR.heights) if (h > highest) highest = h;
  assert.ok(highest > 30, `the near grid carries the inland hills (highest ${highest} m)`);
  // Bulusan is the far grid's peak, ~17 km south-west, a little under its true 1,565 m
  let farHighest = 0;
  for (const h of FAR.heights) if (h > farHighest) farHighest = h;
  assert.ok(farHighest > 1400 && farHighest < 1600, `Mount Bulusan is on the horizon (${farHighest} m)`);
  // Bulusan's own coordinates (12.7696 N, 124.0553 E) in the world frame: x east, z south of 12.92 / 124.1245
  const summit = terrainHeightAt(-7509, 16639);
  assert.ok(summit > 1000, `and the sampler finds it where it stands (${summit.toFixed(0)} m)`);
  // the sea reads as sea, not as a hill
  assert.equal(terrainHeightAt(3000, 900), 0, 'out in the bay the height is 0');
  assert.equal(terrainHeightAt(-29000, 29000), 0, 'and at the far corner of the horizon grid');
});

test('terrain data reports HTTP and gzip failures, and rejects damaged headers', async () => {
  await assert.rejects(loadTerrain(compressed, 404), /Terrain data request failed: 404/);
  await assert.rejects(loadTerrain(Buffer.from('not gzip')), /Invalid terrain data/);
  const data = gunzipSync(compressed);
  const badMagic = Buffer.from(data);
  badMagic.write('XBT1', 0, 'latin1');
  const badVersion = Buffer.from(data);
  badVersion.writeUInt8(9, 4);
  const truncated = data.subarray(0, data.length - 1);
  for (const invalid of [badMagic, truncated]) {
    await assert.rejects(loadTerrain(gzipSync(invalid)), /Invalid terrain data/);
  }
});
