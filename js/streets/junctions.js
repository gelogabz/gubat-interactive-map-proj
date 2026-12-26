// Cross-street clearing for the authored street frontages (js/streets/). A kerbside run — shop-houses, walls,
// paving, booths, stalls — must not be built across a cross street, so each run is split around the junction
// corridors its street declares. Dependency-free on purpose: the authored street modules need three.js, this does
// not, so it can be unit-tested on its own.

/**
 * The sub-spans of [zA, zB] that stay clear of every `[z, roadwayWidth]` crossing, in order.
 * `clear` is the kerb kept free either side of a crossing (a cross street's own wrapping sidewalk sits inside it);
 * pieces shorter than `minRun` are dropped rather than built as slivers.
 */
export function frontageSpans(zA, zB, crossings, clear = 3.5, minRun = 2.5) {
  let runs = [[zA, zB]];
  for (const [cz, w] of crossings) {
    const lo = cz - w / 2 - clear, hi = cz + w / 2 + clear;
    runs = runs.flatMap(([s, e]) => (e <= lo || s >= hi) ? [[s, e]] : [[s, lo], [hi, e]]);
  }
  return runs.filter(([s, e]) => e - s >= minRun);
}
