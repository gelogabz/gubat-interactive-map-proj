const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { Script } = require('node:vm');
const { gunzipSync, gzipSync } = require('node:zlib');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const compressed = readFileSync(join(__dirname, '../js/building-geodata.bin.gz'));
const source = readFileSync(join(__dirname, '../js/building-geodata.js'), 'utf8')
  .replace('import.meta.url', JSON.stringify('https://example.test/city/js/building-geodata.js'))
  .replace('export const REAL_BUILDINGS', 'const REAL_BUILDINGS');
const script = new Script(`(async () => { ${source}\nreturn REAL_BUILDINGS; })()`);

function loadBuildings(bytes = compressed, status = 200) {
  return script.runInNewContext({ URL, Response, DecompressionStream,
    fetch: async url => {
      assert.equal(url.href, 'https://example.test/city/js/building-geodata.bin.gz');
      return new Response(bytes, { status });
    }
  });
}
const buildings = loadBuildings();

function area(ring) {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j].x * ring[i].z - ring[i].x * ring[j].z;
  }
  return sum / 2;
}

test('the compressed survey retains every footprint, courtyard and quantized dimension', async () => {
  const REAL_BUILDINGS = await buildings;
  // The satellite-derived set the app renders (Microsoft + Google), not the OpenStreetMap survey this file used to pin
  assert.equal(REAL_BUILDINGS.length, 4508);
  let holes = 0;
  for (const building of REAL_BUILDINGS) {
    // nothing carries a roof height, so it follows the footprint: 6 m under 45 m², 10 m under 120 m², 13 m above
    assert.ok([6, 10, 13].includes(building.height), `height ${building.height} follows the footprint`);
    assert.ok(building.year === 0 || (building.year >= 1600 && building.year <= 2100 && building.year % 10 === 0));
    const points = [];
    assert.ok(building.polygons.length > 0);
    for (const polygon of building.polygons) {
      holes += polygon.holes.length;
      assert.ok(area(polygon.outer) > 0, 'Exterior winds counterclockwise in x/z.');
      for (const hole of polygon.holes) assert.ok(area(hole) < 0, 'Courtyards wind clockwise.');
      for (const ring of [polygon.outer, ...polygon.holes]) {
        assert.ok(ring.length >= 3);
        for (let i = 0; i < ring.length; i++) {
          const point = ring[i], next = ring[(i + 1) % ring.length];
          assert.ok(Number.isInteger(point.x * 2) && Number.isInteger(point.z * 2));
          assert.ok(point.x !== next.x || point.z !== next.z, 'No duplicate closing or adjacent vertices.');
          points.push(point);
        }
      }
    }
    assert.equal(building.minX, Math.min(...points.map(p => p.x)));
    assert.equal(building.maxX, Math.max(...points.map(p => p.x)));
    assert.equal(building.minZ, Math.min(...points.map(p => p.z)));
    assert.equal(building.maxZ, Math.max(...points.map(p => p.z)));
    assert.equal(building.cx, (building.minX + building.maxX) / 2);
    assert.equal(building.cz, (building.minZ + building.maxZ) / 2);
  }
  // the satellite footprints are plain outlines with no courtyards (the OSM survey had 661)
  assert.equal(holes, 0);
});

test('surveyed buildings surround the town the map draws', async () => {
  const REAL_BUILDINGS = await buildings;
  // Gubat's own landmarks (js/gubat-anchors.js, coordinates Gelo confirmed): the town must be measured around them
  for (const [name, x, z] of [
    ['Gubat Parish Church', 42.9, 3.9],
    ['Gubat Public Market', -175, -137],
    ['Gubat Municipal Hall', -131, 281],
    ['Gubat Transport Terminal', -216, -68]
  ]) {
    const near = REAL_BUILDINGS.filter((b) => Math.hypot(b.cx - x, b.cz - z) < 60);
    assert.ok(near.length > 5, `${name} has the town's houses and shops around it (${near.length} within 60 m)`);
  }
  // and the whole set sits inside the land ring the rest of the app uses
  const geo = new Script(`${read('js/gubat-geodata.js').replace('export const GEO', 'const GEO')}\nGEO.manhattan`).runInNewContext();
  const inside = (x, z) => {
    let hit = false;
    for (let i = 0, j = geo.length - 2; i < geo.length; j = i, i += 2) {
      if ((geo[i + 1] > z) !== (geo[j + 1] > z) &&
        x < (geo[j] - geo[i]) * (z - geo[i + 1]) / (geo[j + 1] - geo[i + 1]) + geo[i]) hit = !hit;
    }
    return hit;
  };
  const offLand = REAL_BUILDINGS.filter((b) => !inside(b.cx, b.cz));
  assert.equal(offLand.length, 0, 'every surveyed footprint is on the land, none in the bay');
});

test('building data reports HTTP and gzip failures', async () => {
  await assert.rejects(loadBuildings(compressed, 404), /Building data request failed: 404/);
  await assert.rejects(loadBuildings(Buffer.from('not gzip')));
});

test('building data rejects damaged headers, truncated streams and trailing bytes', async () => {
  const data = gunzipSync(compressed);
  const badVersion = Buffer.from(data);
  badVersion[3]++;
  const badOffsets = Buffer.from(data);
  badOffsets.writeUInt32LE(data.length, 4);
  for (const invalid of [data.subarray(0, 8), badVersion, badOffsets,
    data.subarray(0, data.length - 1), Buffer.concat([data, Buffer.from([0])])]) {
    await assert.rejects(loadBuildings(gzipSync(invalid)), /Invalid building data/);
  }
});
