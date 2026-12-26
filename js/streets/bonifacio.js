import * as THREE from 'three/webgpu';
import { bonifacioAt, bonifacioPoint } from '../gubat-anchors.js';
import { mulberry32 } from '../random.js';
import { createKit } from './kit.js';
import { createFrontage } from './frontage.js';

// Bonifacio Street: the long street west of Manook, and the one Gubat National High School and the district hospital
// face. Its character is NOT Manook's. From the 2024 street-level panos (private/gubat-refs/bonifacio/): one shared
// concrete surface with no paint at all — no centre line, no edge lines, no crosswalks, just "Bonifacio St" brushed on
// the slab — no kerbs to speak of, and both banks mostly low weathered walls, plank fences and steel gates with the
// vegetation growing over and through everything (banana, papaya, coconut, broadleaf). The buildings are low and set
// back: a handful of sari-sari stores and variety shops, the school's long blue perimeter wall, the hospital compound.
// So this layout leans on walls, gates, hedges, trees and palms, and uses shopfronts sparingly.
//
// WHERE THE SIDES COME FROM: the named frontages are placed from Google's own coordinates for those places
// (private/gubat-refs/places.json), matched to the bank and the z the survey puts them on, and the run was then checked
// against the panos point by point (18 points, 4 headings each).

// The cross streets on Bonifacio, [world z, roadway width], north to south.
const CROSSINGS = [
  [-540, 8], [-505, 8], [-390, 8], [-274, 5.5], [-201, 8], [-20, 9], [104, 8], [167, 8], [383, 8], [591, 9]
];
const JUNCTION_CLEAR = 3.5;

// Bonifacio is 9 m of roadway, so its kerb sits 4.5 m off the centreline — narrower than Manook's 12 m. Same 3 m
// sidewalk band, then the 1.35 m concrete forecourt back to the shopfront.
const LATERALS = { sidewalkOuter: 7.5, facade: 8.85, wallLateral: 8.12, floorH: 3.05 };

const SIGN_STYLES = {
  'MANAYS HARDWARE': { bg: '#2f5f8f', fg: '#fff6d8', border: '#f0c24a' },
  'BARANGAY COTA NA DACO': { bg: '#f2efe6', fg: '#1c3f8f', border: '#1c3f8f' },
  'CHRIST CENTERED CHURCH': { bg: '#f1ede1', fg: '#7a4a3a', border: '#c9a97e' },
  'MANOOK BARANGAY HALL': { bg: '#f2efe6', fg: '#1c3f8f', border: '#1c3f8f' },
  'LIVING WORD ASSEMBLIES': { bg: '#e9eef2', fg: '#1f4f7a', border: '#b9c6d2' },
  'GUBAT DISTRICT HOSPITAL': { bg: '#eef3f0', fg: '#1c6d4f', border: '#1c6d4f', accent: '#c0392b' },
  'NORENS PHARMACY': { bg: '#f4f2e8', fg: '#1e7a4a', border: '#1e7a4a' },
  'FARMACIA GLORDAN': { bg: '#e9f0e6', fg: '#1c6d3f', border: '#1c6d3f' },
  'MAPC COOP': { bg: '#2f7a4c', fg: '#fff6d8', border: '#e3c14c' },
  'JJC SARI-SARI STORE': { bg: '#28774b', fg: '#fff7d4', border: '#f1d35c' },
  'GUBAT NATIONAL HIGH SCHOOL': { bg: '#1b4f9c', fg: '#ffffff', border: '#f2d24c' },
  'VARIETY STORE': { bg: '#2f6f9c', fg: '#fff6d8', border: '#f0c24a' },
  'VULCANIZING': { bg: '#3f4a52', fg: '#f2d24c', border: '#f2d24c' },
  'LOAD CENTER': { bg: '#1d6fa8', fg: '#ffffff', border: '#f1d256' },
  'PANADERYA': { bg: '#f0e3c4', fg: '#8e2d22', border: '#8e2d22' },
  'SARI-SARI STORE': { bg: '#e7b62b', fg: '#9c1c1c', border: '#9c1c1c' }
};

// Wall colours the panos show: weathered hollow block mostly, with the occasional painted run
const BLOCK = 0xcfc9ba, BLOCK_PALE = 0xdcd7c8, BLOCK_GREY = 0xc2beb2;
const GATE_RED = 0xab2f2c, GATE_GREEN = 0x2f6b45, GATE_WHITE = 0xe6e2d8, SCHOOL_BLUE = 0x2a5fa8;

export function buildBonifacioStreet(scene) {
  const group = new THREE.Group();
  group.name = 'BonifacioStreet';
  const colliders = [];
  const kit = createKit(SIGN_STYLES);
  const frameAt = (z) => {
    const f = bonifacioAt(z);
    return { f, basis: { x: f.x, z: f.z, ry: f.ry } };
  };
  const {
    addShopHouse, addHouse, addWallRun, addHedge, addBougainvillea,
    addTreeAt, addPalm, addPole, addTrike, addMotorbike,
    basisPoint, pick
  } = createFrontage({
    kit, colliders, frameAt, pointAt: bonifacioPoint, laterals: LATERALS, crossings: CROSSINGS, junctionClear: JUNCTION_CLEAR
  });

  // --- North: Barangay Cota Na Daco, past the school ------------------------------------------------------------
  // The blue variety store the street opens with, then yards
  addShopHouse(1, -812, -792, { floors: 2, color: 0x5b93c6, trim: 0xdce8f2, roofColor: 0x6f7678, signName: 'VARIETY STORE', roof: 'flat' });
  addWallRun(1, -788, -758, BLOCK, { gate: [-774, -767], height: 1.75, capColor: 0xe4dccb });
  addHedge(1, -788, -758, { height: 1.5 });
  addHouse(1, -782, -764, { lat: 14.6, color: 0xd9d3c4, roofColor: 0x8d6a4a, roof: 'gable' });
  addTreeAt(1, -750, 15.0, 1.8, 0);

  addWallRun(-1, -816, -786, BLOCK_GREY, { gate: [-804, -797], height: 1.8 });
  addHedge(-1, -816, -786, { height: 1.45 });
  addHouse(-1, -810, -790, { lat: 14.4, color: 0xd8d2c0, roofColor: 0x8a5036, roof: 'gable' });
  addPalm(-780, -13.6, 8.2, 0.12, 1);

  // Barangay Cota Na Daco hall, west, opposite the yards
  addShopHouse(-1, -768, -746, { floors: 2, color: 0xe4e0d4, trim: 0xf1eee4, roofColor: 0x6f7678, signName: 'BARANGAY COTA NA DACO', roof: 'flat' });
  addWallRun(-1, -742, -712, BLOCK, { gate: [-730, -723], height: 1.8 });
  addHedge(-1, -742, -712, { height: 1.6 });
  addTreeAt(-1, -704, 15.8, 1.9, 0);
  addPalm(-690, -13.4, 8.0, 0.12, 2);

  // The school owns the west bank here; east is yards and overgrowth
  addWallRun(1, -744, -700, BLOCK_PALE, { gate: [-726, -719], height: 1.75 });
  addHedge(1, -744, -700, { height: 1.65 });
  addHouse(1, -736, -716, { lat: 14.8, color: 0xdccbb0, roofColor: 0x854d34, roof: 'gable' });
  addTreeAt(1, -692, 15.4, 1.75, 0);
  addBougainvillea(1, -686, 0xd23c86, 1.25);

  // --- Christ Centered Church, then the rural run up to Padrique -----------------------------------------------
  addShopHouse(-1, -676, -648, { floors: 2, color: 0xf1ede1, trim: 0xf7f4ec, roofColor: 0x8a5a48, signName: 'CHRIST CENTERED CHURCH', roof: 'gable' });
  addHedge(-1, -644, -610, { height: 1.6 });
  addTreeAt(-1, -600, 16.4, 2.0, 0);
  addPalm(-586, -13.8, 8.6, 0.13, 3);

  addWallRun(1, -676, -640, BLOCK, { gate: [-664, -657], height: 1.8 });
  addHedge(1, -676, -640, { height: 1.55 });
  addHouse(1, -670, -648, { lat: 14.6, color: 0xd7d1c2, roofColor: 0x7a8082, roof: 'gable' });
  addWallRun(1, -632, -596, BLOCK_PALE, { gate: [-618, -611], height: 1.75 });
  addHedge(1, -632, -596, { height: 1.7 });
  addPalm(-586, 13.2, 7.9, 0.12, 4);
  addBougainvillea(1, -592, 0xe06a4d, 1.2);

  addWallRun(-1, -602, -556, BLOCK_GREY, { gate: [-584, -577], height: 1.85 });
  addHedge(-1, -602, -556, { height: 1.6 });
  addHouse(-1, -596, -570, { lat: 14.6, color: 0xdccab0, roofColor: 0x854d34, roof: 'gable' });
  addTreeAt(-1, -548, 16.6, 2.05, 0);
  addPalm(-530, -13.6, 8.2, 0.12, 5);

  addWallRun(1, -540, -512, BLOCK, { gate: [-530, -523], height: 1.75 });
  addHedge(1, -540, -512, { height: 1.65 });
  addTreeAt(1, -504, 15.6, 1.75, 0);
  addWallRun(1, -498, -462, BLOCK_PALE, { gate: [-484, -477], height: 1.8 });
  addHedge(1, -498, -462, { height: 1.7 });
  addHouse(1, -492, -468, { lat: 14.4, color: 0xd9dfd0, roofColor: 0x7b8284, roof: 'gable' });
  addPalm(-452, 13.4, 8.0, 0.12, 6);

  // --- Manook barangay hall, and the Assemblies church ---------------------------------------------------------
  addShopHouse(-1, -412, -388, { floors: 2, color: 0xe4e0d4, trim: 0xf1eee4, roofColor: 0x6f7678, signName: 'MANOOK BARANGAY HALL', roof: 'flat' });
  addWallRun(-1, -382, -350, BLOCK, { gate: [-370, -363], height: 1.8 });
  addHedge(-1, -382, -350, { height: 1.6 });
  addShopHouse(-1, -344, -322, { floors: 2, color: 0xe9eef2, trim: 0xf4f7fa, roofColor: 0x7c5a48, signName: 'LIVING WORD ASSEMBLIES', roof: 'gable' });
  addTreeAt(-1, -314, 16.2, 1.9, 0);
  addPalm(-302, -13.4, 8.0, 0.12, 7);

  addWallRun(1, -420, -378, BLOCK_PALE, { gate: [-404, -397], height: 1.8 });
  addHedge(1, -420, -378, { height: 1.65 });
  addHouse(1, -412, -386, { lat: 14.6, color: 0xd6cfbf, roofColor: 0x717a7b, roof: 'gable' });
  addWallRun(1, -370, -334, BLOCK_GREY, { gate: [-352, -345], height: 1.75 });
  addHedge(1, -370, -334, { height: 1.7 });
  addBougainvillea(1, -328, 0xd23c86, 1.25);

  // --- The medical corner: hospital compound west, its two pharmacies east --------------------------------------
  // The panos show a long low wall and gate on the hospital bank, and two small pharmacy shopfronts opposite
  addWallRun(-1, -300, -238, BLOCK_PALE, { gate: [-274, -264], height: 2.0, capColor: 0xe9e3d6 });
  addHedge(-1, -300, -238, { height: 1.5 });
  addTreeAt(-1, -308, 16.0, 1.85, 0);
  addTreeAt(-1, -232, 16.4, 1.9, 0);
  addPalm(-320, -13.6, 8.2, 0.12, 8);
  addBougainvillea(-1, -226, 0xd23c86, 1.25);

  addShopHouse(1, -296, -272, { floors: 2, color: 0xe9f0e6, trim: 0xf3f7f0, roofColor: 0x1c6d3f, signName: 'FARMACIA GLORDAN', roof: 'flat' });
  addShopHouse(1, -268, -244, { floors: 2, color: 0xf4f2e8, trim: 0xfaf8f1, roofColor: 0x1e7a4a, signName: 'NORENS PHARMACY', roof: 'flat' });
  addHedge(1, -238, -210, { height: 1.6 });
  addTreeAt(1, -202, 15.6, 1.75, 0);

  // --- Down to Luna, past the coop and the sari-sari ------------------------------------------------------------
  addWallRun(-1, -196, -156, BLOCK, { gate: [-180, -173], height: 1.8 });
  addHedge(-1, -196, -156, { height: 1.65 });
  addHouse(-1, -188, -162, { lat: 14.6, color: 0xd9ceb6, roofColor: 0x7d4d38, roof: 'gable' });
  addPalm(-146, -13.6, 8.0, 0.12, 9);

  addWallRun(1, -196, -164, BLOCK_PALE, { gate: [-184, -177], height: 1.75 });
  addHedge(1, -196, -164, { height: 1.7 });
  addShopHouse(1, -150, -128, { floors: 1, color: 0xd8c9b0, roofColor: 0x9a402c, signName: 'SARI-SARI STORE', roof: 'gable' });
  addHedge(1, -122, -96, { height: 1.6 });
  addTreeAt(1, -88, 15.8, 1.8, 0);

  addShopHouse(-1, -140, -118, { floors: 2, color: 0xd9d4c1, roofColor: 0x7b4a35, signName: 'LOAD CENTER', roof: 'flat' });
  addWallRun(-1, -112, -74, BLOCK_GREY, { gate: [-94, -87], height: 1.8 });
  addHedge(-1, -112, -74, { height: 1.65 });
  addHouse(-1, -106, -80, { lat: 14.6, color: 0xd6cfbf, roofColor: 0x6f7778, roof: 'gable' });
  addPalm(-62, -13.4, 7.9, 0.12, 10);

  addWallRun(1, -62, -30, BLOCK, { gate: [-48, -41], height: 1.75 });
  addHedge(1, -62, -30, { height: 1.7 });
  addTreeAt(1, -22, 15.6, 1.75, 0);
  addBougainvillea(1, -14, 0xe06a4d, 1.2);

  addShopHouse(1, 10, 34, { floors: 2, color: 0xdfe6ea, trim: 0xeef2f5, roofColor: 0x2f6b4b, signName: 'MAPC COOP', roof: 'flat' });
  addWallRun(1, 44, 80, BLOCK_PALE, { gate: [58, 65], height: 1.8 });
  addHedge(1, 44, 80, { height: 1.7 });
  addHouse(1, 50, 74, { lat: 14.4, color: 0xd7d1c2, roofColor: 0x7a8082, roof: 'gable' });
  addPalm(90, 13.2, 7.9, 0.12, 11);
  addTreeAt(1, 96, 15.8, 1.75, 0);

  addWallRun(-1, 32, 72, BLOCK, { gate: [46, 53], height: 1.8 });
  addHedge(-1, 32, 72, { height: 1.65 });
  addHouse(-1, 38, 66, { lat: 14.4, color: 0xd7d1c2, roofColor: 0x7a8082, roof: 'gable' });
  addBougainvillea(-1, 80, 0xd23c86, 1.2);

  // --- Paradijon: the sari-sari corner, then residential to the south end ---------------------------------------
  addShopHouse(1, 118, 148, { floors: 1, color: 0xe4dcc8, roofColor: 0x7c6a44, signName: 'JJC SARI-SARI STORE', roof: 'gable' });
  addHedge(1, 156, 196, { height: 1.6 });
  addTreeAt(1, 112, 15.8, 1.75, 0);
  addPalm(204, 13.2, 7.9, 0.12, 12);

  addWallRun(-1, 106, 142, BLOCK_PALE, { gate: [118, 125], height: 1.8 });
  addHedge(-1, 106, 142, { height: 1.65 });
  addHouse(-1, 112, 136, { lat: 14.4, color: 0xdccbb0, roofColor: 0x8a5036, roof: 'gable' });
  addTreeAt(-1, 152, 16.0, 1.85, 0);

  addWallRun(1, 208, 262, BLOCK, { gate: [228, 235], height: 1.8 });
  addHedge(1, 208, 262, { height: 1.7 });
  addHouse(1, 216, 244, { lat: 14.8, color: 0xd9d4c6, roofColor: 0x757a7c, roof: 'gable' });
  addWallRun(-1, 208, 266, BLOCK_GREY, { gate: [230, 237], height: 1.8 });
  addHedge(-1, 208, 266, { height: 1.65 });
  addHouse(-1, 218, 250, { lat: 14.8, color: 0xd7d1c2, roofColor: 0x7a8082, roof: 'gable' });
  addTreeAt(1, 274, 16.2, 1.9, 0);
  addPalm(282, 13.4, 8.1, 0.12, 13);
  addBougainvillea(-1, 278, 0xd23c86, 1.25);

  // --- The high school frontage: the long blue wall, and Dote Lane crossing the street -------------------------
  // Gubat National High School's campus lies west of Bonifacio here; the panos show a continuous blue perimeter wall
  // with a white gate, then Dote Lane opening east toward Manook
  addWallRun(-1, 286, 452, SCHOOL_BLUE, { gate: [392, 404], height: 2.15, capColor: 0xdfe6f2 });
  addHedge(-1, 288, 374, { height: 1.4 });
  addHedge(-1, 412, 450, { height: 1.4 });
  addTreeAt(-1, 296, 16.8, 2.0, 0);
  addTreeAt(-1, 340, 17.4, 2.1, 0);
  addTreeAt(-1, 428, 17.0, 2.0, 0);
  addPalm(316, -13.8, 8.4, 0.13, 14);
  addPalm(442, -14.0, 8.6, 0.13, 15);

  // East bank opposite the school: yards, walls and overgrowth (the panos show no shopfronts here)
  addWallRun(1, 286, 372, BLOCK_PALE, { gate: [320, 327], height: 1.8 });
  addHedge(1, 286, 372, { height: 1.7 });
  addHouse(1, 296, 330, { lat: 14.8, color: 0xd9d4c6, roofColor: 0x757a7c, roof: 'gable' });
  addTreeAt(1, 344, 16.4, 1.9, 0);
  addBougainvillea(1, 364, 0xe06a4d, 1.2);

  addWallRun(1, 394, 454, BLOCK, { gate: [420, 427], height: 1.8 });
  addHedge(1, 394, 454, { height: 1.7 });
  addHouse(1, 404, 434, { lat: 14.8, color: 0xd8cbbb, roofColor: 0x8a5036, roof: 'gable' });
  addPalm(462, 13.4, 8.0, 0.12, 16);

  // --- South end: yards, then the road out ----------------------------------------------------------------
  addWallRun(1, 470, 578, BLOCK_PALE, { gate: [512, 519], height: 1.8 });
  addHedge(1, 470, 578, { height: 1.7 });
  addHouse(1, 486, 524, { lat: 14.8, color: 0xd9d4c6, roofColor: 0x757a7c, roof: 'gable' });
  addShopHouse(1, 544, 570, { floors: 1, color: 0xe4dcc8, roofColor: 0x8d6a4a, signName: 'SARI-SARI STORE', roof: 'gable' });
  addTreeAt(1, 536, 16.4, 1.9, 0);
  addPalm(580, 13.4, 8.2, 0.12, 17);

  addWallRun(-1, 470, 578, BLOCK_GREY, { gate: [540, 547], height: 1.8 });
  addHedge(-1, 470, 578, { height: 1.65 });
  addHouse(-1, 496, 536, { lat: 14.8, color: 0xd7d1c2, roofColor: 0x7a8082, roof: 'gable' });
  addTreeAt(-1, 562, 16.8, 1.95, 0);
  addBougainvillea(-1, 574, 0xd23c86, 1.25);

  // --- Utility poles, cable bundles, and the parked tricycles & motorcycles -------------------------------------
  const inCrossing = (z, extra = 0) => CROSSINGS.some(([cz, w]) => Math.abs(z - cz) < w / 2 + 4.0 + extra);

  const poleRuns = { 1: [], '-1': [] };
  for (const side of [1, -1]) {
    let k = 0;
    for (let z = -800 + (side > 0 ? 0 : 17); z < 580; z += 46) {
      const zz = z + Math.sin(z * 1.31 + side * 2.4) * 3.4;
      if (inCrossing(zz, -1)) continue;
      poleRuns[side].push(addPole(side, zz, { transformer: k % 3 === 1 }));
      k++;
    }
  }
  const wireLevels = [
    { y: 8.82, offs: [-0.95, -0.32, 0.32, 0.95], sag: 0.52, r: 0.024 },
    { y: 8.22, offs: [-0.95, 0.95], sag: 0.6, r: 0.022 }
  ];
  for (const side of [1, -1]) {
    const poles = poleRuns[side];
    for (let i = 0; i + 1 < poles.length; i++) {
      const a = poles[i], b = poles[i + 1];
      if (b.z - a.z > 116) continue;
      for (const lvl of wireLevels) {
        for (const off of lvl.offs) {
          const pa = basisPoint(a.basis, 0, off), pb = basisPoint(b.basis, 0, off);
          kit.cable([pa.x, lvl.y, pa.z], [pb.x, lvl.y, pb.z], lvl.sag, lvl.r);
        }
      }
      const ja = basisPoint(a.basis, 0, 0), jb = basisPoint(b.basis, 0, 0);
      kit.cable([ja.x, 6.55, ja.z], [jb.x, 6.55, jb.z], 0.74, 0.038);
      kit.cable([ja.x, 6.28, ja.z], [jb.x, 6.28, jb.z], 0.8, 0.03);
    }
  }

  // Bonifacio is a quieter street than Manook, so the kerb is lighter: a tricycle every ~52 m, a motorcycle every ~21 m
  const trikeCols = [0xc7382f, 0x2e6f9a, 0x2f8a55, 0xe3dccb, 0xd7a12f, 0x3d4447, 0xe9e9e4, 0x8b3b73];
  const bikeCols = [0x222528, 0xb3261e, 0x2c5c8a, 0xd9d6ce, 0x2f7a4c, 0x6c7073];
  const trng = mulberry32(73117);
  for (let z = -796, i = 0; z < 574; z += 52, i++) {
    const zz = z + Math.sin(z * 1.9) * 4.2;
    if (inCrossing(zz, 3)) continue;
    addTrike(zz, i % 2 ? -1 : 1, pick(trikeCols, trng), (trng() - 0.5) * 0.16);
  }
  const brng = mulberry32(51771);
  for (let z = -790, i = 0; z < 574; z += 21, i++) {
    const zz = z + Math.sin(z * 2.1) * 2.6;
    if (inCrossing(zz, 2)) continue;
    addMotorbike(zz, i % 2 ? -1 : 1, pick(bikeCols, brng), (brng() - 0.5) * 0.5);
  }

  kit.finish(group);
  scene.add(group);
  return { group, colliders };
}
