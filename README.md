# Gubat Interactive Map

A 3D interactive map of **Gubat, Sorsogon**, built on [Slop New York](https://github.com/mrdoob/slop-newyork) (three.js, WebGPURenderer, TSL) by mrdoob. Walk, drive, cycle, or fly, and open the street atlas ([M]). After Slop New York — not part of the `slop-*` series.

**Status: M3 — the Manhattan leftovers are gone.** Buildings (**4,508** satellite-derived footprints), streets, blocks, sidewalks, coastline, a sand beachfront along Gubat Bay, fishponds, kerbside trees, and **Gubat's own public buildings** — the parish church at the park, the municipal hall, the public market, the transport terminal, a barangay hall, and the school kit (classroom blocks with covered walkways, covered courts, gates with painted name boards, flagpoles, frontage fences) on every school lot, each lot fitted to kerb-free ground on the island it stands on. Streets, coastline and water come from OpenStreetMap; buildings that OSM drew over a street are pulled back off it — or dropped when they are drawn clean across one — and the traffic drives the real street graph; the land is ground with asphalt roads rather than a paved island; the map, teleports, cameras and signage name Gubat and its neighbours. The surrounding-boroughs, modelled-landmark, subway and Manhattan-geodata modules have been deleted.

## Run

No build step, no install. Serve the folder and open in **Chrome, Edge, or Safari 26** (needs WebGPU):

```sh
python3 -m http.server 8000   # then http://localhost:8000
```

## Deploy (GitHub Pages)

The app is plain files with **relative** URLs and no build step, so GitHub Pages can serve the folder as-is:

1. Push this folder as the repository root (branch `main`).
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder **`/ (root)`**.
3. It lands at **`https://gelogabz.github.io/gubat-interactive-map-proj/`** (the URL is the repo name — `.nojekyll` in
   the root keeps Jekyll from processing anything, which is all the config Pages needs).

Verified by serving the app from a **subpath** (`/gubat-interactive-map-proj/`, the way a project repo is served): it boots,
renders and fetches its data with no failed requests, and every one of the ~112 relative imports resolves with exact
case — the classic Pages trap, since macOS would hide a case mismatch that Linux would not. WebGPU needs a secure
context, which Pages is.

Not published, on purpose: `sources/` (the ~2.7 GiB downloads — it is gitignored, and the app never reads it), the dev
keys (they live in `~/.config/`, never in the repo), and `private/` (outside this folder). The three.js build and the
web font are fetched from jsDelivr and Google Fonts at runtime, so the page needs the network on first load.

## Interface

The HUD is built to read like the town's own signage rather than a game overlay: one typeface throughout
(**Archivo**, variable — condensed for the street blades, tabular figures for the readouts), **street-sign blue**
(`#0b4ea2`) for whatever is active, **fiesta-sun gold** (`#ffc41c`) for the one live mark (the GPS route, the loader,
the player), and metric readouts — **km/h** and **metres**. The same face is used for the 3D street blades, shop signs
and name boards, so the interface and the world agree. Tokens, the radius/depth/motion scales and every component style
live at the top of `css/style.css`; measured at midday over the brightest street, every text pair meets WCAG AA
(weakest 5.27:1). `M` opens the **Gubat Street Atlas** — searchable, with landmark pins and click-to-teleport.

## Gubat data

| | |
|---|---|
| Bbox | `12.905,124.115,12.935,124.150` (S,W,N,E) |
| Origin | `12.920000, 124.124500` — town centre, `x` east, `z` south, bearing `0` |
| Buildings | **4,508**, from satellite-derived footprints: Microsoft Global ML Building Footprints (IdMyPh tile, confidence ≥ 0.75) merged with the ones Google Open Buildings v3 found that Microsoft missed. Roof heights are not in the data, so they follow the footprint (6 / 10 / 13 m) |
| Trees | 3,446 street-tree candidates along the named roads (OSM has no `natural=tree` nodes); `tree-placements.js` keeps the ones that land on a sidewalk |
| Streets | 163 OSM ways → 108 road polylines (named streets kept whole; unnamed lanes kept per way), 30 names |
| Road graph | 253 junction nodes, 331 links — the drivable network the AI traffic circulates on |
| Coast | 3 `natural=coastline` ways chained south→north, closed inland at x = −5600 → the land ring (266 pts) |
| Blocks | 72 raised sidewalk islands (land cleared of roadways and water, kept clear of the shore) |
| Water | 144 fishponds, ponds and the river drawn on the land |

Regenerate the buildings (satellite footprints, offline — needs the downloaded datasets in `sources/` (Microsoft ML footprints, Google Open Buildings, Microsoft road detections — ~2.7 GiB, three files), which is
gitignored and never deployed):

```sh
node tools/build-buildings-sat.mjs --source sources/33b_buildings.csv.gz --conf 0.75 \
  --merge sources/philippines.geojsonl.zip
```

Buildings from OpenStreetMap instead (sparser and rougher in the Philippines — the fallback if the satellite sets are
not at hand):

```sh
node tools/build-osm.mjs --bbox 12.905,124.115,12.935,124.150 \
  --origin 12.920,124.1245 --default-year 1960 \
  --input tools/data/gubat-osm.json
```

Regenerate M2/M3 geography (offline, from `tools/data/gubat-osm-m2.json`):

```sh
node tools/build-gubat.mjs     # writes js/gubat-geodata.js + js/tree-geodata.js; checks every M1 building is on the land
```

Check the port against the real place — our roads drawn over the OpenStreetMap raster:

```sh
node tools/qa-osm-overlay.mjs  # writes qa/osm-overlay.html (see qa/README.md)
```

## Credits and licenses

- **Code:** [Slop New York](https://github.com/mrdoob/slop-newyork) by mrdoob, MIT License — see `LICENSE`.
- **Geographic data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0 — coastline, streets, blocks, water, landmarks, street trees (via `tools/build-gubat.mjs`) and the OpenStreetMap building fallback (via `tools/build-osm.mjs`); source snapshot recorded in the generated headers. The QA sheets — and the street map in the app — use tiles from `tile.openstreetmap.org`, same licence; the sheets that draw satellite-derived footprints also carry the two building credits below.
- **Building footprints:** **Microsoft Global ML Building Footprints** ([microsoft/IdMyPhBuildingFootprints](https://github.com/microsoft/IdMyPhBuildingFootprints)), CDLA Permissive 2.0; and **Google Open Buildings v3** ([sites.research.google/open-buildings](https://sites.research.google/open-buildings/)), CC BY-4.0 or ODbL 1.0 — both credited in `js/building-geodata.js`.
- `js/nyc-geodata.js` (upstream Manhattan geography) has been **deleted**, along with the surrounding-boroughs, modelled-landmark and subway modules. The upstream porting guide `PORTING.md` is kept as history: it describes Manhattan, not this port.

## Porting notes

`PORTING.md` is upstream's guide to the Manhattan original, kept as history rather than as a description of this repo. This port's state lives in `AGENTS.md` and `contexts/features.md`.
