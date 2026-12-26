// Gubat's own landmarks: the buildings and grounds the town knows by name, hand-placed in world metres (x east, z south
// of the frame origin). Positions confirmed by Gelo, who lives there, and cross-checked against OpenStreetMap and
// Google's own place data — this file is plain data so both js/gubat-landmarks.js (which builds them) and js/city-config.js
// (which labels them on the map) can read it without importing each other.
//
// { name, kind, x, z, w, d } — kind: church | hall | market | terminal | barangay | court | school

export const ANCHORS = [
  // Gelo gave the church's coordinates; it faces the park, which is why Christ The King Park is where it is
  { name: 'Gubat Parish Church', kind: 'church', x: 42.9, z: 3.9, w: 54, d: 48 },
  { name: 'Gubat Municipal Hall', kind: 'hall', x: -131, z: 281, w: 42, d: 28 },
  { name: 'Gubat Public Market', kind: 'market', x: -175, z: -137, w: 58, d: 40 },
  { name: 'Gubat District Hospital', kind: 'hospital', x: -492, z: -235, w: 111, d: 128 },
  { name: 'Gubat Transport Terminal', kind: 'terminal', x: -216, z: -68, w: 48, d: 24 },
  { name: 'Panganiban Barangay Hall', kind: 'barangay', x: -131, z: 553, w: 24, d: 18 },
  // The high school's covered court stands away from its classrooms, over on Dote Lane
  { name: 'Gubat NHS Multi-Purpose Court', kind: 'court', x: -166, z: 350, w: 34, d: 22 },
  // Schools and colleges the town has that OpenStreetMap does not outline
  { name: 'Naagtan Elementary School', kind: 'school', x: -163, z: -111, w: 64, d: 48 },
  { name: 'Eclectic Educational Center', kind: 'school', x: 14, z: -274, w: 42, d: 34 },
  { name: 'Database Technology College', kind: 'school', x: -122, z: -460, w: 52, d: 42 },
  { name: "Children's Nook", kind: 'school', x: -214, z: -603, w: 36, d: 30 }
];

// Lots whose OpenStreetMap outline puts them in the wrong place: use this box instead
export const LOT_OVERRIDE = new Map([['Gubat National High School', { x: -471, z: 356, w: 170, d: 190 }]]);

// Street centrelines, ordered south (z increasing) so that in every street's local frame the tangent runs south and
// +lateral is the east bank — the frame the street kits (js/streets/) and the facade picker (js/buildings.js) share.
export const MANOOK = [
  [-332.0, -729.1], [-265.7, -416.7], [-218.7, -179.3], [-197.2, -90.0],
  [-181.9, -18.8], [-146.2, 162.4], [-149.6, 259.6], [-158.4, 414.2]
];
export const BONIFACIO = [
  [-405.5, -820.8], [-545.9, -702.4], [-491.1, -539.8], [-465.2, -436.2], [-457.4, -389.5],
  [-440.8, -274.4], [-383.6, 167.3], [-361.5, 382.8], [-347.1, 590.5]
];

/** The local-frame helpers for one street polyline. */
function makeStreetFrame(points) {
  const segments = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = points[i], [bx, bz] = points[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    segments.push({ ax, az, bx, bz, dx, dz, len, tx: dx / len, tz: dz / len });
  }
  const zMin = Math.min(...points.map((p) => p[1]));
  const zMax = Math.max(...points.map((p) => p[1]));

  /** The street at world z: centre point, tangent, east/left normal and a yaw whose local +x runs south along it. */
  const at = (z) => {
    const zc = Math.max(zMin, Math.min(zMax, z));
    let s = segments[0];
    for (const seg of segments) {
      if (zc >= Math.min(seg.az, seg.bz) && zc <= Math.max(seg.az, seg.bz)) { s = seg; break; }
    }
    const f = Math.abs(s.bz - s.az) > 1e-6 ? (zc - s.az) / (s.bz - s.az) : 0;
    const x = s.ax + s.dx * f;
    return {
      x, z: zc, tx: s.tx, tz: s.tz,
      nx: s.tz, nz: -s.tx, // left of the southbound road = east bank
      ry: Math.atan2(-s.tz, s.tx)
    };
  };

  /** A point on the street at world z, `lateral` metres east (+ = left facing south) of the centreline. */
  const point = (z, lateral = 0) => {
    const f = at(z);
    return { ...f, x: f.x + f.nx * lateral, z: f.z + f.nz * lateral };
  };

  /** Nearest point on the street to (x, z); `d` is the distance from the centreline, `side` > 0 the east bank. */
  const nearest = (x, z) => {
    let best = null;
    for (const s of segments) {
      const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / (s.len * s.len)));
      const px = s.ax + s.dx * t, pz = s.az + s.dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) {
        const nx = s.tz, nz = -s.tx;
        best = {
          d, x: px, z: pz, tx: s.tx, tz: s.tz, nx, nz,
          side: (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1
        };
      }
    }
    return best;
  };

  return { at, point, nearest };
}

const manookFrame = makeStreetFrame(MANOOK);
export const manookAt = manookFrame.at;
export const manookPoint = manookFrame.point;
export const manookNearest = manookFrame.nearest;

const bonifacioFrame = makeStreetFrame(BONIFACIO);
export const bonifacioAt = bonifacioFrame.at;
export const bonifacioPoint = bonifacioFrame.point;
export const bonifacioNearest = bonifacioFrame.nearest;
