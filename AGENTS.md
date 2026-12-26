# AGENTS.md — gubat-interactive-map-proj

An interactive 3D map of **Gubat, Sorsogon**, after [`mrdoob/slop-newyork`](https://github.com/mrdoob/slop-newyork) (MIT) — three.js WebGPU + TSL. Explore on foot, by car, by bicycle, or by helicopter; open the street atlas with `M`.

Parent workspace instructions: [`../../AGENTS.md`](../../AGENTS.md). Product state: [`contexts/features.md`](contexts/features.md). `PORTING.md` is upstream's Manhattan guide, kept as history — not a description of this repo.

## Interface

The HUD is the town's own sign language rather than a game layer: one family (**Archivo**, variable — condensed for the street blades, tabular figures for the readouts), **street-sign blue** (`#0b4ea2`) for whatever is active, **fiesta-sun gold** (`#ffc41c`) for the one live mark (the GPS route, the loader, the player), and metric readouts (**km/h**, **metres**). Design tokens and the shape/depth/motion scales live at the top of `css/style.css`; the same family is used for the 3D signage canvases (`js/gubat-landmarks.js`, `js/street-details.js`, `js/tsl-materials.js`, `js/controllers.js` — the webfont is awaited in `js/main.js` before the first canvas is drawn), and for the map's own labels (`js/nyc-map.js` `FONT`, palette in step with the CSS). Measured at midday over the brightest street, every text pair is WCAG AA or better (weakest 5.27:1).

## Status

**M3 — Manhattan stripped, Gubat in place.** `js/gubat-geodata.js` and `js/tree-geodata.js` (both from `tools/build-gubat.mjs`) carry the coastline, roads, road graph, blocks, water and street trees; `js/city-config.js` and `js/city-grid.js` are Gubat's; the land is ground with asphalt road ribbons, kerbside trees and the fishponds drawn; the traffic drives the real street graph; map, teleports, cameras and signage name Gubat and its neighbours. The surrounding-boroughs, modelled-landmark, subway and Manhattan-geodata modules have been deleted. `qa/` holds the OSM overlay sheet used to check the port against the real place. Beyond the streets, Gubat is a **green town** — the canopy field in `js/forest.js` drives a land-wide tree scatter (`js/land-trees.js`, ~87,500 trees) and paints the same woods into the ground material. **Sidewalks are a 3 m terracotta-paver band** on a kerb ring (`SIDEWALK_WIDTH = 3.0`, `onSidewalkBand()`), and `fitBuildingsOffRoads()` moves then clips surveyed footprints to keep 3.3 m off the kerb on a block (1.5 m off-block) — 356 moved, 840 trimmed, 144 dropped. **Manook Street is authored from the street** (`js/streets/manook.js`, 2026-12-26): the continuous high-street frontage — shop-houses with real signboards and awnings, the public-market frontage and its stalls, the Caltex station, the construction site, yard walls and gates, trees and bougainvillea, poles with cable bundles and transformers, parked tricycles and motorcycles — merged into eight vertex-coloured meshes plus one sign-atlas mesh, its sides checked against 2024 street-level imagery. Rotated kit gets oriented colliders and every kerbside run is split around the cross streets (`js/streets/junctions.js`), so nothing blocks sidewalk it does not occupy. One module per authored street lives in `js/streets/`. The survey's buildings within 130 m of Manook and ≤16 m tall wear the `createTropicalBuildingMaterial` buckets (painted concrete + corrugated iron) instead of the Manhattan set, and two-lane roads carry white edge lines.

| Parameter | Value |
|---|---|
| Bbox (S,W,N,E) | `12.905,124.115,12.935,124.150` — centred on the poblacion, east edge captures Gubat Bay shoreline |
| Origin | `12.920000, 124.124500` — town centre (not the bbox centre, which sits in the bay) |
| Bearing | `0` (no dominant street grid) |
| Default year | `1960` (masonry facades; OSM PH has almost no `start_date`) |
| Land ring | coast south→north + an inland closure at `x = −5600`; every M1 building & water body must stay inside (the generator checks) |

## Deploy

GitHub Pages, straight from the repo root: branch `main`, folder `/ (root)`, with `.nojekyll` in the root so nothing is
processed. The app is plain files with relative URLs and no build step; it is verified from a subpath (all ~112 relative
imports resolve with exact case — macOS would hide a case mismatch that Linux would not). `sources/` is gitignored and
never read by the app, dev keys live in `~/.config/`, and `private/` sits outside the repo.

## Layout

| Path | Purpose |
|---|---|
| `index.html` | Shell, import map (three.js r188dev pinned from jsDelivr), HUD, overlays |
| `js/main.js` | Setup and frame loop |
| `js/building-geodata.js` + `.bin.gz` | **Generated** — **4,508** buildings from satellite-derived footprints (Microsoft + Google Open Buildings), via `tools/build-buildings-sat.mjs`. OpenStreetMap footprints are the fallback (`tools/build-osm.mjs`) |
| `js/gubat-geodata.js` | **Generated** — Gubat coastline, roads, road graph, blocks, water, landmarks, via `tools/build-gubat.mjs` |
| `js/terrain-geodata.js` + `.bin.gz` | **Generated** — SRTM 30 m heights: a 40 m grid over the world and a 400 m one out to 30 km (the horizon), via `tools/build-terrain.mjs` |
| `js/terrain.js` | Builds the ground from it: the inland hills over the flat plate, and the far ridges + Mount Bulusan on the horizon |
| `js/tree-geodata.js` | **Generated** — Gubat street-tree candidates, via `tools/build-gubat.mjs` |
| `js/forest.js` | Where the canopy is — one field read by both the tree scatter and the ground material, so a grove looks like a grove from the air and from the street |
| `js/land-trees.js` | The land scatter: trees over the fields, the hills and the gaps between the houses, on a jittered grid whose spacing follows the caller |
| `js/city-config.js` | Gubat spatial config: shoreline scanline, roads, blocks, districts, teleports, labels |
| `js/city-grid.js` | Builds the bay, the sand beachfront, ground, road ribbons, water, sidewalk islands and the town park |
| `js/gubat-anchors.js` | **Plain data** — the town's own landmarks (parish church at Gelo's coordinates, municipal hall, public market, district hospital, transport terminal, barangay halls, the schools OSM lacks), the high-school lot override, and the street centrelines (`MANOOK`, `BONIFACIO`) with the `makeStreetFrame` helpers the street kits and the facade picker share |
| `js/gubat-landmarks.js` | Builds them: the school kit (classroom blocks with covered walkways, a covered court, gate + name board, flagpole, frontage fence), the church, the civic buildings; `lotOnBlock()` fits each site's lot to a kerb-free box on the island it stands on; exports `KIT_LOTS` so buildings.js reserves those lots |
| `js/streets/` | **One module per authored street.** Each street module exports a `build<Street>(scene)` that adds its geometry and returns `{ group, colliders }` (and optionally a `paint<Street>Markings(builder, height)` for road paint); `main.js` wires the call, the colliders and the culling root. The shared machinery is `kit.js` (the meshes and the one sign atlas) and `frontage.js` (the shop-house / house / wall / pole / tricycle builders, split around cross streets and colliding with oriented boxes); the centreline comes from `js/gubat-anchors.js` so the kit and the facade picker share one frame |
| `js/streets/manook.js` | **Manook Street — the high street.** The public-market frontage and its stalls, the Caltex station, the construction site, the commercial rows, yard walls, poles with cable bundles, parked tricycles. Sides checked against 2024 Street View panos |
| `js/streets/bonifacio.js` | **Bonifacio Street — the long street west of Manook.** Low weathered walls, plank fences and steel gates with the vegetation growing over everything: the district hospital compound opposite Norens Pharmacy and Farmacia Glordan, two churches, the Manook barangay hall, Cota Na Daco's hall and the elementary school, Gubat National High School's long blue perimeter wall on the west bank by Dote Lane, then residential Paradijon. Sides checked against 72 captured panos (18 points × 4 headings) |
| `js/streets/kit.js` | The mesh primitives: one vertex-coloured bucket per material plus a single canvas sign atlas, so a few hundred authored pieces draw as a handful of meshes |
| `js/streets/frontage.js` | The `add<Thing>` builders a layout calls, bound to one street's frame and laterals — every kerbside measurement is derived from the street's own roadway, so a 9 m street keeps its poles, parked tricycles and stall rows 1.5 m nearer the centreline than a 12 m one. Rotated pieces get the engine's oriented collider (`obb`), gates are clamped to the run they belong to, and `addHedge()` lays a run of overgrown foliage along the kerb |
| `js/streets/junctions.js` | `frontageSpans()` — splits a kerbside run around the cross streets its street declares. Dependency-free, so `tests/streets.test.mjs` tests it directly |
| `js/*.js` (rest) | Generic engine modules — upstream, edited only where a Gubat patch needed it (`contexts/features.md` lists every change) |
| `qa/` | The OSM overlay QA sheet (`tools/qa-osm-overlay.mjs`) — our geometry on the real map |
| `tools/build-osm.mjs` | OSM → buildings (any bbox) — the fallback where the satellite sets are not at hand. Node 18+, no deps |
| `tools/build-buildings-sat.mjs` | Satellite-derived footprints → `js/building-geodata.js` + `.bin.gz` (Microsoft CSV with confidence, Google GeoJSONL, optional merge, land filter). Reads the gitignored `sources/` |
| `tools/build-gubat.mjs` | OSM → `js/gubat-geodata.js` + `js/tree-geodata.js` (coast, roads, graph, blocks, water, trees) |
| `tools/build-terrain.mjs` | SRTM HGT tiles (AWS Open Data, no key, cached in `sources/terrain/`) → `js/terrain-geodata.js` + `.bin.gz` |
| `tools/make-icons.mjs` | Redraws `favicon.ico` + `apple-touch-icon.png` from the HUD's marker (Playwright; the icons are committed) |
| `tools/qa-osm-overlay.mjs` | Our geometry drawn over the OpenStreetMap raster, for eyeballing against the place (see `qa/README.md`) |
| `tools/qa-google-sat.mjs`, `tools/qa-places.mjs` | Google-satellite and Places reference sheets into the workspace's `private/gubat-refs/` — dev tools, never deployed |
| `tools/qa-road-diff.mjs` | Diffs our roads against the Microsoft ML Road Detections (ODbL) for the same box: prints where the imagery shows a street we have none within 20 m of, and writes `qa/road-gaps-world.json` for the overlay |
| `tools/ref-streetview.mjs` | **One-off reference pass**: fetches street-level images (Google Street View or Mapillary) for the places we model, into the workspace's `private/gubat-refs/`. Dev tool; keys live in `~/.config/gubat-interactive-map-proj/` (the old `slop-gubat/` folder still works), never in this repo. **Its Google path no longer works** — the key answers `REQUEST_DENIED`, Street View Static is not activated on the project — so use `tools/ref-streetview-browser.mjs` below |
| `tools/ref-streetview-browser.mjs` | **The reference pass that works.** Drives a real Chromium at Google's own Maps URLs deep link (`map_action=pano`, no key, no scraping) and screenshots the pano canvas alone for any street with a centreline in `js/gubat-anchors.js`, writing `private/gubat-refs/<street>/` (4 headings every ~85 m + a manifest). Dev tool: images are © Google, reference use only, never committed and never geometry-derived |
| `tools/data/gubat-osm.json` | Cached Overpass response for the OSM buildings fallback (`--input`) |
| `tools/data/gubat-osm-m2.json` | Cached Overpass response for the roads, coast, water and amenities |
| `css/style.css` | The HUD design system and every component style: tokens, glass panels, the street blade, the atlas |
| `sources/` | **gitignored, never deployed** — the downloaded ~2.7 GiB coverage and road datasets (Microsoft `33b_buildings.csv.gz` + `Southeastern_Asia.zip`, Google `philippines.geojsonl.zip`) |
| `tools/geo-*.mjs`, `tools/build-geodata.mjs` | Manhattan geodata pipeline — reference only; `geo-base.mjs` is a live dependency of `build-gubat.mjs`. Its `tools/data/*` caches are **gitignored** (re-downloadable, never read by this port) |
| `tests/` | The suite, green: `node --test tests/*.test.cjs tests/*.test.mjs tests/tools/*.test.mjs` (253 pass). Gubat's data is pinned (4,508 footprints, heights 6/10/13 m, all inside the land ring), not Manhattan's |
| `SITE-DETAILS.md` | The deep end for humans: the data tables, the interface system, regenerating, QA, known rough edges (the README stays a README) |
| `media/` | The README's screenshots (WebP) |
| `favicon.ico`, `apple-touch-icon.png` | The site icons — the HUD's street-blade marker, drawn by `tools/make-icons.mjs` (needs Playwright) |

## Commands

```sh
python3 -m http.server 8000      # serve locally — no build step, no npm install

# regenerate the buildings from the satellite-derived footprints (offline; sources/ is gitignored)
node tools/build-buildings-sat.mjs --source sources/33b_buildings.csv.gz --conf 0.75 \
  --merge sources/philippines.geojsonl.zip

# regenerate the geography and street trees (offline)
node tools/build-gubat.mjs

# regenerate the terrain (downloads the SRTM squares once, caches them in sources/terrain/)
node tools/build-terrain.mjs

# check the port against the real place (writes qa/osm-overlay.html)
node tools/qa-osm-overlay.mjs [zoom] [minX minZ maxX maxZ]

# re-download from Overpass (slow/flaky; saves to tools/data/)
node tools/build-osm.mjs --bbox 12.905,124.115,12.935,124.150 \
  --origin 12.920,124.1245 --default-year 1960 \
  --save tools/data/gubat-osm.json
```

Needs a **WebGPU** browser: Chrome/Edge 113+ desktop, **Chrome 121+ on Android**, **Safari 26+** on iOS/iPadOS/macOS. Touch is a first-class layout (joystick, tap-to-teleport, pinch-zoom), verified at 390×844, 360 px and landscape.

## Rules

- **Never hand-edit generated files** — `js/*-geodata.js`, `*.bin.gz`. Regenerate them (`tools/build-buildings-sat.mjs` for buildings, `tools/build-gubat.mjs` for geography + trees).
- **Attribution is required.** `© OpenStreetMap contributors, ODbL 1.0`; the terrain is SRTM (NASA/NGA, public domain — *SRTM data courtesy of the U.S. Geological Survey*); the building footprints are Microsoft (CDLA Permissive 2.0) and Google Open Buildings (CC BY-4.0 / ODbL). Keep them in `README.md`, in the generated headers, on screen (the minimap line and the atlas legend) and in the `qa/` sheet.
- **Keep upstream engine modules untouched** where possible. Every local change is listed in `contexts/features.md`.
- **No new dependencies, no build step** unless forced — record the reason in `contexts/features.md`.
- **Right-hand traffic** — same as upstream, no lane change needed for PH.
- **Don't run git** — commits and history are Gelo's.
- Keep `README.md`, `SITE-DETAILS.md`, this file, and `contexts/features.md` in sync with the state. The README stays short and human; detail goes to `SITE-DETAILS.md` or `contexts/features.md`.
