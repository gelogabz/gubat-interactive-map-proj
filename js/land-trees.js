// js/land-trees.js — trees over the land itself, not only along the streets.
//
// Gubat is a green town: its satellite view is mostly canopy, so the fields, the hills and the gaps between the houses
// are planted too, on a jittered grid whose spacing follows the distance from the town centre and the shared canopy
// field in js/forest.js — so the trees stand in the groves the ground material paints, and the clearings stay open.
//
// The caller supplies the two facts this module cannot know on its own:
//   isFree(x, z)  ground that can take a tree — not a road, a house, a pond or the sand
//   y(x, z)       how high the ground is there, so a tree in the hills is not buried
//   spacing(x, z) how far apart the trees stand there, in metres

import { mulberry32 } from './random.js';
import { forestCover } from './forest.js';

function scatterLandTrees({ isFree, y, centre, spacing = null, near = 15, mid = 23, far = 34, seed = 1337, max = 120000 } = {}) {
  const sites = [];
  const rnd = mulberry32(seed);
  const [cx, cz] = centre;
  const band = spacing || ((x, z) => {
    const d = Math.hypot(x - cx, z - cz);
    return d < 900 ? near : d < 2200 ? mid : far;
  });
  for (let x = -6200; x <= 3200; x += far) {
    for (let z = -4400; z <= 5700; z += far) {
      // jitter within the cell so no grid shows, and step the fine bands in half-steps
      const step = band(x, z);
      const steps = Math.max(1, Math.round(far / step));
      for (let sx = 0; sx < steps; sx++) {
        for (let sz = 0; sz < steps; sz++) {
          const px = x + ((sx + rnd()) / steps) * far;
          const pz = z + ((sz + rnd()) / steps) * far;
          const f = forestCover(px, pz);
          if (rnd() < 1 - (0.08 + 0.86 * f * f)) continue; // groves are nearly closed, clearings nearly empty
          if (!isFree(px, pz)) continue;
          const r = rnd();
          sites.push({
            x: px, y: y(px, pz), z: pz,
            scale: (f > 0.4 ? 1.05 : 0.85) * (0.85 + r * 0.5),
            species: r < 0.45 ? 0 : r < 0.75 ? 1 : 2
          });
          if (sites.length >= max) return sites;
        }
      }
    }
  }
  return sites;
}

export { scatterLandTrees };
