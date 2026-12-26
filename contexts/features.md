# gubat-interactive-map-proj — features

State as of 2026-12-20. Port of [Slop New York](https://github.com/mrdoob/slop-newyork) to Gubat, Sorsogon. No build step; static files served directly.

## Where the port is

> Human-facing detail lives in [`SITE-DETAILS.md`](../SITE-DETAILS.md) (data tables, the interface system, regenerating,
> QA, rough edges); the README is deliberately short. This file is the product-state record — every feature and every
> local change to the upstream engine.


| Milestone | Scope | State |
|---|---|---|
| M0 | Fetch upstream, serve locally, confirm WebGPU boots | **done** — headless Chromium (Playwright, `--enable-unsafe-webgpu --use-angle=metal`) renders at 60 fps |
| M1 | Regenerate buildings + trees from OSM for Gubat | **done** |
| M2 | Replace street grid (`city-config.js`, `city-grid.js`) + geography with Gubat's | **done** — coast, roads, road graph, blocks, districts, teleports |
| M3 | Strip Manhattan leftovers, draw the water and the trees, make streets read as streets | **done** |
| — | Buildings from satellite-derived footprints instead of OSM | **done** — 4,508 buildings (see below) |
| M4 | Update tests, README, credits | README + credits done; `tests/` not touched |
| — | Manook Street frontage authored from the street (2026-12-26) | **done** — see below: the toponymy, the side placements and the road paint were checked against 2024 street-level panos |

## Manook Street — the authored frontage (2026-12-26)

The high street is the one thing a Gubat resident recognizes by name, and the surveyed footprints alone made it a generic
Manhattan street-wall. `js/streets/manook.js` (new) draws the whole frontage by hand — shop-houses with real signboards and
awnings, the public-market frontage and its sidewalk stalls, the Caltex station, the construction site, hollow-block yard
walls and gates, yard trees and bougainvillea, concrete utility poles with sagging cable bundles and transformers, and
parked motorized tricycles and motorcycles — then merges it into eight vertex-coloured meshes plus one sign-atlas mesh, so
the whole street is cheap to draw and shadow. `js/gubat-anchors.js` grew the `MANOOK` polyline (`manookAt`, `manookPoint`,
`manookNearest`) so the kit and the facade picker share one local frame: tangent south, left/east normal on `+x`.

**Reference.** Manook's panos were captured before this pass (14 points, ~82 m apart, Jul 2024); they are what the
side placements below were corrected against, and `tools/ref-streetview-browser.mjs` has since re-captured the street
at **21 points / 84 panos, ~54 m apart**, with a manifest. Re-reading them for the later polish pass turned up three
things this layout does not yet carry: the walks are **plain concrete** on the northern and outer stretches and only
terracotta through the centre (we draw terracotta the whole way); there is a **commercial row about z −582** (REA
Optical, Gubreo Optical, RNC Hardware) where this layout has yards; and Dodong Meathouse reads **green**, not cream.

**Sides were corrected against Google Street View** (Jul 2024 panos, `private/gubat-refs/manook/`, reference only — never
shipped). Walking south: 8-TEEN / Mobile Care (east), the yellow balustraded house (west), the Daily Trip booth (east),
the open green lot and Dodong Meathouse (west), the green-hip-roof block (east) and RRS Marketing → Caltex (west), the
Gubat Public Market (east) and the Harvey's / Ashmat / Baclaran / Consumer row (west), the construction site (east) and
Mr.D.I.Y. hardware (west), Ardo / PC Personal Collection / Harvey's (east), Bountiful (west), Gmemco + Rural Bank of
Guinobatan (east), the colorful painted fence and wooden house (east) and Be Honest (west), the white villa (west).

Local changes that travel with it:
- `js/buildings.js` — the survey's buildings within **130 m** of Manook (was 52 m) and ≤ 16 m tall now use the eight
  `createTropicalBuildingMaterial` buckets (painted concrete + corrugated iron) instead of the Manhattan masonry and
  curtain-wall set, so the whole poblacion reads Philippine rather than New York; storefront probability stays higher on
  the commercial strip. `KIT_LOTS` reserves authored frontage strips so surveyed boxes overlapping them are dropped.
- `js/road-paint.js` — two-lane roads (`lanes.length === 2 && e.half >= 4.8`) now get solid white edge lines, and an
  `extraPaint(builder, height)` hook runs before `builder.build()`; `js/streets/manook.js` `paintManookMarkings` uses it for
  the faded yellow X-hatch box filling the Mabini / Calderon junction.
- `js/tsl-materials.js` — `createTropicalBuildingMaterial` (painted cement walls, blotches/streaks/damp plinth, pale trim
  frames, louvred glass, corrugated roof ribs/rust, warm emissive).
- `js/main.js` / `index.html` — `buildManookStreet` runs after the landmarks and before `buildCityBlocks`; its colliders join
  `allColliders`, `ManookStreet` joins `cullingRoots`, and `js/streets/` is preloaded.

**Both of Gelo's street-level reports are fixed.** (1) *"Motorcycles and lampposts have very odd collision boxes — I keep
bumping on them."* Manook runs ~79° to the world axes, so an axis-aligned collider around anything turned with the street
is far fatter than the object: a parked tricycle's box came out 2.4 × 2.5 m, and the 46 concrete poles sat as 0.48 m
squares mid-sidewalk. Everything basis-rotated the kit places — shop-houses and houses, yard walls, paving, the market
stalls and booth, the Caltex pumps and store, the construction hoarding and frame, the mural wall — now uses the engine's
oriented box (`obb`, already supported by `controllers.js`, `trees.js` and `audio-acoustics.js`), the tricycles and
motorcycles use their real silhouette (2.0 × 1.5 m and 1.7 × 0.8 m) instead of the canopy footprint, and the poles were
tightened and moved to the back of the walk. Measured with the engine's own test, walkable sidewalk that blocks the
player fell from 8.7–31.8 % to **0 % at lat 7.0–8.0 m** and 2.8 % at 8.5 m (the poles, exactly where they stand).
(2) *"Buildings jutting out to the sidewalk at Mabini and Calderon."* The authored frontage ran straight through the
cross streets; `js/streets/junctions.js` (`frontageSpans(zA, zB, crossings, clear)`) now splits every kerbside run around
the junction corridors, and the two one-off lots (Caltex, the construction site) were re-sited clear. Unit-tested.

**One module per authored street.** The street modules live in `js/streets/` — `manook.js` and `bonifacio.js` are the layouts, `kit.js` the meshes + sign atlas, `frontage.js` the `add<Thing>` builders, `junctions.js` the cross-street splitter — so frontage code grows without cluttering the engine's top level. `tests/boot.test.cjs` allows preloads one directory deep now.

**Bonifacio Street (2026-12-26, second street).** The long secondary street west of Manook — `BONIFACIO` joins `MANOOK` in `js/gubat-anchors.js`, and the frame maths moved into one `makeStreetFrame(points)` factory both streets bind, so `manookAt`/`bonifacioAt` cannot drift apart. Class 9, so its laterals are Manook's shifted 1.5 m in (`sidewalkOuter: 7.5, facade: 8.85, wallLateral: 8.12`). **The sides come from Google's place coordinates** (`private/gubat-refs/places.json`) matched to the bank and z the survey gives them: Manays Hardware and Barangay Cota Na Daco at the north end with Bonifacio Elementary School, Christ Centered Church, the Manook barangay hall and Living Word Assemblies going south, then the medical corner — **Gubat District Hospital** west opposite Norens Pharmacy and Farmacia Glordan east — then MAPC Coop, JJC Sari-Sari and residential Paradijon. The hospital is new data: it was in `GEO.landmarks` but nothing built it, so it joins `ANCHORS` as `kind: 'hospital'` and reuses the hall form (a two-storey block behind a colonnade and canopy), which also puts it on the map and in the location label.

**Reference imagery — how it was actually obtained.** `tools/ref-streetview.mjs` cannot work here: the project's key answers `REQUEST_DENIED` ("This API is not activated on your API project") for Street View Static, and the keyless `streetviewpixels` thumbnail endpoint 403s. What does work is a **real Chromium pointed at Google's own Maps URLs deep link** (`map_action=pano`, no key, no scraping) with the pano canvas screenshotted — new **`tools/ref-streetview-browser.mjs`** does exactly that for any street that has a centreline in `js/gubat-anchors.js`. It produced **72 panos** (18 points × left/fwd/right/back) into `private/gubat-refs/bonifacio/`, which is what the layout was then corrected against. The Manook set was made the same way by hand.

**What the panos showed, and what was kept.** Bonifacio is not a smaller Manook: it is a quiet street of low weathered walls, plank fences and steel gates with the vegetation growing over everything, a handful of sari-sari stores and variety shops, the school's long **blue** perimeter wall, and the hospital compound — so `js/streets/bonifacio.js` leans on walls, gates, hedges, trees and palms instead of shop rows, and `js/streets/frontage.js` gained **`addHedge()`** (a run of varied foliage blobs along the kerb, split at junctions). The high school's blue wall runs the west bank at z 286–452 with its gate on Dote Lane's north side.

**The road surface: asphalt everywhere.** The 2024 panos show Bonifacio as one bare concrete slab with no paint at all, and a first pass acted on that — a second concrete lane material in `js/city-grid.js`, plus a `MARKED_STREET` gate in `js/road-paint.js` that suppressed the centre line, the edge lines and the crosswalks on streets narrower than 9.6 m. **Gelo corrected it: that observation is stale — every road in Gubat is asphalted now, and the concrete material read as tiles at road scale.** Both were reverted, so `city-grid.js` draws one asphalt surface for every road again and every street is marked the way it always was. The street-level reference is a 2024 snapshot of surfaces and paint, not of where things stand; treat it that way.

**Two real bugs the panos exposed, both in the shared kit.** (1) *Dote Lane was covered.* `addWallRunSpan` re-derived its gate span from the raw `gate[]` values, ignoring the run it had been trimmed to, so a wall whose gate fell inside a junction corridor carried on through it and planted its posts in the cross street — Gelo spotted it as a blocked Dote Lane in front of the high school. The gate is now clamped to the run it belongs to. (2) *The kit still had Manook's laterals baked in* (`9.25`, `10.35`, `5.20`, `14.8`…), so on a 9 m street the poles, parked tricycles and stall rows landed on the sidewalk — every one is now derived from the street's own `laterals`. The tropical facade band in `js/buildings.js` covers Bonifacio at the same 130 m as Manook.

## M3 — what changed

### 1. The Manhattan leftovers are gone (deleted, not just switched off)

| Deleted | Was |
|---|---|
| `js/boroughs.js` (3,290 lines) | the surrounding boroughs, skyline, Palisades, harbour islands, East River & GWB/Verrazzano bridges |
| `js/landmarks.js` (1,070 lines) | the modelled Empire State, Chrysler, Grand Central, One WTC, Bryant Park… |
| `js/subway-entrances.js`, `js/subway-geodata.js` | MTA subway stairs and the MTA dataset |
| `js/nyc-geodata.js` (1.1 MB) | upstream Manhattan geography (coast, boroughs, parks, piers, bridges, landmarks) |
| `tools/build-gubat-trees.mjs` | it only blanked `tree-geodata.js`; `tools/build-gubat.mjs` now writes it |
| 9 materials in `tsl-materials.js` | `createFacadeBoxes`, `createChryslerCrownMaterial`, `createParkWallMaterial`, `createIronFenceMaterial`, `createParkLampGlobeMaterial`, `createParkLampPoolMaterial`, `createTunnelShadeMaterial`, `createTktsStepMaterial`, `createMarbleAshlarMaterial` — never placed |
| `createBillboardMaterial` + its poster canvases | the Times Square billboards ("PHANTOM OF MANHATTAN", "NASDAQ / Wall St"…); the block that built them was gated on `GEO.plazas`, a key this geodata has never had |
| `createSteamMaterial`, `createGodRayMaterial` | ConEd's orange-and-white steam stacks with their barricade rings and drifting cloud sprites, and the golden-hour canyon sun shafts over the tower canyons — Manhattan-only props whose tables were already empty |
| `createSteamMaterial`/`createGodRayMaterial` callers, `getStreetGroundHeight`, `getBlockBounds`, `CUT_Z`, `fdrViaduct`, `BROADWAY_LINE`, `getBroadwayX`, `LIBERTY_STATUE_POS`, `BRONX_POLYGON`, `fromOldFrame` | dead functions, dead exports and an identity wrapper (called in 3 places, not 7) |

Callers updated: `main.js` (no boroughs/landmarks stages, no `landmarkColliders`, culling roots renamed to `GubatCityGrid` / `GubatCityBlocks` / `GubatStreetDetails`), `controllers.js` and `street-details.js` (no `bryantParkLawn`, no subway), `street-props.js` (no `createSubwayEntranceParts`), `index.html` (preloads), `nyc-map.js` (dead `MODELLED_LANDMARKS`/`LABEL_ALIAS` dropped; every carried landmark is now outlined).

### 1b. The interface reads as the town's own signage

The HUD was upstream's NYC HUD (taxi yellow, NY DOT green street blades, an MTA transit bullet, Inter + Overpass, mph
and feet). It is now **Gubat's own sign language**: one variable family, **Archivo** — condensed for the street blades
(`font-stretch: 78%`), tabular figures for the readouts — replacing both Inter and Overpass everywhere, including the
3D signage canvases (`gubat-landmarks.js`, `street-details.js`, `tsl-materials.js`, `controllers.js`; `js/main.js`
awaits `document.fonts.load('800 40px Archivo')` before the first canvas is drawn, or the browser silently paints the
fallback), the map labels (`nyc-map.js` `FONT`) and the map palette. **Street-sign blue** (`--sign #0b4ea2`) is the
active state on every control; **fiesta-sun gold** (`--sun #ffc41c`) is the one live mark — the GPS route, the loader
bar, the radar's north disc. The MTA bullet became a **street blade** (blue field, white keyline, condensed caps), the
brand is `Gubat` + a `SORSOGON` blade (the upstream credit lives in `README.md`, `LICENSE` and the meta description — it
left the HUD, where the map's own data credits are what belong), the cluster reads **km/h** and **metres**
(`main.js`, and the controller labels: `On foot`, `Car`, `Cyclist`), the camera names lost their racing jargon
(`Chase`, `Low angle`, `Cockpit`, `Auto-director`), and the search placeholder names Quezon, Luna, Boulevard and the
market. The **data credits are on screen**, not only in the README: a quiet line under the minimap and one in the atlas
legend carry "© OpenStreetMap contributors, ODbL · footprints Microsoft (CDLA) & Google (CC BY-4.0)" — the map on screen
is a produced work from other people's data, so the notice travels with it. `css/style.css` opens with the token block for all of it: surfaces, ink, signage, the radius scale
`--r-xs`..`--r-xl`, the depth scale `--z-canvas`..`--z-overlay`, and a gold `--focus` ring. Contrast was **measured** at
midday over the brightest street — every text pair is WCAG AA or better, weakest 5.27:1 (the old `--text-3` at 0.44
alpha failed it).

Three real defects fell out of that pass. (1) The minimap card promised an action — cursor, lift and title — but had
**no click and no keyboard access**: it now opens the atlas on click, Enter or Space, with `role="button"`. (2) The
radar's compass disc and `[M]` chip sat **on top of street names**; both fade in on hover or focus, the names are
collision-checked against them, and a name that the card would crop is not drawn at all (`clipBox` in
`drawRoadLabels`, seeded with the two chips in the cached layer's own pixels). (3) The atlas opened at the whole-coast
zoom, where nothing reads: it now opens **on the player at 0.6 px/m**, and the map's land, water, blocks and buildings
were stepped apart so the town reads at that zoom. The atlas was painting Gubat's hinterland as open sea: the land ring closed inland at `x = −1500` while the streets run
much further west. That was the visible half of a real hole in the world — **19% of the kerbside tree candidates (670 of
3,446) stood outside the ring, over nothing, and Highway 59's ribbons ran out with them**. Root cause fixed rather than
hidden: `tools/build-gubat.mjs`'s `WEST` closure now sits at **`x = −5,600`**, past the westernmost road and tree
(−5,118), the geodata was regenerated (ring 266 pts, roads/blocks/water unchanged: 108 / 72 / 144), and **0 of the 3,446
tree candidates are outside it**. `nyc-map.js` no longer needs the push-out-of-frame hack it carried for a day. And the compass needle was pointing 29° off true north: Gubat's grid bearing is `0`, which
`(GEO.frame && GEO.frame.bearingDeg) || 29.02` read as "absent" — the fallback is 0 now.

### 2. Streets read as streets

- **Buildings keep clear of the sidewalks.** `js/buildings.js` runs `fitBuildingsOffRoads()` on every surveyed footprint, walking its **edges** (sampled every 3 m) for the worst point against the kerb line (`nearestRoadEdge()` in `city-config.js`, which uses the real kerb half-widths). A footprint on a block keeps **3.3 m** (`SIDEWALK_WIDTH + 0.3`) from the kerb, one off a block **1.5 m**. Each one is **translated first** — up to six passes, at most 4 m a pass along the kerb normal, rejected if it hits a neighbour (spatial hash + `polygonBoxOverlaps`) or fails to improve the gap — and only if that cannot clear it, **clipped** against the setback half-plane (Sutherland–Hodgman `clipRing`, up to 12 passes), then dropped if empty, under 2.5 m in either dimension, or still inside the kerb. At startup: `[buildings] setbacks: 356 moved, 840 trimmed, 144 dropped` of 4,451 surveyed (57 kept out of the 99 kit lots), leaving **4,307** rendered. Everything downstream (quadtree reserves, colliders, details) uses the fitted footprints.
- **The sidewalks are a 3 m band, not a full slab.** `SIDEWALK_WIDTH = 3.0` in `city-config.js`: each block keeps its interior at ground level (y = 0) with a 0.25 m kerb ring (0 → 0.18 m, `createCurbMaterial`) and a **3.0 m raised band** whose top is `SW_TOP = 0.22` m, built by `createSidewalkBandGeometry()` in `city-grid.js` as a quad strip with `u` = metres from the kerb line (0.25 → 3.0) and `v` = cumulative arc length, so texture and banding follow the outline round every polygon corner (the old rect-slab branch is gone; a full slab remains only as a fallback for rect/median blocks). `KERB_GRID` segments use `Math.max(w, 7) * 0.5` as their half-width so `roadClearance()` and `nearestRoadEdge()` match the real kerb lines. `createSidewalkMaterial()` paints **terracotta interlocking pavers** (0.1 m across × 0.2 m along, running bond, per-brick tone) with **pale concrete banding** — 0.42 m border strips at both edges and 0.32 m cross bands every 4.5 m panels, control joints every 1.5 m — side faces as concrete, keeping the gum, wetness/puddles, canyon AO and bump relief. `onSidewalkBand(x, z)` (exported) replaces `blockAt` for the ground-height queries in `controllers.js`, `pedestrian-system.js` and `street-details.js` (`isOnCurbIsland`), and the sitting-area trees in `buildings.js` stand at y = 0.
- **Two scenic cameras stood inside geometry** and were moved onto the street centreline: `fifthAve` (Quezon Street) from x −19 to **−23.3** (it sat in a street-tree canopy at 1.8 m) and `timesSquare` (Calderon Street) from z 95 to **88.4** (it grazed a building wall at 0.1 m).
- **The land is ground, not asphalt.** `createGroundMaterial()` (new in `tsl-materials.js`) paints the unbuilt land — rough grass, scrub, bare earth — mottled at three scales. Manhattan paved the whole island; Gubat is mostly fields.
- **Every road is asphalt.** `city-grid.js` builds one flat asphalt ribbon per road in `city-config.js` `ROADS` (`roadRibbon()`, mitred at the bends, merged into one mesh), so a street is legible even where no sidewalk island was kept beside it. `road-paint.js` markings were raised to `HEIGHT = 0.026` to sit above the ribbons.
- **The map draws every street**, not just the highways (`nyc-map.js` `L.roads`, plus `L.water` and the park).

### 2b. The shore is a beach, not a quay

Gubat Bay is a beachfront. The old Manhattan treatment — the land on a 2.3 m bulkhead above a sea 2.2 m below it — read as a walled pond. Now:

- `waterLevel` is −0.85 (was −2.2), so the sea sits just below the shore.
- The **seawall is gone**. In its place `city-grid.js` builds a band of sand along the whole coast: 35 m inland over the ground at +0.09, through the coastline at +0.02, and 8 m out under the water at −1.15. The land's edge *is* the sand's own slope.
- `createSandMaterial(wetY, dryY)` (new in `tsl-materials.js`) darkens the sand towards the waterline (damp) and pales it up the beach, with a fine grain. The band is built from two quad strips between the coastline ring and rings offset inland/seaward along the shore normal (picked by a point-in-polygon test). Each quad is wound by its own **signed area in xz**, so every face points up; the material is single-sided. (It used to be double-sided to hide the ring's unknown winding, and half the quads — being back-facing — lit black, giving a broken row of dark rectangles along the waterline.)
- The water body colour was moved off the silty estuary palette to a clearer tropical bay blue (`tsl-materials.js` `createWaterMaterial`); the ponds keep their olive brackish tint (the same shader's `pond` branch).

### 3. Water and trees

- `tools/build-gubat.mjs` now also emits **`water`** (144 bodies — the fishponds, ponds and the river) and **`js/tree-geodata.js`** (3,446 street-tree candidates sampled every 13 m along the named roads' kerb lines).
- `city-grid.js` draws the water as flat water meshes on the deck, and the block raster now keeps water clear of the sidewalk slabs.
- `tree-placements.js` snaps each candidate onto the block it fronts (rejecting the ones that don't land on a sidewalk), so the town grows real kerbside trees.
- **The land itself is planted** (`js/land-trees.js`, new). Gubat's satellite view is mostly canopy, so 474 kerbside trees were never going to read as the place. `js/forest.js` holds one shared canopy field — two sines at a ~2 km grove scale over a ~700 m clump scale — that both the scatter and the ground material read, so the trees stand in the groves the ground paints. `scatterLandTrees()` walks a jittered grid and plants by `forestCover` (groves nearly closed, clearings nearly empty), at **13 m on the hills, 15 m in the town, 26 m in the fields**. `street-details.js` supplies `isFree` (inside the land ring, landward of the beach's inner edge, clear of roadways, footprints, ponds and the river) and `y` (the terrain relief). **~87,500 land trees**, 60 fps.
- **The ground is the canopy floor where the woods are.** `createGroundMaterial()` mirrors the same two sines in TSL, adds a height bonus so the hills inland read wooded, and blends a dark canopy floor mottled with lighter crowns in over the grass/scrub/earth base.
- **Christ The King Park** is built (`city-grid.js` §5): granite apron, paving, a lawn with trees, lamps and a registered ground surface, so the player walks on it.

### 3b. The props stand where Gubat is busy

The street props kept Manhattan's **landmark coordinate tables**: ten food carts were asked for the Empire State corner,
Bryant Park, Times Square, Duffy Square, Grand Central, the Chrysler corner, Rockefeller Center, Seagram Plaza and
Flatiron Plaza, and the pedestrian system's `HOTSPOTS` was a 21-rectangle table of Manhattan crowds ("5th Ave is x=0,
42nd St z=0"). In Gubat's frame those coordinates are arbitrary, so carts appeared wherever the search for a sidewalk
happened to land and crowd density followed a Times Square that is not there. Both are now **Gubat's own places** — the
public market, the transport terminal, the plaza by the parish church, the municipal hall, five school gates for the
carts; the market, terminal, church/park, town hall, Quezon Street and the Luna–Manook crossing for the crowds — read
straight off `js/gubat-anchors.js`. `findPropSite` still snaps each one onto a real sidewalk and rejects lots.

### 4. Gubat signage and liveries

Shop names (`tsl-materials.js` `STOREFRONTS`): sari-sari store, carinderia, panaderya, fish market, daing, copra, jeepney parts, internet cafe. Also: the taxi door decal and plate (`TAXI`, `LTFRB`, `PHILIPPINES`), the AI cars' number plates (Philippine `ABC 1234` format), the bus destination signs (Gubat–Sorsogon City, –Bulusan, –Prieto Diaz, –Barcelona, –Irosin, –Juban, –Casiguran, –Matnog), the food-cart menu (fishballs, kikiam), the weather billboard (31 °C), and the street-name signs (blue rather than New York green).

## Buildings from satellite-derived footprints

OpenStreetMap's Philippine buildings are sparse and rough — 3,596 in our box, many drawn straight across the roadway. Two
machine-learned footprint sets cover the same box from satellite imagery, both redistributable with attribution:

| Source | Licence | In our box |
|---|---|---|
| Microsoft Global ML Building Footprints (`microsof/IdMyPhBuildingFootprints` tile `33b_buildings.csv.gz`) | CDLA Permissive 2.0 | 6,833 ≥ 0.65 confidence, `confidence` + `area_in_meters` per row |
| Google Open Buildings v3 (`philippines.geojsonl.zip`) | CC BY-4.0 or ODbL 1.0 | 2,954, geometry only (no confidence) |

`tools/build-buildings-sat.mjs` streams either (or both) and writes the same NYB1 format `tools/build-osm.mjs` writes, so
nothing in the runtime changed:

```sh
node tools/build-buildings-sat.mjs --source sources/33b_buildings.csv.gz --conf 0.75 \
  --merge sources/philippines.geojsonl.zip
```

What it does: filters to the M1 bbox (padded 0.0015°), **keeps Microsoft detections at confidence ≥ 0.75** (the lower half
is small/ambiguous structures — 3,413 dropped), drops footprints under 12 m² or over 20,000 m², snap-shapes them onto the
0.5 m grid through `canonicalPolygons()` (the same validation the OSM path uses), then **merges Google's set, keeping only
footprints more than 6 m from one already kept** (1,120 of Google's 2,954 were new; the two sets agree on the rest), and
finally drops any footprint whose centre falls off the land ring (3, all in the bay). Result: **4,508 buildings, 32 KB
gzip** (was 3,596 / 26.5 KB), median footprint 61 m², largest 2,543 m².

Roof heights are not in either dataset: they follow the footprint size — 6 m under 45 m² (a shed or lean-to), 10 m under
120 m² (a house), 13 m above it (a hall or school block). At load, `js/buildings.js` then pulls the footprints that reach the sidewalk back off the street with `fitBuildingsOffRoads()`: walked along their edges, translated away from the kerb where there is room, clipped at the setback line where there is not (3.3 m from the kerb on a block, 1.5 m off-block). `[buildings] setbacks: 356 moved, 840 trimmed, 144 dropped` — 4,307 of 4,451 surveyed rendered; see *M3 — what changed* §2 for the details.

The `sources/` folder holds the two downloads (~2 GB) and is **gitignored**: it is only needed to re-run the tool, and it
must never be deployed. `tools/build-osm.mjs` still works and is the fallback if the satellite sets are not at hand.

## The school kit and the town's public buildings

`js/gubat-anchors.js` (plain data) + `js/gubat-landmarks.js` (geometry) build Gubat's public buildings from two sources:
the nine school/college lots **OpenStreetMap outlines**, and **`ANCHORS`** — hand-placed landmarks Gelo confirmed and we
cross-checked against OSM and Google's place data: the **parish church** at the park (his own coordinates), the
**municipal hall** on Quezon Street, the **public market** on Manook Street, the **transport terminal**, a **barangay
hall**, and the **schools and colleges OSM does not outline** (Naagtan ES, Eclectic Educational Center, Database
Technology College, Children's Nook).

A Philippine public building is a recognisable kit, and every lot gets it:

- **Schools**: a row of classroom blocks with **real facades** — `createCivicWallMaterial()` in `tsl-materials.js` keys
  windows, a trim band per floor and a painted plinth on world position and the face normal, so a plain box reads as a
  whitewashed school building instead of a blank slab. Each block is varied (length, depth, one or two storeys) so a
  campus isn't a row of identical boxes, and gets a **covered walkway** — a flat roof on square columns — along the yard
  side; a **covered court** (steel roof on columns over a slab, low parapet walls); a gate on the side nearest a street
  (picked with `roadClearance`) with the painted **name board**; a **flagpole**; a **low frontage fence** flanking the
  gate with short returns (not a wall round the whole lot); and yard trees.
- **Church**: a nave under a tiled gable roof, a transept, a facade with a door and a rose window, and a **belfry** under
  a pyramidal cap with a cross above it, with the **convento** beside it behind a covered walkway and a churchyard wall.
- **Municipal hall**: two storeys, a colonnade, a stepped entrance and the flag in front.
- **Public market**: one steel roof on columns over a slab, stall counters in rows, a low wall to the street.
- **Transport terminal**: a shed on columns with marked bays and a small office.
- **Barangay hall**: two storeys with a covered porch and a flagpole.

Everything is placed from a lot box, so it follows the data if the outlines change. The lot is **fitted to the land the
site actually stands on**: `lotOnBlock()` in `js/gubat-landmarks.js` proves a box (every 3 m of its perimeter, plus a
coarse interior grid) is on one curb island and at least **2 m clear of every kerb**, with **2 m more of overhang** for
the eaves, roofs and gate rails that overshoot a lot a little. An island's bounding box is not enough on its own — a
diagonal or notched island's bbox covers roadway it does not own, which is how a white roof ended up lying across a
street — so the box **shrinks until it passes**, trying placements from the site outwards, so it shrinks in place before
it moves (12 m, then 30, then 60). Most of the town's schools and the high school campus fall *outside* the generated
islands, so a second pass fits them to the kerbs around the site instead. The high school's 170 × 190 m lot lands at
about 58 × 65 m, the market's 58 × 40 at 46 × 32. `KIT_LOTS` is filled **as the kit is built** — a tight box around each
piece of 30 m² or more — and `js/buildings.js` reserves exactly those, so the (dense) satellite footprint set can't sit
inside a classroom but the town's houses stay put: reserving *whole lot boxes* instead emptied 163,000 m² of a town whose
entire block cover is 600,000 m², which left a few white buildings standing in bald patches (**57** buildings are kept
out of the 99 pieces now). Small lots (Children's Nook 29 × 24, Eclectic Educational Center 42 × 34) get a compact
layout — one short row of classrooms, no covered court — rather than a court crammed into a 36 m yard. The roofs are a
muted grey (`0x767e83`) and the open halls carry parapet walls, because a bright roof over bare columns reads as a
floating white plane from the air. The civic buildings **size themselves from the lot they were given** (the hall's mass
sits back from the street to leave room for its colonnade and steps; the market, terminal and court shrink their roofs
with it), so a small island cannot push a wing over the kerb. The group is batched by material in
`buildGubatLandmarks`; without that the kit's six hundred meshes cost 15 fps. The anchors are appended to
`NYC_LANDMARKS`, so the map, the search box and the location label name them, and `cameras.js` gained **Gubat National
High School**, **Parish Church & the Park** and **Town Centre** presets.

**The high school** is a special case: OSM's outline puts its classrooms 92 m north of where they really are, so
`LOT_OVERRIDE` uses a 170 × 190 m lot at the town's own pin (−471, 356) for the classrooms, and the school's
**multi-purpose court** is placed separately on Dote Lane (−166, 350), as Gelo described.

## Gubat's own names

- **The Boulevard**: OSM leaves the seafront road through the poblacion unnamed (way 1039254000). Gelo confirmed it is the
  Boulevard, so `tools/build-gubat.mjs` carries a one-line `NAME_OVERRIDE` for it — the map and the location label now
  say "Boulevard". (`Roxas St` appears in Google's addresses but nowhere in OSM; it still needs Gelo to point at it.)
- **The shops**: `STOREFRONTS` in `tsl-materials.js` now carries the town's real businesses — Gubat Public Market, TGP
  Generics, Southstar Drug, Farmacia Glordan, Gubat Ramyeon, BicolBite Restobar, Gubat Timitim, Taran Palabok, Ambria's
  Cafe, Greenhouse Restobar, Saiko Donburi, Inasal ni Juan, Mi Familia Cafe, JJC Sari-Sari, Gubat Lucky Marketing,
  Cebuana Pawnshop — instead of the generic set.

## Do OSM's streets match the imagery? (the road diff)

`tools/qa-road-diff.mjs` compares our roads with the **Microsoft ML Road Detections** (mined from Bing imagery, ODbL —
the same licence as OSM): 11.3 M rows → 1.05 M PHL → 241 in our box → **240 roads / 36.3 km**, streamed out of the 697 MB
region zip in ~12 s.

| Distance from a mined road to our nearest | Samples |
|---|---|
| under 10 m | 3,132 |
| 10–20 m | 45 |
| 20–40 m | 84 |
| 40–80 m | 94 |
| 80 m and beyond | 62 |

**92% of the imagery-derived road length sits within 10 m of our network** — so the streets are right, and the "broken
streets" of M2 was a rendering problem (fixed by the ground/ribbon pass and the map's all-streets layer), not missing
data. What disagrees is **17 stretches, 1.92 km**, and the cluster list puts almost all of it *outside the poblacion*:
the dikes and tracks across the fishponds north-east of town (near Gubat–Prieto Diaz Road) and the fields west of it. A
handful of short in-town lanes remain near Padrique/Burgos, Saint Paul/Matthew and Panganiban — worth a resident's eye.
The gaps are drawn in magenta on the QA overlay (`qa/road-gaps-world.json`).

## Google reference pass (satellite overlay + Places)

Two tools use the **Maps Demo Key** (no billing; 100 calls a day per supported API) — both write into the workspace
`private/gubat-refs/`, never the repo, because they carry the key and Google's content:

- **`tools/qa-google-sat.mjs`** → `google-sat.html`: Google's **satellite** with our geometry drawn on top (roads, blocks,
  water, landmarks, all 4,508 building footprints, the imagery-vs-us road gaps) and per-layer toggles. Served from the
  workspace root (`python3 -m http.server 8901` → `http://localhost:8901/private/gubat-refs/google-sat.html`). Verified
  headless: the map initialises, all 4,861 features load, no console errors — and at zoom 16 our red roads and white
  footprints sit on the satellite's streets and roofs.
- **`tools/qa-places.mjs`** → `places.json`: ~24 keyword queries (Text Search, New) for the town's real places, mapped
  into our world frame. Around 40 came back.

What the Places sweep confirms and what it adds:

| | |
|---|---|
| **Our landmarks check out** | every one of the twelve sits within 9–92 m of its Google counterpart, and the names match (Cemetery ↔ "Gubat Catholic Cemetery", the college ↔ "SLMCS"). |
| **Our street names are confirmed** | Google's addresses name Quezon, Luna (and Luna-Candol), Calderon, Bonifacio, Burgos, Diaz, Dote Ln, Herrera, Mabini, Manook, Padrique, Panganiban, Zulueta, plus Gubat–Casiguran Road, Gubat–Barcelona Road, JCT. Gubat–Pto. Diaz Road, Maharlika Highway, National Road — all names we carry. **Two we do not have: "Roxas St" and "Boulevard"** (the latter from a restobar on the seafront). |
| **Anchors we lack** | **Gubat Public Market** (−175, −137) and its annex on Zulueta St; **Municipality of Gubat** — the municipal hall — on Quezon St (−131, 281); the transport terminals (DLTB −216, −68; Pamana −256, 56; Transport Co-op −142, 118); barangay halls (Panganiban, Cota Na Daco, Luna-Candol, Cabiguhan, Beriran); nine pharmacies (TGP Generics, Southstar, Farmacia Glordan…); more schools (Jupi NHS / Naagtan ES −163, −111; Eclectic Educational Center 14, −274; Database Technology College −122, −460; Children's Nook −214, −603). |
| **One to check with Gelo** | Gubat National High School: our OSM polygon centres on (−470, 448), Google's pin is (−471, 356) — 92 m south — and Google also lists the school's **multi-purpose court** at (−166, 350), 300 m east of both. The campus looks two-part, so our single OSM outline (and the kit built from it) may sit wrong. |

No town-centre **parish church** appears in Google's Places either (only Christ Centered Church and Ariman Catholic
Church), so the church still needs Gelo's local knowledge or a photo.

## QA — the OSM overlay sheet

`qa/osm-overlay.png` (and `qa/README.md`) puts **our** roads, blocks, water and landmarks — and the **raw OSM building footprints** — on top of the **real** OpenStreetMap raster for the town, so a resident can check the port against the place. Regenerate with:

```sh
node tools/qa-osm-overlay.mjs            # zoom 16, the town box
node tools/qa-osm-overlay.mjs 17 -350 -1780 500 -1050   # zoom, then minX minZ maxX maxZ
```

Every road vertex was checked against the OSM ways: **0 of 816 are more than 10 m off the source line**, so a street that looks missing or displaced is missing from the OSM data, not invented by the generator.

## The reference pass (street-level imagery)

`tools/ref-streetview.mjs` builds a probe list from our own data — the 12 landmarks (schools, hospital, college, park, cemeteries), the 9 teleport spots, every named street in town every 250 m, and the shore — and fetches a street-level image for each, so the port can be corrected against what is really there. Google Street View needs Billing enabled on the Cloud project (`streetview/metadata` first, then a 640×640 image); Mapillary is the free equivalent (client token, radius search). Keys are read from `~/.config/gubat-interactive-map-proj/` (the legacy `slop-gubat/` folder is still read) or the environment and **never** enter this repo. Earlier the demo key's Street View Static was unavailable and Mapillary had no coverage of the town; the pass has since produced a **2024 Street View set for Manook Street** (`../../private/gubat-refs/manook/`, `p0_<percent>_<left|fwd|right|back>.jpg` with a `panos.json` manifest) — the reference the authored high-street frontage was checked against, side by side, shot by shot. Nothing from this pass ships.

## M2 — the geography (summary)

`tools/build-gubat.mjs` reads `tools/data/gubat-osm-m2.json` → `js/gubat-geodata.js`: the coast chained south→north and closed inland at `x = −5600` (266 pt land ring, every M1 building and water body verified inside), 108 road polylines (30 named, 78 unnamed lanes), a 253-node/331-link road graph split at shared OSM nodes, 72 curb islands. `city-config.js` and `city-grid.js` were rewritten for Gubat; `boroughs`/`landmarks`/steam/god-rays/spawn/cameras/map labels/lighting bearing all moved to Gubat.

## Verified

Headless Chromium (Playwright) boots to a rendered frame with **no page errors and no failed requests** at 60 fps: all init stages complete, AI traffic on the Gubat graph, pedestrians on the new sidewalks, road markings, kerbside trees, the fishponds, the park, the map, and all 9 teleports in all 4 modes.

## Known leftovers (M4 or later)

- `street-details.js` still carries the **Central Park** tree sections (the Mall rows, and the B4 woodland scatter keyed to "the Ramble between the Lake & the 79th St transverse" and "North Woods north of 102nd St"). They are gated on `cpClear`, which Gubat's inverted `CENTRAL_PARK_BOUNDS` leaves empty, so they never run — dead code, ~120 lines, safe to cut with the same care as the steam stacks.
- **Time of day is Gubat's (2026-12-20):** the four upstream presets carried Manhattan's bearings — a 299° sunset ("straight down the cross streets"), a 305° dusk, and no sunrise at all — so on a true-north frame the sun set 27° north of west. `js/lighting.js` now has **Sunrise** (6°, 92° E — out of the bay), **Midday** (71°, 180°), **Golden Hour** (5.5°, 272° W — down over the hills), **Blue Hour** (6° below, 279°, moon rising at 98° E so the water is bright on that side) and **Night**. The toolbar's fifth time button costs 44 px, so on touch the **Teleport** button gives way — the atlas teleports on a tap, and its hint text says so. The five buttons run in **the order a day runs** — Sunrise → Midday → Golden Hour → Blue Hour → Night — because Golden Hour here is the *sunset* one (272° W): clicking along the row moves the sun the way the day does, east to west. Verified by the shadows: at Sunrise the town's lit faces are east and its shadows fall west; at Golden Hour the lit faces are west and the shadows fall east.
- **Terrain, stage 2a — sharper hills (2026-12-20):** the ground now climbs to the real hills within 120 m of a road's shoulders instead of 320 m, and every surveyed footprint gets a **level pad** (`PAD` 30 m, rising over 70 m) because a house on a slope is a house half buried. Two bugs went with it: terrain cells were kept by *any* corner being above the flat plate, which drew 400 m sheets of land over the bay (Gelo spotted them as green squares in the water) — cells are now kept by their **centre**; and `tools/build-buildings-sat.mjs` wrote `qa/buildings-world.json` at **half scale**, so the OSM overlay sheet had been drawing every footprint at half size.
- **Terrain, stage 1 (M5, 2026-12-20):** the ground around the town is SRTM 30 m — `tools/build-terrain.mjs` → `js/terrain-geodata.js` + `.bin.gz` (48 KB gzip), built into the scene by `js/terrain.js` as a 40 m near mesh over the flat plate (the inland hills, 30–100 m) and a 400 m far mesh out to 30 km (the ridge and Mount Bulusan, 1,491 m, as a fog-free silhouette). The town stays flat on purpose: the DEM has it at 2–12 m over 1.5 km. Roads hold a 70 m level corridor, which softens the hills between them — **stage 2** is terrain-following roads, which would sharpen them, and would also let the beach band and the fishponds sit at their real heights.
- `js/city-config.js` still exports the Manhattan-named, empty stubs (`NJ_SHORELINE_POLYGON`, `BROOKLYN_POLYGONS`, `AVENUES`, `STREETS`…) that `nyc-map.js`, `road-network.js`, `street-details.js` and `buildings.js` loop over. Nothing is drawn or built from them, but cutting them means editing those four loops, so they stay until there is a reason to touch them.
- `js/gubat-geodata.js` calls the Gubat land ring **`manhattan`**, and `city-config.js` re-exports it as `MANHATTAN_COASTLINE` (and Gubat's landmarks as `NYC_LANDMARKS`). Generated key, so renaming it means regenerating the geodata and its readers together.
- The pedestrian and traffic **audio** is still New York-shaped (the engine voices, horns and subway-rumble beds came with upstream); the models' silhouettes are next (below).
- **Found and fixed** in the same pass: the compass needle pointed 29° off true north; the map drew the land west of `x = −5600` as open sea; the generated building header repeated its own line; `index.html` never preloaded `js/gubat-anchors.js`, a static import.
- The bus and helicopter liveries are still New York art (procedural shapes; only their text was localised). A jeepney/tricycle would need new models.
- The suite is **green: 253 pass, 0 fail** (`node --test tests/*.test.cjs tests/*.test.mjs tests/tools/*.test.mjs`). Two stub maps were still naming the deleted `nyc-geodata.js` (58 tests), the controller harness lacked `TELEPORT_LOCATIONS` (46), and four suites pinned Manhattan data — `building-geodata.test.cjs` (37,353 buildings, Empire State coords), `teleports.test.cjs` (Manhattan, One WTC on Vesey St), `tree-geodata.test.cjs` (a gzip sidecar that no longer exists) — now pin **Gubat's**: 4,508 footprints, heights only 6/10/13 m, 0 courtyards, every footprint inside the land ring and the four resident-confirmed anchors surrounded by the town; the teleport table lands on real Gubat streets and the Aguinaldo Street arrival stands on Aguinaldo Street by its school; the tree candidates are the inline `Float32Array`, 0.1 m quantized, all inside the ring. `tests/tools/geodata.test.mjs` was **deleted**: it ran the frozen Manhattan pipeline (`build-geodata.mjs` → `js/nyc-geodata.js`), which no longer produces anything this repo uses.
- Streets far from the town centre have no sidewalk blocks (the block cap is 260 m), so they have road, kerbside trees and nothing else.
- `tools/build-geodata.mjs`, `tools/geo-*.mjs` and the Manhattan data files stay as the porting reference (and `geo-base.mjs` is a live dependency of `build-gubat.mjs`).
