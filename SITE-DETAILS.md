# SITE-DETAILS.md

The detail behind [`README.md`](README.md): the data this map is made of, the interface system, how to regenerate
everything, and what is still rough. Working instructions live in [`AGENTS.md`](AGENTS.md); the product-state record
(every feature and every local change to the upstream engine) is [`contexts/features.md`](contexts/features.md).

## The world frame

1 unit = 1 metre. **x** is east, **z** is south (north is −z), bearing **0** — Gubat has no dominant street grid, so
the frame is true north rather than rotated to a grid as upstream's Manhattan is.

| | |
|---|---|
| Bbox (S,W,N,E) | `12.905,124.115,12.935,124.150` — centred on the poblacion; the east edge catches the bay shoreline |
| Origin | `12.920000, 124.124500` — the town centre, not the bbox centre (which sits in the water) |
| Land ring | the coast chained south→north, closed inland at **`x = −5,600`** — past the westernmost road and tree, so nothing the town uses can fall outside it into what would be painted as open sea |
| Default year | `1960` — masonry facades; OpenStreetMap in the Philippines carries almost no `start_date` |

## Gubat data

| | |
|---|---|
| Buildings | **4,508**, from satellite-derived footprints: Microsoft Global ML Building Footprints (IdMyPh tile, confidence ≥ 0.75) merged with the ones Google Open Buildings v3 found that Microsoft missed. Roof heights are not in either dataset, so they follow the footprint: **6 / 10 / 13 m**. No courtyards — they are plain outlines |
| Trees | **3,446** street-tree candidates sampled along the named roads (OSM has no `natural=tree` nodes here); `js/tree-placements.js` keeps the ones that land on a sidewalk |
| Streets | 163 OSM ways → **108** road polylines (named streets kept whole, unnamed lanes kept per way), 30 names |
| Road graph | **253** junction nodes, **331** links — the drivable network the AI traffic circulates on |
| Coast | 3 `natural=coastline` ways chained south→north, closed inland → the land ring (266 points) |
| Blocks | **72** sidewalk blocks — a 3 m raised paver band (terracotta, pale concrete banding) on a 0.25 m kerb ring round a ground-level interior |
| Water | **144** fishponds, ponds and the river drawn on the land |
| Landmarks | 12 named OSM features we carry, plus the hand-placed anchors below |

`js/gubat-anchors.js` is plain data, not derived: the parish church at coordinates Gelo confirmed
(`12.919964345422292, 124.1248951289134` → world 42.9, 3.9), the municipal hall, the public market, the transport
terminal, a barangay hall, the high-school lot override, and the schools OpenStreetMap does not outline. Everything the
kit builds from those is in `js/gubat-landmarks.js`, and `KIT_LOTS` keeps the satellite footprints out of the pieces it
places.

## The interface

The HUD is the town's own sign language rather than a game layer.

- **One family: Archivo** (variable) — condensed (`font-stretch: 78%`) for the street blades, tabular figures for the
  readouts. It replaces upstream's Inter + Overpass everywhere, including the canvases that draw the 3D signage
  (`js/gubat-landmarks.js`, `js/street-details.js`, `js/tsl-materials.js`, `js/controllers.js`) and the map's labels
  (`js/nyc-map.js` `FONT`). `js/main.js` awaits `document.fonts.load('800 40px Archivo')` before the first canvas is
  drawn — otherwise the browser silently paints the fallback.
- **Street-sign blue** (`--sign #0b4ea2`) is the active state on every control, because that is the colour of a Gubat
  street blade; **fiesta-sun gold** (`--sun #ffc41c`) is the one live mark — the GPS route, the loader bar, the radar's
  north disc.
- **Metric readouts**: km/h and metres (`js/main.js`), because that is what a Philippine street uses.
- **Tokens and scales** live at the top of `css/style.css`: surfaces, ink, signage, radii (`--r-xs`…`--r-xl`), depth
  (`--z-canvas`…`--z-overlay`), and a gold `--focus` ring.
- **Measured, not assumed**: at midday over the brightest street, every text pair is WCAG AA or better — the weakest is
  5.27:1 (the cluster label). The old `--text-3` at 0.44 alpha failed.
- **Map palette** in `js/nyc-map.js` (`MAP`) is in step with the CSS: sun-gold route, signage-blue search hits, ochre
  highways. The atlas opens **on the player** at 0.6 px/m, and its compass needle points true north (Gubat's bearing is
  0 — which a `|| 29.02` fallback once read as "absent", leaving the needle 29° off).

## The icons

`favicon.ico` (16/32/48/64) and `apple-touch-icon.png` (180, full bleed for a home screen) are the HUD's own marker —
the street blade: blue field, white keyline, **GB** in Archivo condensed — drawn in a real browser so they stay exactly
in step with the interface. `tools/make-icons.mjs` regenerates both (it needs Playwright, like the QA screenshot
passes); the page also sets `theme-color` to the signage blue, so Android's browser chrome matches.

## Terrain

The ground around the town comes from **SRTM 1 arc-second** (30 m, NASA/NGA — public domain, *SRTM data courtesy of the
U.S. Geological Survey*), served as 1° HGT squares by Mapzen's Terrain Tiles on AWS Open Data. `tools/build-terrain.mjs`
downloads the squares it needs into `sources/terrain/` (gitignored, ~7 MB each) and writes two height grids into
`js/terrain-geodata.js` + `.bin.gz` (48 KB gzip):

| Grid | Cell | Covers | For |
|---|---|---|---|
| `NEAR` | 40 m | the land ring and its margin, x −6,200…3,200, z −4,400…5,700 | the hills the town sits among |
| `FAR` | 400 m | 60 × 60 km centred on the town | the horizon: the ridge and Mount Bulusan |

Copernicus DEM GLO-30 is the cleaner surface (TanDEM-X) and its Philippines tiles *are* released, but it is a **DSM** —
buildings and canopy included — and arrives as a COG per degree square, which needs a TIFF reader; SRTM needs `gunzip`
and a typed array. ALOS AW3D30 is a third option (JAXA, registration). **Google is not a source**: its Elevation API is
not in the demo key's supported set, and its terms forbid deriving or caching data from Maps. OSM carries no elevation
here at all — the cached Gubat response has zero `ele` tags and no peaks, and OSM has no contours.

What the data says, and what the scene does with it:

| Place | SRTM | In the scene |
|---|---|---|
| Poblacion, the market | 12 m | 0 — the town is a flat plate, and every road, building, tree, prop, vehicle and pedestrian is placed against it |
| Transport terminal, the fishponds | 2–7 m | 0 — inside the flat zone |
| Hills, 3–5 km west | 30–100 m | the near mesh, rising out of the shelf |
| Mount Bulusan, 17 km SSW | 1,491 m (true 1,565) | the far mesh, a silhouette on the horizon |

Three decisions are worth knowing:

1. **The town stays flat on purpose.** The DEM says the poblacion spans 2–12 m over 1.5 km — a 0.7% grade, which is
   invisible — while a road ribbon, a kerb and a house all assume y ≈ 0. Moving them all onto the surface is *stage 2*
   and only worth it if the town's own slope ever matters.
2. **The near mesh sits over the flat plate and is drawn only where the ground rises** (more than 0.3 m). The coastline,
   the beach band, the fishponds and the whole town therefore keep their exact geometry — no jagged grid edge along the
   shore, no z-fighting with the roads.
3. **Where a road runs, the ground is held level** — a 70 m corridor rising to the real hills over 320 m either side —
   because the road ribbons and their markings are flat at y ≈ 0.01. It reads as a graded road cutting through rolling
   ground; the hills between the corridors are therefore softer than the DEM's. Terrain-following roads are the first
   item of stage 2 for exactly this reason.

The far mesh is deliberately **fog-free**: the scene's exponential fog erases anything past ~4 km, which would take the
mountain with it. Instead it fades into the sky's own horizon colour, partly and darkened, so Bulusan stays a silhouette
against a bright sky — which is what it is in Gelo's own photograph of the beach at dusk.

## Greenery

Gubat is a very green town — its satellite view is mostly canopy, not roofs and roads. The port reproduces that with
**one shared field** and two readers of it:

- `js/forest.js` `forestCover(x, z)` is two sines (a ~2 km grove scale over a ~700 m clump scale), 0 in the open and 1
  in the densest woods. It is plain maths on purpose: `js/tsl-materials.js` mirrors the same two sines in TSL, so the
  trees and the ground agree about where the woods are without sharing a texture.
- `js/land-trees.js` `scatterLandTrees()` walks a jittered grid over the land and plants a tree at each cell with a
  probability set by `forestCover` — groves come out nearly closed, clearings nearly empty. Spacing follows the caller:
  **13 m on the hills** (ground more than 12 m up), **15 m in the town**, **26 m in the open fields**. It is a pure
  function of its callbacks (`isFree`, `y`, `spacing`), so it is unit-tested without the app.
- `createGroundMaterial()` paints the same field into the ground: a dark canopy floor mottled with lighter crowns,
  blended in where the cover is high, with a height bonus so the hills inland read wooded through and through.

`js/street-details.js` supplies the two facts the scatter cannot know: `isFree` (inside the land ring, landward of the
beach's inner edge, more than 6 m from a roadway edge, more than 2.5 m from a surveyed footprint, not in a pond or the
river) and `y` (the terrain relief, so a tree in the hills is not buried). The result is **~87,500 trees** on the land
plus 474 kerbside ones, at 60 fps.

Two things were learned fixing this:

- **A cap on the scatter is a bias, not a budget.** The sweep runs west→east from the hills to the bay, so a `max` that
  binds truncates the *town* and leaves the hills planted. The cap is 120,000 and the real count is well under it.
- **The sand strips were built from a ring with unknown winding** and made double-sided to hide it. Half the quads were
  therefore back-facing, and they lit **black** — a broken row of dark rectangles along the waterline, visible from the
  drone and at the fly ceiling. `sandStrip()` now winds every quad by its own signed area in xz, and the sand material
  is single-sided again.

## Sidewalks and setbacks

Gubat's sidewalks are the red interlocking pavers with pale concrete banding that Gelo photographed on a town street.
Each block keeps its interior at ground level and raises only a **3.0 m band** from the kerb line
(`SIDEWALK_WIDTH` in `js/city-config.js`):

- a 0.25 m **kerb ring** (0 → 0.18 m, `createCurbMaterial`), then the band to a top of `SW_TOP = 0.22` m, with an
  outer lip up from the kerb and an inner drop back to the ground at 3.0 m. `createSidewalkBandGeometry()` in
  `js/city-grid.js` builds it as a quad strip whose UVs run in metres — `u` across the band from the kerb, `v` along the
  outline — so the brick courses and the cross bands follow every polygon corner.
- `createSidewalkMaterial()` paints **terracotta pavers** 0.1 m across × 0.2 m along in running bond, with a **0.42 m
  concrete border** at both edges and a **0.32 m cross band** every 4.5 m panel; the side faces are concrete. Gum,
  puddles, canyon ambient occlusion and bump relief are kept from the old slab material.
- `onSidewalkBand(x, z)` is the ground-height query for the controllers, the pedestrians' default ground and the
  street-furniture placement, so props and feet only stand on the raised band.

Surveyed buildings keep off that band. `fitBuildingsOffRoads()` in `js/buildings.js` walks every footprint edge for the
worst point against the kerb: **3.3 m** clear on a block, **1.5 m** off a block. A footprint that is too close is first
**moved** away from the kerb (up to six passes of ≤ 4 m, rejected if it hits a neighbour), and only if that fails
**clipped** at the setback line. At startup: **356 moved, 840 trimmed, 144 dropped** of 4,451 surveyed footprints,
leaving **4,307** rendered.

## Time of day

Five presets, in the order a day runs — **dawn → noon → sunset → dusk → night**, so clicking along the toolbar moves the sun the way the day does. The sun is where Gubat's own compass says it should be: the bay is **east**, the hills are **west**, so
the sun comes up over the water and goes down inland. Bearings are degrees from true north, and the world's axes point
at true north (`GRID_BEARING = 0` in `js/lighting.js`), so no grid rotation is involved.

| Preset | Sun | What it is |
|---|---|---|
| **Sunrise** | 6° up, bearing **92°** (E) | the sun out of the bay, morning mist, long shadows down the streets |
| **Midday** | 71° up, bearing **180°** (S) | solar noon in the tropics: high sun, short shadows |
| **Golden Hour** | 5.5° up, bearing **272°** (W) | sunset over the hills; the default look |
| **Blue Hour** | 6° *below* the horizon, bearing **279°** (W) | civil twilight — the glow is where the sun went down, and the full moon is rising at 98° (E) over the bay, which is why the water is bright on that side |
| **Night** | 24° below, bearing 330° | the moon high in the south-east, the town's own lights carrying |

Upstream put these bearings on Manhattan's grid (a 299° sunset "straight down the cross streets"), which on Gubat's
true-north frame pointed the sunset 27° north of west and left no sunrise at all.

## Regenerating the data

Everything is generated from cached OpenStreetMap responses and the downloaded ML datasets; nothing is hand-edited.

```sh
# geography + street trees (offline, from tools/data/gubat-osm-m2.json)
node tools/build-gubat.mjs

# buildings from the satellite-derived footprints (offline; sources/ is gitignored, ~2.7 GiB)
node tools/build-buildings-sat.mjs --source sources/33b_buildings.csv.gz --conf 0.75 \
  --merge sources/philippines.geojsonl.zip

# buildings from OpenStreetMap instead (sparser and rougher here — the fallback)
node tools/build-osm.mjs --bbox 12.905,124.115,12.935,124.150 \
  --origin 12.920,124.1245 --default-year 1960 --input tools/data/gubat-osm.json

# re-download from Overpass (slow and flaky; saves into tools/data/)
node tools/build-osm.mjs --bbox 12.905,124.115,12.935,124.150 \
  --origin 12.920,124.1245 --default-year 1960 --save tools/data/gubat-osm.json
```

Never hand-edit `js/*-geodata.js` or `*.bin.gz` — regenerate them. `tools/data/` holds only the two Gubat caches; the
Manhattan caches the frozen reference pipeline used are gitignored (they are re-downloadable, and the port never reads
them).

## QA — checking the port against the real place

| Tool | What it produces |
|---|---|
| `node tools/qa-osm-overlay.mjs [zoom] [box]` | `qa/osm-overlay.html` + `.png` — our roads, blocks, water and buildings drawn over the OpenStreetMap raster. A red line must sit **on** a street in the raster; where it crosses a field, a pond or the sea, that is our defect |
| `node tools/qa-road-diff.mjs` | Diffs our roads against the Microsoft ML Road Detections for the same box — it confirmed **92%** of our street length within 10 m, and wrote `qa/road-gaps-world.json` |
| `node tools/qa-google-sat.mjs` | Our geometry over Google's satellite imagery (into the workspace's `private/gubat-refs/`, never deployed) |
| `node tools/qa-places.mjs` | Google Places reference: the town's real shops, schools, pharmacies and terminals |
| `node tools/ref-streetview.mjs` | Street-level reference images into the workspace's `private/gubat-refs/` (never deployed). Earlier the demo key's Street View Static was unavailable and Mapillary had no coverage; the pass has since produced a 2024 Street View set for **Manook Street** (`private/gubat-refs/manook/`, `p0_<percent>_<left\|fwd\|right\|back>.jpg`), which is what the authored frontage in `js/streets/manook.js` was checked against |

## Tests

```sh
node --test tests/*.test.cjs tests/*.test.mjs tests/tools/*.test.mjs   # 244 pass, 0 fail
```

The upstream suite pinned Manhattan data — 37,353 buildings, the Empire State's coordinates, One World Trade Center on
Vesey Street, a subway. Those now pin **Gubat's**: 4,508 footprints, heights only 6/10/13 m, no courtyards, every
footprint inside the land ring and the four resident-confirmed anchors surrounded by the town; a teleport table that
lands on real Gubat streets; tree candidates that are all on the land. One suite that ran the frozen Manhattan pipeline
was deleted rather than kept red.

## Known rough edges

- **The player still drives a yellow New York cab** (roof sign and all), and the bus and helicopter liveries are still
  New York art. The traffic fleet is meant to become **tricycles, motorcycles and a few cars at 7:2:1**, with fewer
  vehicles overall — a small town does not need 200 cars.
- `js/street-details.js` still carries the **Central Park** tree sections (the Mall rows and the woodland scatter keyed
  to "the Ramble" and "North Woods"). They are gated on `cpClear`, which Gubat's inverted `CENTRAL_PARK_BOUNDS` leaves
  empty, so they never run — about 120 lines of dead code.
- `js/city-config.js` still exports the Manhattan-named, empty stubs (`NJ_SHORELINE_POLYGON`, `BROOKLYN_POLYGONS`,
  `AVENUES`, `STREETS`…) that `nyc-map.js`, `road-network.js`, `street-details.js` and `buildings.js` loop over.
  Nothing is drawn or built from them.
- `js/gubat-geodata.js` calls the Gubat land ring **`manhattan`**, and `city-config.js` re-exports it as
  `MANHATTAN_COASTLINE` (and Gubat's landmarks as `NYC_LANDMARKS`). The key is generated, so renaming it means
  regenerating the geodata and its readers together.
- The **audio** is still New York-shaped: the engine voices, horns and rumble beds came with upstream.
- **The town itself is flat.** It sits on a level plate at y = 0 by design (see *Terrain* above); the hills and the horizon around it are real. The hills between road corridors are softer than the DEM's until the roads follow the terrain.
- The world **west of the highway** has no data — the streets and the ground simply end. The land ring closes past
  everything the town uses, so nothing floats, but there is nothing to see out there.
