# Gubat Interactive Map

An interactive 3D map of **Gubat, Sorsogon** — walk, drive, cycle or fly through the town, then open the street atlas
with <kbd>M</kbd>. Streets, coastline, blocks and water come from OpenStreetMap; the buildings from satellite-derived
footprints; Gubat's own landmarks sit where the town knows them.

Although the building assets are still nowhere near accurate, the streets are. I am hoping that, with more time & effort to work on this, I'll be able to recreate a 1:1 map of Gubat.

![The town from the air at golden hour, the bay on the right](media/aerial.webp)

Built after [Slop New York](https://github.com/mrdoob/slop-newyork) by mrdoob (three.js, WebGPU + TSL) — this port is
Gubat's own, not part of a `slop-*` series. Plain HTML and ES modules: **no build step, no install, no dependencies to
add**.

## Run it

```sh
python3 -m http.server 8000     # then open http://localhost:8000
```

Any static server will do — every URL is relative, and the data is fetched from the same folder.

**It needs a WebGPU browser:** Chrome or Edge 113+ on desktop, **Chrome 121+ on Android**, **Safari 26+ on iPhone,
iPad and Mac**. Firefox has it on Windows and Apple-silicon Macs only. Without WebGPU the page says so instead of
failing silently.

## Deploy it (GitHub Pages)

1. Push this folder as the repository root, branch `main`.
2. **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder **`/ (root)`**.
3. It lands at `https://<user>.github.io/<repo>/`. `.nojekyll` in the root is all the configuration it needs.

Verified by serving the app from a subpath, the way a project repo is served: it boots, renders and fetches its data
with no failed requests, and every relative import resolves with exact case (macOS hides a case mismatch that Linux
would not). Nothing secret is in the repo — the dev keys live in `~/.config/`, and the 2.7 GiB of source datasets in
`sources/` is gitignored and never read by the app.

## What's in it

- **The real town** — Gubat's coastline, 108 road polylines, 72 sidewalk blocks and 144 water bodies from
  OpenStreetMap, drawn as ground, asphalt road ribbons, terracotta-paver sidewalks and a sand beachfront along the bay.
- **Real terrain** — the ground is not a plane: the inland hills rise 30–100 m out of the coastal shelf, and the horizon
  carries the ridge and **Mount Bulusan** (1,491 m, 17 km south-west) as the dark silhouette you see from the beach,
  from SRTM 30 m.
- **4,508 buildings** from satellite-derived footprints (Microsoft Global ML + Google Open Buildings); the ones that
  reach a sidewalk are moved back or trimmed so every block keeps its 3 m paver sidewalk clear.
- **Gubat's own public buildings** — the parish church beside Christ The King Park, the municipal hall, the public
  market, the transport terminal, a barangay hall, and a school kit (classroom blocks, covered walkways, a covered
  court, gates with painted name boards) on every school lot.
- **A living street** — AI traffic on the real road graph, pedestrians with routes and signals, shop signage carrying
  the town's own names, and day/night lighting.
- **A green town** — Gubat is mostly canopy from the air, so the fields, the hills and the gaps between the houses are
  planted too: ~87,500 trees on the land and 474 kerbside, with the woods painted into the ground itself.
- **Four ways to travel** — on foot, by car, by bicycle, by helicopter — with 9 teleport spots and 14 cameras.
- **The Gubat Street Atlas** (<kbd>M</kbd>) — searchable, landmark pins, click-to-teleport and a route line.

| Street level                                                                     | The street atlas                                                            |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ![Driving down Quezon Street, HUD in the town's signage blue](media/street.webp) | ![The atlas: landmark pins, street names, the route line](media/atlas.webp) |

## Controls

|                                                     |                                                         |
| --------------------------------------------------- | ------------------------------------------------------- |
| <kbd>W</kbd> <kbd>S</kbd>                           | Walk / run, drive, pedal, pitch — depending on the mode |
| <kbd>A</kbd> <kbd>D</kbd>                           | Turn, steer, lean, yaw                                  |
| <kbd>Space</kbd>                                    | Jump (on foot), brake (cycling), ascend (flying)        |
| <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> | On foot · Car · Bicycle · Helicopter                    |
| <kbd>V</kbd> / <kbd>5</kbd>–<kbd>7</kbd>            | Cameras: chase, low angle, cockpit                      |
| <kbd>8</kbd> <kbd>9</kbd> <kbd>0</kbd>              | Scenic cameras                                          |
| <kbd>M</kbd>                                        | The street atlas (click anywhere on it to teleport)     |
| <kbd>B</kbd> <kbd>N</kbd> <kbd>H</kbd>              | Horn · sound · clean view (hide the HUD)                |
| Drag / scroll                                       | Orbit the camera · zoom                                 |

## On a phone

The layout is built for touch: a joystick bottom-left, the mode buttons bottom-centre, the atlas taking tap-to-teleport,
drag-to-pan and pinch-to-zoom, and 44 px targets throughout. Verified at 390×844 portrait, 360 px wide, and landscape
844×390 — no horizontal overflow, and the touch controls drive the player (the joystick is held down in the test and
the speed readout follows).

A phone still needs one of the WebGPU browsers above. The scene is the full desktop city — thousands of buildings,
traffic and pedestrians — so expect a phone to draw the same town at a lower frame rate, and to get warm doing it.

## Credits and licences

- **Code:** [Slop New York](https://github.com/mrdoob/slop-newyork) by mrdoob, MIT — see [`LICENSE`](LICENSE).
- **Map data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0 — coastline, streets,
  blocks, water, landmarks, street trees.
- **Terrain:** SRTM 1 arc-second (NASA/NGA, public domain) via Mapzen's Terrain Tiles on AWS Open Data — *SRTM data
  courtesy of the U.S. Geological Survey*.
- **Building footprints:** Microsoft Global ML Building Footprints (CDLA Permissive 2.0) and Google Open Buildings v3
  (CC BY-4.0 / ODbL 1.0).
- The same notices travel with the map on screen: a line under the minimap, and one in the atlas legend.

## Docs

| File                                           | What it holds                                                                                                               |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`SITE-DETAILS.md`](SITE-DETAILS.md)           | The deep end: the Gubat data tables, the interface design system, regenerating the data, the QA sheets, what is still rough |
| [`AGENTS.md`](AGENTS.md)                       | Working instructions and the current status                                                                                 |
| [`contexts/features.md`](contexts/features.md) | Product state — every feature, and every local change to the upstream engine                                                |
| [`PORTING.md`](PORTING.md)                     | Upstream's guide to the Manhattan original, kept as history                                                                 |
| [`qa/README.md`](qa/README.md)                 | The QA sheets: our geometry over the real map                                                                               |

**Status:** M3 — the Manhattan leftovers are gone, the town is Gubat's. The suite is green
(`node --test tests/*.test.cjs tests/*.test.mjs tests/tools/*.test.mjs`, 244 tests). Still New York's: the player's
yellow cab and the bus/helicopter liveries — the traffic fleet is meant to become tricycles, motorcycles and a few
cars at 7:2:1.
