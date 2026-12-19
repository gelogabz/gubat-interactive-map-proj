// js/forest.js — where Gubat's canopy is, in one place.
//
// The satellite view of Gubat is mostly green: the hills and the fields inland are wooded, the town's lots are full of
// trees, and the shore has its mangroves. Two things read from this one field — the tree scatter (which is dense in a
// grove and open in a clearing) and the ground material (which paints the canopy floor dark green with a crown mottle),
// so a grove looks like a grove from the air as well as from the street.
//
// Plain maths on purpose: js/tsl-materials.js mirrors the same two sines in TSL for the ground shader.

/** 0 in the open fields, 1 in the densest grove */
function forestCover(x, z) {
  // ~2 km groves, ~700 m clumps: fine enough that the town sits in several of them rather than inside one
  const a = Math.sin(x * 0.0031 + 1.3) * Math.sin(z * 0.0026 - 0.4);
  const b = Math.sin(x * 0.0089 - 0.7) * Math.sin(z * 0.0074 + 2.1);
  const v = 0.44 + 0.5 * (a + 0.5 * b);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export { forestCover };
