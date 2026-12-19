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
