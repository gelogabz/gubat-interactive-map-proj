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
| Blocks | **72** raised sidewalk islands (land cleared of roadways and water, kept clear of the shore) |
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
| `node tools/ref-streetview.mjs` | Street-level reference images. **Neither source currently covers Gubat** — Mapillary has no imagery of the town and Google's Street View Static API is not in the demo key's supported set, so this needs Billing or Gelo's own photographs |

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
- The world **west of the highway** has no data — the streets and the ground simply end. The land ring closes past
  everything the town uses, so nothing floats, but there is nothing to see out there.
