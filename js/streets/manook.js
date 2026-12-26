import * as THREE from 'three/webgpu';
import { manookAt, manookPoint } from '../gubat-anchors.js';
import { mulberry32 } from '../random.js';
import { createKit } from './kit.js';
import { createFrontage } from './frontage.js';

// Manook Street: Gubat's high street, authored from the street itself rather than left to the Manhattan catalogue.
// The surveyed footprints still make the town behind the frontage, and buildings.js swaps their facades for Gubat's
// painted concrete + corrugated iron near this road. Along the road itself this module lays the continuous frontage:
// shop-houses with real signboards and awnings, the public market stalls, the Caltex station, the construction site,
// hollow-block yard walls & gates, lush yard trees and bougainvillea, concrete utility poles with sagging cable
// bundles and transformers, and parked motorised tricycles & motorcycles along the kerb. Everything is merged into a
// handful of vertex-coloured meshes plus one sign-atlas mesh, so the whole street is cheap to draw and shadow.
//
// This module is the LAYOUT — what stands where. The machinery it calls lives in ./kit.js (the meshes and the sign
// atlas) and ./frontage.js (the shop-house / house / wall / pole / tricycle builders, split around cross streets and
// colliding with oriented boxes). One module per authored street lives in js/streets/.

// The cross streets on Manook, [world z, roadway width]. Nothing that runs along the kerb may be built across one.
const CROSSINGS = [
  [-729.1, 12], [-416.7, 8], [-250, 8], [-179.3, 5.5], [-90, 5.5], [-18.8, 9], [84, 8], [125.5, 8], [253, 5.5], [414.2, 12]
];
const JUNCTION_CLEAR = 3.5;   // metres of kerb kept clear either side of a cross street (covers its wrapping sidewalk)

// Manook is 12 m of roadway, so the kerb sits 6 m off the centreline: a 3 m terracotta sidewalk band, then a 1.35 m
// concrete forecourt back to the shopfront.
const LATERALS = { sidewalkOuter: 9.0, facade: 10.35, wallLateral: 9.62, floorH: 3.05 };

const SIGN_STYLES = {
  'GUBAT PUBLIC MARKET': { bg: '#f2ead7', fg: '#b21e26', border: '#b21e26', accent: '#1c5a9c' },
  'RRS MARKETING': { bg: '#c92026', fg: '#fff5d8', border: '#7c1215' },
  'CALTEX': { bg: '#f7f3e8', fg: '#d9231f', border: '#d9231f', accent: '#1c4d9c' },
  'DODONG MEATHOUSE': { bg: '#1e6b3d', fg: '#fff4cf', border: '#d8b23a' },
  'MERCURY DRUG': { bg: '#f5f4ef', fg: '#1b4c9a', border: '#1b4c9a', accent: '#e03b2f' },
  "HARVEY'S": { bg: '#e8b520', fg: '#b11d20', border: '#a61b1d' },
  'PC PERSONAL COLLECTION': { bg: '#1b4a99', fg: '#ffe36b', border: '#f2c94c' },
  'ARDO': { bg: '#d12a2a', fg: '#fff7e2', border: '#7e1414' },
  'PANDAYAN': { bg: '#e6e3d8', fg: '#b32125', border: '#8e1a1d' },
  'BOUNTIFUL': { bg: '#26774a', fg: '#fff7d4', border: '#e3c14c' },
  'RURAL BANK OF GUBAT': { bg: '#1a4d7a', fg: '#ffffff', border: '#e3c14c' },
  'GMEMCO': { bg: '#e7b62a', fg: '#173f6d', border: '#173f6d' },
  'BE HONEST': { bg: '#1464b4', fg: '#ffffff', border: '#d9ecff' },
  "BACLARAN STORE": { bg: '#f3eedf', fg: '#b62227', border: '#b62227' },
  "HANYLEN'S STORE": { bg: '#d5a12b', fg: '#7e1b1b', border: '#7e1b1b' },
  'CEBUANA PAWNSHOP': { bg: '#c61f27', fg: '#fff6da', border: '#f0c95a' },
  'CEBUANA LHUILLIER': { bg: '#c61f27', fg: '#fff6da', border: '#f0c95a' },
  'ONE STOP SHOP': { bg: '#e9e4d6', fg: '#1c5a9c', border: '#1c5a9c' },
  'JOEL MOTORCYCLE PARTS': { bg: '#1b4f8a', fg: '#ffffff', border: '#f2d24c' },
  'MR.D.I.Y.': { bg: '#f2c21c', fg: '#c8102e', border: '#c8102e' },
  'RURAL BANK OF GUINOBATAN': { bg: '#1a4d7a', fg: '#ffffff', border: '#e3c14c' },
  "WENNY'S PANCIT MALABON": { bg: '#1f6fb0', fg: '#ffd83c', border: '#e23b2e' },
  'SKYGO': { bg: '#e8e5dc', fg: '#1f6fb0', border: '#1f6fb0' },
  'IMART': { bg: '#2f7a4c', fg: '#fff6d8', border: '#e3c14c' },
  'LYR TRADING': { bg: '#f0ead8', fg: '#2f6b4b', border: '#2f6b4b' },
  'DRC & CHI': { bg: '#e6e2d6', fg: '#b02424', border: '#b02424' },
  'MOBILE CARE': { bg: '#b32222', fg: '#fff4d6', border: '#f2c94c' },
  '8-TEEN': { bg: '#1f6f9c', fg: '#ffffff', border: '#f2c94c' },
  'JUAN KTV': { bg: '#8a1f2f', fg: '#ffe36b', border: '#f2c94c' },
  'ASHMAT APPLIANCE': { bg: '#e9e6dc', fg: '#c0392b', border: '#1f6f4a' },
  'CONSUMER APPLIANCE': { bg: '#1f5fa8', fg: '#ffffff', border: '#ffffff' },
  "PEOPLE'S CHOICE": { bg: '#e9dfc8', fg: '#b02424', border: '#b02424' },
  'DAILY TRIP': { bg: '#f0c12d', fg: '#1f4d2e', border: '#1f4d2e' },
  'JJC SARI-SARI': { bg: '#28774b', fg: '#fff7d4', border: '#f1d35c' },
  'GUBAT LUCKY MKTG': { bg: '#be1f26', fg: '#fff7dd', border: '#f1cf5e' },
  'TGP GENERICS': { bg: '#1a7f4a', fg: '#ffffff', border: '#ffffff' },
  'SARI-SARI STORE': { bg: '#e7b62b', fg: '#9c1c1c', border: '#9c1c1c' },
  'EATERY': { bg: '#d93a2b', fg: '#fff8df', border: '#f5d16a' },
  'BAKERY': { bg: '#f0e1bd', fg: '#8c3c1f', border: '#b4683b' },
  'LOAD CENTER': { bg: '#1d6fa8', fg: '#ffffff', border: '#f1d256' },
  'HARDWARE': { bg: '#47525c', fg: '#f5f0dd', border: '#e2b73b' },
  'PHARMACY': { bg: '#f4f2e8', fg: '#1e7a4a', border: '#1e7a4a' },
  'RICE & CORN': { bg: '#e7d49b', fg: '#7c3a1e', border: '#7c3a1e' },
  'COFFEE SHOP': { bg: '#5b3524', fg: '#fbf0d6', border: '#c99654' },
  'GUBAT PRINT SHOP': { bg: '#e8e4d8', fg: '#1d4f8a', border: '#1d4f8a' },
  'CELLPHONE REPAIR': { bg: '#222d36', fg: '#f4df73', border: '#f4df73' },
  'FEED & SUPPLY': { bg: '#8b612d', fg: '#fff4d0', border: '#f5d67c' },
  'GUBAT MURAL': { bg: '#1f8a8a', fg: '#ffe06b', border: '#f05a3c', accent: '#f0b93c' },
  'GUBAT RAMYEON': { bg: '#c82026', fg: '#fff6de', border: '#f2c94c' },
  'BICOLBITE RESTOBAR': { bg: '#242c2a', fg: '#f5d15e', border: '#f5d15e', accent: '#c0392b' },
  'GUBAT TIMITIM': { bg: '#5c2d86', fg: '#ffe36b', border: '#f0c24a' },
  'TARAN PALABOK': { bg: '#e66a1f', fg: '#fff7e2', border: '#8f2f12' },
  'AMBRIAS CAFE': { bg: '#4a2c1d', fg: '#f3e2bf', border: '#c99a5c' },
  'INASAL NI JUAN': { bg: '#b3261e', fg: '#fff2cf', border: '#f0c04a' },
  'SOUTHSTAR DRUG': { bg: '#f3f4ef', fg: '#1765b0', border: '#1765b0', accent: '#e23b2e' },
  'FARMACIA GLORDAN': { bg: '#e9f0e6', fg: '#1c6d3f', border: '#1c6d3f' },
  'GREENHOUSE RESTOBAR': { bg: '#1d4a2d', fg: '#f4dc70', border: '#d9b64a' },
  'SALKO DONBURI': { bg: '#b32125', fg: '#fff6e2', border: '#fff6e2' },
  'MI FAMILIA CAFE': { bg: '#3d2a1d', fg: '#f6e6c4', border: '#c89555' },
  'GENERAL MERCH': { bg: '#1f6e6a', fg: '#fff8dc', border: '#f0cc58' },
  'GUBAT PANADERIA': { bg: '#f0e3c4', fg: '#8e2d22', border: '#8e2d22' }
};


export function paintManookMarkings(builder, height) {
  // Faded yellow cross-hatch box filling the Mabini / Calderon junction (z ≈ 105)
  const f = manookAt(105);
  const col = new THREE.Color(0xd6a13d);
  const pt = (lx, lz) => [f.x + lx * f.tx - lz * f.tz, f.z + lx * f.tz + lz * f.tx];
  const seg = (a, b) => {
    const [ax, az] = pt(a[0], a[1]), [bx, bz] = pt(b[0], b[1]);
    builder.strip3D(ax, height, az, bx, height, bz, 0.17, col, 1, 1);
  };
  const L = 7.6, W = 3.55;
  seg([-L, -W], [L, -W]); seg([-L, W], [L, W]);
  seg([-L, -W], [-L, W]); seg([L, -W], [L, W]);
  seg([-L, -W], [L, W]); seg([-L, W], [L, -W]);
}

export function buildManookStreet(scene) {
  const group = new THREE.Group();
  group.name = 'ManookStreet';
  const colliders = [];
  const kit = createKit(SIGN_STYLES);
  const frameAt = (z) => {
    const f = manookAt(z);
    return { f, basis: { x: f.x, z: f.z, ry: f.ry } };
  };
  const {
    reserveStrip, addConcreteStrip, addShopHouse, addHouse, addWallRun, addBougainvillea,
    addTreeAt, addPalm, addPole, addTrike, addMotorbike, addBooth, addStall, addCaltex,
    addConstructionSite, addMuralWall, basisPoint, pick
  } = createFrontage({
    kit, colliders, frameAt, pointAt: manookPoint, laterals: LATERALS, crossings: CROSSINGS, junctionClear: JUNCTION_CLEAR
  });

  // --- Frontage: east / left (the market side), north to south ------------------------------------------------
  // North residential yards: hollow-block walls with gates, low painted concrete houses and lush yard trees
  addWallRun(1, -726, -700, 0xd8d2c2, { gate: [-716, -709], height: 1.8 });
  addHouse(1, -720, -702, { lat: 13.4, color: 0xe2dccb, roofColor: 0x8d5035, roof: 'gable' });
  addConcreteStrip(1, -716, -710, 9.65, 13.6, 0xc6c0b0);
  addTreeAt(1, -722, 16.2, 1.7, 2);
  addPalm(-712, 12.8, 7.9, 0.12, 1);
  addBougainvillea(1, -718, 0xd23c86, 1.2);
  // A long green-roofed shed inside a fenced yard — the low structure the street sees first
  addWallRun(1, -696, -660, 0xd4cfc0, { gate: [-682, -674], height: 1.85 });
  addHouse(1, -694, -664, { lat: 14.2, color: 0xd8dcc9, roofColor: 0x3f6b46, roof: 'gable' });
  addConcreteStrip(1, -688, -678, 9.65, 13.8, 0xc9c3b4);
  addTreeAt(1, -692, 16.6, 1.6, 1);
  addTreeAt(1, -663, 15.8, 1.45, 2);
  addPalm(-670, 12.6, 7.3, 0.1, 2);

  // Commercial row: the cellphone-repair and convenience block (8-TEEN, Mobile Care)
  addShopHouse(1, -640, -620, { floors: 2, color: 0xd7d3c6, roofColor: 0x6d7472, signName: '8-TEEN', roof: 'flat' });
  addShopHouse(1, -618, -596, { floors: 3, color: 0xcdd3d3, trim: 0xeef1f0, roofColor: 0x5f6668, signName: 'MOBILE CARE', roof: 'flat' });
  addTreeAt(1, -650, 14.6, 1.35, 2);

  // Daily Trip terminal booth, yard walls and palms
  addWallRun(1, -560, -534, 0xd9d4c4, { gate: [-552, -545], height: 1.85 });
  addHouse(1, -556, -538, { lat: 13.6, color: 0xd9dfd0, roofColor: 0x4a6f8a, roof: 'gable' });
  addConcreteStrip(1, -552, -545, 9.65, 13.8, 0xc6c0b0);
  addBooth(1, -530, -516, 'DAILY TRIP', 0xe6e2d6);
  addWallRun(1, -514, -486, 0xd6d0c0, { gate: [-504, -497], height: 1.85 });
  addHouse(1, -510, -490, { lat: 13.7, color: 0xe1ddd0, roofColor: 0x3f6b46, roof: 'gable' });
  addConcreteStrip(1, -504, -497, 9.65, 13.9, 0xc9c3b4);
  addPalm(-548, 12.6, 7.6, 0.1, 3);
  addPalm(-524, 12.4, 7.1, 0.11, 4);
  addTreeAt(1, -534, 15.6, 1.4, 1);
  addTreeAt(1, -492, 16.0, 1.55, 2);
  addBougainvillea(1, -513, 0xd23c86, 1.15);

  // The old low commercial strip: a clothing shop over a long rusty-roofed shed
  addHouse(1, -462, -444, { floors: 1, lat: 12.4, color: 0xd8cbba, roofColor: 0x9a5a3c, roof: 'gable', signName: 'DRC & CHI' });
  addHouse(1, -442, -418, { floors: 1, lat: 12.2, color: 0xcfc6b6, roofColor: 0x8d6a4a, roof: 'gable', signName: 'SARI-SARI STORE' });
  addConcreteStrip(1, -461, -419, 9.0, 12.3, 0xbfb9ab);
  addTreeAt(1, -430, 15.4, 1.5, 2);

  // Open green lot at the Aguinaldo corner
  reserveStrip(1, -412, -304, 9.4, 26.0, 0.2);
  addConcreteStrip(1, -412, -304, 9.0, 11.0, 0xb7b1a3);
  addWallRun(1, -412, -404, 0xcfc9b8, { height: 1.45 });
  addTreeAt(1, -396, 16.4, 1.8, 2);
  addTreeAt(1, -362, 19.2, 2.05, 0);
  addTreeAt(1, -338, 15.2, 1.55, 1);
  addTreeAt(1, -314, 17.6, 1.9, 0);
  addPalm(-378, 14.6, 8.3, 0.13, 5);
  addPalm(-348, 13.4, 7.4, 0.1, 6);
  addPalm(-318, 13.8, 7.8, 0.12, 18);

  // Green-hip-roof commercial block at the Herrera corner
  addShopHouse(1, -300, -276, { floors: 2, color: 0xd9d2b6, trim: 0xf0e9cf, roofColor: 0x2f6b4b, signName: 'IMART', roof: 'gable' });
  addShopHouse(1, -274, -252, { floors: 2, color: 0xd2ccb4, roofColor: 0x2f6b4b, signName: 'LYR TRADING', roof: 'gable' });
  addConcreteStrip(1, -299, -253, 9.0, 13.0, 0xc4beae);
  addTreeAt(1, -262, 14.4, 1.5, 2);

  // Gubat Public Market frontage: the two-storey commercial strip that carries the market's name
  addConcreteStrip(1, -218, -108, 9.0, 21.0, 0xc9c3b4);
  addShopHouse(1, -194, -180, { floors: 2, color: 0xe0d3bd, trim: 0xf2ebdd, roofColor: 0x6f7678, signName: 'CEBUANA LHUILLIER', roof: 'flat' });
  addShopHouse(1, -178, -150, { floors: 2, color: 0xd9a08c, trim: 0xf1ded4, roofColor: 0x7a4a3a, signName: 'GUBAT PUBLIC MARKET', roof: 'flat' });
  addShopHouse(1, -148, -124, { floors: 2, color: 0xdcd7c8, roofColor: 0x7c4a35, signName: 'ONE STOP SHOP', roof: 'flat' });
  {
    const sr = mulberry32(4931);
    addStall(1, -120, -113, 'GUBAT RAMYEON', sr);
    addStall(1, -112, -105, 'BICOLBITE RESTOBAR', sr);
  }
  addTreeAt(1, -218, 23.0, 1.4, 1);

  // Construction site with the red hoarding and the concrete frame
  addConstructionSite(1, -84, -52, mulberry32(7123));
  addShopHouse(1, -48, -34, { floors: 2, color: 0xd8d1c1, roofColor: 0x77493a, signName: 'EATERY', roof: 'flat' });

  // Luna Crossing to Mabini: Ardo, PC Personal Collection and Harvey's glass-tile row
  addShopHouse(1, -8, 10, { floors: 3, color: 0xcfd6d8, trim: 0xeef2f2, roofColor: 0x5c6468, signName: 'ARDO', roof: 'flat' });
  addShopHouse(1, 12, 30, { floors: 2, color: 0xdcd6c6, roofColor: 0x6e7476, signName: 'PC PERSONAL COLLECTION', roof: 'flat' });
  addShopHouse(1, 32, 48, { floors: 2, color: 0xe3c98a, trim: 0xf0dca4, roofColor: 0x7a5240, signName: "HARVEY'S", roof: 'flat' });
  addTreeAt(1, 54, 14.6, 1.35, 2);
  addShopHouse(1, 58, 80, { floors: 2, color: 0xd6c3a8, roofColor: 0x7c4e38, signName: 'BAKERY', roof: 'gable' });

  // Mabini Crossing to Calderon: Wenny's colorful frontage, then Skygo
  addShopHouse(1, 96, 116, { floors: 2, color: 0xdca048, trim: 0x2f6fb0, roofColor: 0x2f4f8f, signName: "WENNY'S PANCIT MALABON", roof: 'flat' });
  addShopHouse(1, 132, 152, { floors: 2, color: 0xd9cbb2, trim: 0xf0e6d2, roofColor: 0x8a6a4a, signName: 'SKYGO', roof: 'flat' });

  // South of Calderon: Gmemco / Rural Bank of Guinobatan, the wooden house, the barn and the walled yard
  addShopHouse(1, 186, 214, { floors: 2, color: 0xd8b39a, trim: 0xefe0d4, roofColor: 0x6c7477, signName: 'GMEMCO', roof: 'flat' });
  addHouse(1, 216, 232, { floors: 1, lat: 13.6, color: 0xcbb89f, roofColor: 0x9a4c34, roof: 'gable' });
  addConcreteStrip(1, 218, 230, 9.65, 14.0, 0xc6c0b1);
  addTreeAt(1, 224, 16.2, 1.7, 2);
  addPalm(220, 13.4, 7.4, 0.1, 7);
  // Dark wooden two-storey house behind a colourful painted fence
  addMuralWall(1, 262, 292, mulberry32(8842));
  addHouse(1, 268, 290, { floors: 2, lat: 13.8, plank: true, color: 0x8a6b4a, trim: 0x4a3627, roofColor: 0x6f4a35, roof: 'gable' });
  addConcreteStrip(1, 268, 288, 9.65, 14.2, 0xc3bcae);
  addTreeAt(1, 276, 16.6, 1.7, 2);
  // The old wooden barn-like house
  addHouse(1, 300, 342, { floors: 1, lat: 13.4, plank: true, color: 0x9a7d57, trim: 0x5d4630, roofColor: 0x8a5a3c, roof: 'gable' });
  addConcreteStrip(1, 302, 340, 9.0, 13.2, 0xbdb7a9);
  addTreeAt(1, 312, 16.4, 1.7, 2);
  addTreeAt(1, 334, 15.4, 1.5, 0);
  addPalm(308, 13.0, 7.8, 0.11, 8);
  // Low shop and a walled green-roof house at the south end
  addShopHouse(1, 352, 370, { floors: 2, color: 0xd6d2c8, roofColor: 0x6f7678, signName: 'GENERAL MERCH', roof: 'flat' });
  addWallRun(1, 372, 402, 0xd3ccbb, { gate: [382, 389], height: 1.9 });
  addHouse(1, 374, 400, { floors: 2, lat: 13.6, color: 0xdae1d2, roofColor: 0x3f6b46, roof: 'gable' });
  addConcreteStrip(1, 382, 389, 9.65, 14.0, 0xc6c0b1);
  addTreeAt(1, 376, 16.0, 1.6, 2);
  addPalm(392, 13.2, 7.6, 0.11, 9);
  addBougainvillea(1, 396, 0xd23c86, 1.2);

  // --- Frontage: west / right (the appliance side), north to south --------------------------------------------
  // Joel Motorcycle Parts, then the open green lot at the north end
  addShopHouse(-1, -702, -680, { floors: 2, color: 0xd6d2c6, trim: 0xece8dc, roofColor: 0x8a3f33, signName: 'JOEL MOTORCYCLE PARTS', roof: 'flat' });
  addConcreteStrip(-1, -700, -682, 9.0, 12.6, 0xc4beae);
  addTreeAt(-1, -706, 15.6, 1.4, 2);
  reserveStrip(-1, -676, -652, 9.4, 19.5, 0.2);
  addConcreteStrip(-1, -676, -652, 9.0, 11.4, 0xb9b3a5);
  addTreeAt(-1, -668, 17.2, 1.9, 0);
  addPalm(-660, 13.6, 7.8, 0.12, 11);
  addBougainvillea(-1, -674, 0xd23c86, 1.2);

  // The yellow balustraded two-storey house behind its iron fence
  addWallRun(-1, -648, -606, 0xd9cf9e, { gate: [-630, -623], height: 1.7 });
  addHouse(-1, -644, -612, { floors: 2, lat: 12.4, color: 0xe6c98c, trim: 0xf1dcaa, roofColor: 0xb9b19a, roof: 'flat' });
  addConcreteStrip(-1, -642, -614, 9.0, 12.2, 0xc9b98a);
  addTreeAt(-1, -650, 15.4, 1.35, 2);
  addTreeAt(-1, -604, 15.0, 1.3, 1);

  // A long white yard wall with a green-roof house and tall trees behind it
  reserveStrip(-1, -598, -484, 9.4, 17.5, 0.2);
  addWallRun(-1, -596, -486, 0xe3ddcd, { gate: [-546, -538], height: 1.9 });
  addHouse(-1, -580, -556, { floors: 1, lat: 14.4, color: 0xdbe0d2, roofColor: 0x3f6b46, roof: 'gable' });
  addConcreteStrip(-1, -548, -536, 9.65, 14.0, 0xc8c2b3);
  addTreeAt(-1, -588, 17.0, 1.8, 2);
  addTreeAt(-1, -530, 16.4, 1.6, 1);
  addTreeAt(-1, -498, 17.6, 1.9, 0);
  addPalm(-560, 13.4, 8.2, 0.13, 12);
  addPalm(-508, 13.0, 7.4, 0.1, 13);

  // Juan KTV karaoke sari-sari under a red roof, with a big yard tree
  addHouse(-1, -462, -440, { floors: 1, lat: 12.2, color: 0xd9cfc0, roofColor: 0x9c4230, roof: 'gable', signName: 'JUAN KTV' });
  addConcreteStrip(-1, -461, -441, 9.0, 12.1, 0xbfb9ab);
  addTreeAt(-1, -430, 16.6, 1.95, 0);
  addWallRun(-1, -424, -400, 0xcfc9b8, { gate: [-416, -409], height: 1.85 });
  addHouse(-1, -420, -402, { lat: 13.6, color: 0xd6cfbf, roofColor: 0x6f7678, roof: 'gable' });

  // Dodong Meathouse, cream two-storey with the red sign, and a timber extension
  addShopHouse(-1, -378, -356, { floors: 2, color: 0xe0d6bd, trim: 0xf0e8cf, roofColor: 0x7c4a35, signName: 'DODONG MEATHOUSE', roof: 'flat' });
  addHouse(-1, -352, -334, { floors: 1, lat: 12.6, plank: true, color: 0xb09064, trim: 0x5d4630, roofColor: 0x7c5a3a, roof: 'gable' });
  addConcreteStrip(-1, -377, -335, 9.0, 12.8, 0xc1bbad);
  addTreeAt(-1, -386, 16.2, 1.6, 2);

  // RRS Marketing then the Caltex station with its wide forecourt
  addShopHouse(-1, -318, -288, { floors: 2, color: 0xd7d2c6, trim: 0xece7db, roofColor: 0x6b5550, signName: 'RRS MARKETING', roof: 'flat' });
  addConcreteStrip(-1, -318, -288, 9.0, 13.0, 0xc4beae);
  addTreeAt(-1, -326, 15.2, 1.4, 2);
  addCaltex(-1, -243, -191);
  addTreeAt(-1, -198, 15.2, 1.45, 2);

  // Harvey's, Ashmat and the appliance row opposite the market
  addShopHouse(-1, -178, -156, { floors: 2, color: 0xe3c98a, trim: 0xf0dca4, roofColor: 0x5f7a4a, signName: "HARVEY'S", roof: 'flat' });
  addShopHouse(-1, -154, -132, { floors: 2, color: 0xd8d6c9, roofColor: 0x3f6b3f, signName: 'ASHMAT APPLIANCE', roof: 'gable' });
  addShopHouse(-1, -130, -110, { floors: 2, color: 0xe6e1d4, roofColor: 0x7b4c38, signName: 'BACLARAN STORE', roof: 'flat' });
  addShopHouse(-1, -108, -92, { floors: 2, color: 0xdcd6c8, roofColor: 0x5c666d, signName: 'CONSUMER APPLIANCE', roof: 'flat' });

  // Mr.D.I.Y. hardware at the Luna corner, then a low white commercial building
  addShopHouse(-1, -80, -52, { floors: 2, color: 0xd9d3c4, trim: 0xeceae0, roofColor: 0x6f7678, signName: 'MR.D.I.Y.', roof: 'flat' });
  addShopHouse(-1, -48, -26, { floors: 2, color: 0xdedacd, roofColor: 0x5f6668, signName: 'GENERAL MERCH', roof: 'flat' });

  // Across from Ardo: a red-roof shed and a white commercial block
  addHouse(-1, -8, 12, { floors: 1, lat: 12.4, color: 0xcbb69a, roofColor: 0x9c4230, roof: 'gable' });
  addConcreteStrip(-1, -8, 12, 9.0, 12.2, 0xbfb9ab);
  addShopHouse(-1, 16, 44, { floors: 2, color: 0xe0dccf, roofColor: 0x6f7678, signName: 'GENERAL MERCH', roof: 'flat' });
  addTreeAt(-1, 52, 15.0, 1.4, 2);

  // Bountiful and its low red-roof shed, opposite Wenny's
  addShopHouse(-1, 94, 122, { floors: 2, color: 0xbfc9b4, trim: 0xe6ebdf, roofColor: 0x6b7377, signName: 'BOUNTIFUL', roof: 'flat' });
  addConcreteStrip(-1, 96, 120, 9.0, 13.0, 0xc1bbad);
  addHouse(-1, 128, 148, { floors: 1, lat: 12.6, color: 0xd2c3a6, roofColor: 0x9c4230, roof: 'gable' });
  addTreeAt(-1, 132, 16.2, 1.6, 2);
  addPalm(142, -13.2, 7.8, 0.12, 14);

  // Colourful low houses and stalls opposite Gmemco
  addHouse(-1, 172, 196, { floors: 1, lat: 12.4, color: 0x9fb6cf, trim: 0xe8eef4, roofColor: 0x7c6a44, roof: 'gable', signName: 'SARI-SARI STORE' });
  addHouse(-1, 198, 216, { floors: 1, lat: 13.0, color: 0xd8c49a, roofColor: 0x7c6a44, roof: 'gable' });
  addHouse(-1, 218, 238, { floors: 1, lat: 13.2, color: 0xc7d2b4, roofColor: 0x8a5a3c, roof: 'gable' });
  addConcreteStrip(-1, 172, 238, 9.0, 12.6, 0xbcb6a8);
  addTreeAt(-1, 206, 16.6, 1.8, 2);
  addTreeAt(-1, 232, 15.4, 1.5, 0);
  addPalm(186, -13.0, 7.6, 0.11, 15);
  addBougainvillea(-1, 214, 0xd23c86, 1.2);

  // Be Honest at the corner, opposite the painted fence
  addShopHouse(-1, 262, 294, { floors: 2, color: 0x4a7ec8, trim: 0xeef3fa, roofColor: 0x2f5fa8, signName: 'BE HONEST', roof: 'flat' });
  addConcreteStrip(-1, 264, 292, 9.0, 12.8, 0xc5bfb0);

  // The white villa in its walled garden with the black gate
  addWallRun(-1, 300, 356, 0xe6e2d8, { gate: [322, 331], height: 1.95 });
  addHouse(-1, 304, 336, { floors: 2, lat: 14.6, color: 0xecebe4, trim: 0xf7f6f0, roofColor: 0x9aa39c, roof: 'flat' });
  addConcreteStrip(-1, 320, 333, 9.65, 14.4, 0xccc6b8);
  addTreeAt(-1, 308, 17.4, 1.7, 2);
  addTreeAt(-1, 348, 17.0, 1.65, 0);
  addPalm(340, -13.4, 7.8, 0.1, 16);
  addBougainvillea(-1, 316, 0xd23c86, 1.3);

  // A low grey house with a garden at the south end
  addHouse(-1, 362, 396, { floors: 1, lat: 12.6, color: 0xc3c2ba, roofColor: 0x6c7477, roof: 'gable', porch: true });
  addConcreteStrip(-1, 362, 394, 9.0, 12.4, 0xc1bbae);
  addWallRun(-1, 398, 404, 0xd6cfc0, { height: 1.6 });
  addTreeAt(-1, 368, 16.4, 1.5, 2);
  addTreeAt(-1, 386, 15.8, 1.4, 1);
  addPalm(374, -13.0, 7.2, 0.1, 17);
  addBougainvillea(-1, 392, 0xe06a4d, 1.2);

  // --- Utility poles, overhead cable bundles, parked tricycles & motorcycles --------------------------------
  const inCrossing = (z, extra = 0) => CROSSINGS.some(([cz, w]) => Math.abs(z - cz) < w / 2 + 4.5 + extra);

  // Concrete poles: two runs, one per sidewalk, with crossarms every ~44 m
  const poleRuns = { 1: [], '-1': [] };
  for (const side of [1, -1]) {
    let k = 0;
    for (let z = -703 + (side > 0 ? 0 : 19); z < 402; z += 44) {
      const zz = z + Math.sin(z * 1.37 + side * 2.1) * 3.6;
      if (inCrossing(zz, -1)) continue;
      const pole = addPole(side, zz, { transformer: k % 3 === 1 });
      poleRuns[side].push(pole);
      k++;
    }
  }
  // Sagging black secondary and telecom bundles between consecutive poles on each side
  const wireLevels = [
    { y: 8.82, offs: [-0.95, -0.32, 0.32, 0.95], sag: 0.52, r: 0.024 },
    { y: 8.22, offs: [-0.95, 0.95], sag: 0.6, r: 0.022 }
  ];
  for (const side of [1, -1]) {
    const poles = poleRuns[side];
    for (let i = 0; i + 1 < poles.length; i++) {
      const a = poles[i], b = poles[i + 1];
      if (b.z - a.z > 112) continue;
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

  // Parked motorised tricycles (the town's workhorse: sidecar + canvas/steel canopy) and motorcycles along the kerbs
  const trikeCols = [0xc7382f, 0x2e6f9a, 0x2f8a55, 0xe3dccb, 0xd7a12f, 0x3d4447, 0xe9e9e4, 0x8b3b73];
  const bikeCols = [0x222528, 0xb3261e, 0x2c5c8a, 0xd9d6ce, 0x2f7a4c, 0x6c7073];
  const trng = mulberry32(90210);
  const trikeList = [
    [-700, 1], [-682, -1], [-664, 1], [-646, -1], [-620, 1], [-598, -1], [-578, 1], [-552, -1], [-526, 1], [-500, -1],
    [-478, 1], [-452, -1], [-430, 1], [-390, -1], [-364, 1], [-340, -1], [-310, 1], [-282, -1], [-230, 1], [-222, -1],
    [-206, 1], [-190, -1], [-164, 1], [-156, -1], [-147, 1], [-138, -1], [-128, 1], [-119, -1], [-110, 1], [-103, -1],
    [-76, 1], [-66, -1], [-52, 1], [-36, -1], [-2, 1], [10, -1], [26, 1], [42, -1], [58, 1], [70, -1],
    [98, 1], [110, -1], [142, 1], [154, -1], [174, 1], [186, -1], [204, 1], [216, -1], [228, 1], [240, -1],
    [266, 1], [280, -1], [300, 1], [318, -1], [336, 1], [352, -1], [368, 1], [388, -1], [396, 1]
  ];
  for (const [z, side] of trikeList) {
    if (inCrossing(z, 3)) continue;
    addTrike(z, side, pick(trikeCols, trng), (trng() - 0.5) * 0.16);
  }
  const brng = mulberry32(31337);
  for (let z = -696, i = 0; z < 398; z += 17.5, i++) {
    const zz = z + Math.sin(z * 2.3) * 2.2;
    if (inCrossing(zz, 2)) continue;
    addMotorbike(zz, i % 2 ? -1 : 1, pick(bikeCols, brng), (brng() - 0.5) * 0.5);
  }

  kit.finish(group);
  scene.add(group);
  return { group, colliders };
}
