# qa — the OSM overlay sheet

**`osm-overlay.png`** is the check sheet: the real OpenStreetMap raster of Gubat with **our** geometry drawn on top.

| Colour | What it is |
|---|---|
| red | every road in our data (`js/city-config.js` `ROADS` — the same polylines `js/gubat-geodata.js` carries) |
| cyan outline | our sidewalk blocks, and the fishponds / ponds we draw as water |
| amber outline | our landmarks (schools, hospital, park, cemeteries) |
| faint grey | the building footprints the app renders (satellite-derived, from `tools/build-buildings-sat.mjs` — it writes `qa/buildings-world.json` for this sheet); the ones on a road are pulled back at load |

Those grey footprints are **not** OpenStreetMap data: they are the satellite-derived set the app draws, so the sheet carries
its credits too — **Microsoft Global ML Building Footprints** (`microsoft/IdMyPhBuildingFootprints`), CDLA Permissive
2.0, merged with **Google Open Buildings v3** (`sites.research.google/open-buildings`), CC BY-4.0 or ODbL 1.0. The OSM
raster and our streets, blocks, water and landmarks are © OpenStreetMap contributors, ODbL 1.0. Keep both in frame when
you screenshot the sheet.
| the raster underneath | OpenStreetMap itself, tile.openstreetmap.org, zoom 16 |

The point is that a red line must sit **on** a street in the raster. Where a red line crosses a field, a fishpond or the
sea — or where a street in the raster has no red on it — that is a defect on our side. (Every vertex of every road has
been checked against the OSM ways: 0 of 816 are more than 10 m off the source line, so a missing or displaced street
means the *OSM data* is missing it, not our generator.)

## Regenerate

```sh
node tools/qa-osm-overlay.mjs                 # the town: zoom 16, box -1250,-1950 .. 1250,1950
node tools/qa-osm-overlay.mjs 17              # finer
node tools/qa-osm-overlay.mjs 17 -350 -1780 500 -1050   # zoom, then a box: minX minZ maxX maxZ (world m)
```

Then screenshot it (any browser; keep the attribution in frame):

```sh
# with Playwright, as the port's own checks do
node -e "…" # see the commands in AGENTS.md
```

Tiles are fetched from `tile.openstreetmap.org` on load — one-off, light use, with attribution in the corner
(© OpenStreetMap contributors, ODbL). Do not bulk-download tiles.
