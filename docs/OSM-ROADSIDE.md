# Roadside land use, water and buildings from open map data (Hope drive)

Status: **pipeline built and tested; OpenStreetMap data not yet fetched.** The cloud session
that wrote this could not reach any OpenStreetMap server (the Overpass API and Geofabrik
were refused by its network). The fetch runs on a machine that can reach Overpass. Until it
does, the only roadside data in the game is the NRCan building footprints of West Vancouver
(below), and the planting stays the modelled stretches of
[ROADSIDE-VEGETATION.md](ROADSIDE-VEGETATION.md).

What it changes beside the road, from km 0 to the Hope finish:

| Feature | Source | In the game |
| --- | --- | --- |
| Kind of planting per 100 m and side | OSM `landuse`, `natural`, `leisure` areas | Forest, farmland, residential, commercial/industrial, parks and grass, scrub, wetland or water choose the vegetation profile; unmapped stretches keep the modelled profile. |
| Water beside the road | OSM water areas (`natural=water`, `waterway=riverbank`, reservoirs) | No tree stands in mapped water, every 10 m of chainage, 5 m across, out to 260 m each side. Water surfaces themselves are still only drawn under bridges and for the canyon rivers. |
| Buildings | OSM `building=*` footprints within 240 m; NRCan LiDAR-extracted footprints in West Vancouver | Drawn as walls and a flat roof at the mapped height, solid to the car, never on the road, verge, an interchange or beside a bridge deck. Trees keep 2.5 m from walls. |
| Fuel stations, motorway junctions | OSM `amenity=fuel`, `highway=motorway_junction` | Listed in the report for review against `tools/fuel` and `tools/corridor`. Not moved automatically. |

Satellite imagery is not used by this pipeline. No tile, traced edge or derived
geometry from any imagery service enters the game, and no Google data is used (DECISIONS.md).

## Files

| File | Role |
| --- | --- |
| `tools/osm/hope-highway-1-roadside.json` | Configuration (schema `tcr-osm-roadside-config/1`): query corridor, sampling, tag classes and their priority, the vegetation profile each class picks per region, building heights by type, extra building sources. |
| `scripts/osm/fetch-roadside.mjs` | `npm run osm:fetch`: one Overpass query per 6 km of route, `around` the route polyline with a 450 m radius, `out geom`. Saves each untouched answer gzipped with the query, endpoint, time and the OSM database timestamp. Skips chunks already saved; one request at a time with an 8 s pause; retries 429/502/503/504 with back-off. |
| `assets/geodata/osm-roadside/hope-highway-1/raw/chunk-NNN.json.gz` | The saved Overpass answers (ODbL). Not served to the browser. |
| `scripts/osm/build-roadside.mjs` | `npm run osm:build` compiles; `npm run osm:check` fails if anything is out of date (the test suite runs the same check). |
| `src/world/generated/hope-highway-1-osm-roadside.ts` | Generated: planting overrides, the roadside file's URL, hash and size, attribution. Do not edit. |
| `assets/geodata/hope-drive/world/osm-roadside/hope-highway-1-<hash>.json` | Generated roadside file, served at `/world/osm-roadside/`: water rows and building footprints (WGS 84, 7 decimals), with its sources. Loaded once per drive and checked by SHA-256 and size. |
| `assets/geodata/osm-roadside/hope-highway-1/report.json` | Counts per class, height sources, raw chunk hashes, and the fuel stations and junctions found. |
| `assets/geodata/town-buildings/west-vancouver-source.geojson.gz` | NRCan footprints of West Vancouver, NAD83(CSRS) (already in the repository). The compiler converts them to WGS 84 with PROJ's `NAD83(CSRS) to WGS 84 (2)` operation (EPSG:1946, 1 m stated accuracy, the operation the road export uses), implemented in `scripts/osm/roadside-common.mjs` and checked against pyproj to under 0.1 mm. |
| `src/world/osm-roadside.ts` | Runtime types, file checks and lookups (water by chainage and lateral offset, buildings by chainage). |
| `src/world/roadside-buildings.ts` | Placement rules, wall and roof meshes, the tree exclusion test. |
| `tests/osm-roadside.test.ts` | Compiler on a synthetic Overpass answer placed against the real route, runtime checks, overrides, building geometry and tree exclusion. |
| `tests/building-clearance.test.ts` | Opt-in scan (`TCR_BUILDING_CLEARANCE=0-16000`): streams the real tiles and checks every wall foot, with a 2 m ring, against road, shoulder and structure surfaces. |

## Fetching and building (on a machine that can reach Overpass)

```sh
npm run osm:fetch        # about 29 queries, roughly 5 to 10 minutes with pauses
npm run osm:build        # writes the module, the roadside file and the report (Node only)
npm run vegetation:check # profiles named by the overrides must exist
npm test
```

The roadside file is generated, so `npm run osm:build` also recreates it after a checkout
that lacks it (for example when the code arrives as a patch without the data file).
`npm run osm:fetch -- --from 3 --to 5 --force` refetches chunks 3 to 5. Commit the raw
chunks with the generated files so the build stays reproducible. Overpass asks for fair use:
the script never runs requests in parallel.

## How land use becomes planting

For each 100 m cell and side, 5 rows (every 20 m) of 16 samples (every 10 m from 22 m
right or 40 m left of the carriageway edge, out to 150 m further) are tested against the
mapped areas. Where areas overlap, the class earliest in `priority` wins (water, wetland,
built, residential, farmland, grass, scrub, forest). The cell takes the class with most
samples if at least 40% of samples are mapped, otherwise it keeps the modelled stretch.
Water must cover half the samples to clear a whole side; smaller water is handled by the
water rows. Single-cell flickers between two equal neighbours are smoothed. Each region of
the config maps classes to the existing profiles, plus four profiles added for this:
`built-up-belt`, `paved-lots`, `open-grass` and `open-water` (modelled densities).

Multipolygon relations are tested by the even-odd rule over all member ways, so holes and
islands need no ring assembly. Big areas are indexed by 0.0005° latitude strips.

## Buildings

- Height: `height` tag, else `building:levels` × 3.1 m + 1.2 m, else a modelled height by
  `building` type (house 7 m, apartments 13 m, warehouse 9.5 m...), else 6 m (3.2 m under
  45 m²). NRCan footprints use the source's LiDAR `heightmax`, clamped to 2.5–60 m; NRCan
  warns that extrema can include chimneys and branches.
- Where NRCan footprints are preferred (West Vancouver), an OSM building whose centroid
  lies inside one is the same building and is left out.
- Kept when the centroid is 16–240 m from the centreline and the area is 12–40,000 m².
- In the game: walls from 0.5 m under the lowest corner to the building's height above it
  (at least 2.5 m above the highest corner); dropped on missing ground, more than 9 m of
  relief under the footprint, within the verge edge + 4 m, inside an interchange area
  (+8 m) or within 30 m of a bridge deck's verge. Flat roofs, one wall and one roof colour
  (modelled).
- Collision: the wall and roof surfaces go to the physics world like barriers.
- Cost (Node, 21 December 2026, tiles 00 to 06): placing a tile's 177 to 587 buildings takes
  7 to 20 ms. Buildings whose nearest wall is over 120 m from the centreline skip the
  per-point road and deck tests (only the interchange test still runs on them), which cut
  this from 18 to 60 ms with the same buildings placed. The installer yields to the frame
  between buildings and trees. Their wall and roof colliders add 3 to 9 ms to a tile's
  atomic install. Trees on those tiles take about 16 to 25 ms, against 11 to 14 ms before.

Result on 21 December 2026 with only the NRCan source: 2,317 footprints in the file,
about 2,230 drawn on the first 8 tiles (km 0 to about 14), and the clearance scan found no
wall within 2 m of road, shoulder or structure surfaces.

## Licences and attribution

- OpenStreetMap: © OpenStreetMap contributors, Open Database License (ODbL) 1.0. The roadside
  file is a derived database and is offered under the ODbL; the raw answers it is built from
  are kept in the repository. The in-game credits show the attribution from the generated
  module.
- NRCan footprints: Contains information licensed under the Open Government Licence – Canada.

## Known limits

- No OpenStreetMap data has been fetched yet; see the status line.
- OSM coverage varies. Unmapped land keeps the modelled planting; mapped land use is as
  current as the OSM database timestamp recorded per chunk.
- Sea and inlet shores are mapped in OSM as coastlines, which this pipeline does not read.
  The Howe Sound plane and the water under bridges are unchanged.
- Buildings are boxes of their footprint with flat roofs and plain walls: no roof pitch,
  windows, doors or facade colour. Heights from type are modelled.
- Fuel stations and junction positions are reported, not applied.
- Only the Hope drive reads this. The Highway 1 stages beyond Hope do not.
