# Roadside land use, water and buildings from open map data (Hope drive)

Status: **OpenStreetMap data fetched for all seven sections on 22 December 2026**, from
Horseshoe Bay to Banff (161 Overpass answers, database timestamps 21:31 to 23:21 UTC).
Buildings now stand along the whole race, and mapped land use picks the planting where it is
mapped; elsewhere the modelled stretches of [ROADSIDE-VEGETATION.md](ROADSIDE-VEGETATION.md)
still apply.

| Section | Queries | Buildings in the file | of which OpenStreetMap | 100 m cells with mapped land use |
| --- | --- | --- | --- | --- |
| Horseshoe Bay to Hope | 29 | 14,211 | 1,111 | 2,756 of 3,428 |
| Hope to Cache Creek | 33 | 2,042 | 165 | 2,480 of 3,858 |
| Cache Creek to Kamloops | 15 | 1,399 | 1,399 | 536 of 1,686 |
| Kamloops to Salmon Arm | 19 | 2,493 | 2,493 | 1,398 of 2,214 |
| Salmon Arm to Revelstoke | 17 | 542 | 542 | 1,619 of 1,974 |
| Revelstoke to Golden | 25 | 142 | 142 | 2,662 of 2,974 |
| Golden to Banff | 23 | 127 | 127 | 2,475 of 2,754 |
| **Total** | **161** | **20,956** | **5,979** | **13,926 of 18,888** |

The rest of the buildings are NRCan footprints. The clearance scans found no wall within 2 m
of road, shoulder or structure surfaces on the Hope drive (0 to 171.4 km, 13,173 buildings
drawn) or on the race route from 171 km to Banff.

What it changes beside the road, from km 0 to the Hope finish:

| Feature | Source | In the game |
| --- | --- | --- |
| Kind of planting per 100 m and side | OSM `landuse`, `natural`, `leisure` areas | Forest, farmland, residential, commercial/industrial, parks and grass, scrub, wetland or water choose the vegetation profile; unmapped stretches keep the modelled profile. |
| Water beside the road | OSM water areas (`natural=water`, `waterway=riverbank`, reservoirs) | No tree stands in mapped water, every 10 m of chainage, 5 m across, out to 260 m each side. Water surfaces themselves are still only drawn under bridges and for the canyon rivers. |
| Buildings | OSM `building=*` footprints within 240 m; NRCan automatically extracted footprints from West Vancouver to Hope and into the Fraser Canyon | Drawn as walls and a flat roof at the mapped height, solid to the car, never on the road, verge, an interchange, an overpass or its approach fill, a tunnel portal or beside a bridge deck. Trees keep 2.5 m from walls. |
| Fuel stations, motorway junctions | OSM `amenity=fuel`, `highway=motorway_junction` | Listed in the report for review against `tools/fuel` and `tools/corridor`. Not moved automatically. |

Satellite imagery is not used by this pipeline. No tile, traced edge or derived
geometry from any imagery service enters the game, and no Google data is used (DECISIONS.md).

The 40 sections beyond Banff use the same compiler with a shared base configuration and limits per
tile; their results are loaded with each section ([SECTION-COMPANIONS.md](SECTION-COMPANIONS.md)).
Their 510 answers were fetched on **25 December 2026**, one per 10 km: 393 from overpass-api.de and 117
from overpass.private.coffee, whose copy of the map was up to a week old (database timestamps
18 December 20:41 to 25 December 15:00 UTC). Each answer keeps its own endpoint, times and checksum.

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
| `assets/geodata/town-buildings/<route>-nrcan-corridor-source.geojson.gz`, `corridor-buildings-inventory.json` | NRCan footprints within 300 m of each route (Hope drive: 14,940, West Vancouver's left out; Hope to Cache Creek: 2,078), NAD83(CSRS), and the inventory of the selection (source version, hashes, counts). Written by `tools/geodata/acquire_corridor_buildings.py`. |
| `src/world/osm-roadside.ts` | Runtime types, file checks and lookups (water by chainage and lateral offset, buildings by chainage). |
| `src/world/roadside-buildings.ts` | Placement rules, wall and roof meshes, the tree exclusion test. |
| `tests/osm-roadside.test.ts` | Compiler on a synthetic Overpass answer placed against the real route, runtime checks, overrides, building geometry and tree exclusion. |
| `tests/building-clearance.test.ts` | Opt-in scan (`TCR_BUILDING_CLEARANCE=0-16000`): streams the real tiles and checks every wall foot, with a 2 m ring, against road, shoulder and structure surfaces. |
| `tests/race-building-clearance.test.ts` | The same scan on the joined race route, any section (`TCR_RACE_BUILDING_CLEARANCE=171000-290000`). |
| `tests/corridor-buildings.test.ts` | Corridor source files against their inventory, the two new section configs, and the footprints drawn per route. |

## Fetching and building (on a machine that can reach Overpass)

```sh
npm run osm:fetch        # 29 queries; 15 minutes on 22 December 2026, when the server was busy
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
  (+8 m), within 4 m of an overpass deck, approach fill or skirt, a covered span's portals and
  wing walls or a bridge tower (src/world/highway-structures.ts), or within 30 m of a bridge
  deck's verge. Flat roofs, one wall and one roof colour
  (modelled).
- Collision: the wall and roof surfaces go to the physics world like barriers.
- Cost (Node, 21 December 2026, tiles 00 to 06): placing a tile's 177 to 587 buildings takes
  7 to 20 ms. Buildings whose nearest wall is over 120 m from the centreline skip the
  per-point road and deck tests (only the interchange test still runs on them), which cut
  this from 18 to 60 ms with the same buildings placed. The installer yields to the frame
  between buildings and trees, and since 22 December also every 20 ms within a tile's
  buildings (a metro tile now holds up to about 750; placing them takes 45 to 75 ms in Node). Their wall and roof colliders add 3 to 9 ms to a tile's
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

- The public Overpass server is often at capacity (502 and 504 answers); the script waits and
  retries, and a rerun continues after the last saved chunk. It is meant for light use, so
  refetch only the chunks that need it.
- Few interior buildings carry a height or a type: 2,942 of the 5,979 OpenStreetMap buildings
  use the default 6 m (3.2 m when small).
- OSM coverage varies. Unmapped land keeps the modelled planting; mapped land use is as
  current as the OSM database timestamp recorded per chunk.
- Sea and inlet shores are mapped in OSM as coastlines, which this pipeline does not read.
  The Howe Sound plane and the water under bridges are unchanged.
- Buildings are boxes of their footprint with flat roofs and plain walls: no roof pitch,
  windows, doors or facade colour. Heights from type are modelled.
- Fuel stations and junction positions are reported, not applied.
- Every section of the one-stage race reads its own file (below).

## The Highway 1 sections from Kamloops to Banff

Each of the four sections has its own config, `tools/osm/hwy1-<section>-roadside.json`
(kamloops-salmon-arm, salmon-arm-revelstoke, revelstoke-golden, golden-banff), with the same
tag classes, sampling and building heights as the Hope drive, no extra building source, and
`vegetationFile` and `assetPrefix` naming the section's own planting file and roadside file
prefix. Land use picks the section's profiles: forest and scrub keep the section's modelled
forest of that stretch; water, wetland, farmland, grass, residential and commercial land pick
interior versions of the Hope profiles (open-water, riparian-woodland, open-farmland,
open-grass, built-up-belt, paved-lots), added to each section's vegetation file. The game finds
each section's data by route id (`src/world/osm-roadside-routes.ts`); buildings are placed and
made solid exactly as on the Hope drive.

Fetched on 22 December 2026 (table at the top). To fetch again, on a machine that can reach
Overpass (17 to 25 queries per section; saved chunks are skipped without `--force`):

```sh
for s in kamloops-salmon-arm salmon-arm-revelstoke revelstoke-golden golden-banff; do
  npm run osm:fetch -- tools/osm/hwy1-$s-roadside.json && npm run osm:build -- tools/osm/hwy1-$s-roadside.json || break
done
npm test
```

Commit the raw chunks (`assets/geodata/osm-roadside/hwy1-<section>/raw`), the reports, the
generated modules and the roadside files under each section's `world/osm-roadside/`.

## NRCan footprints along the whole drive (22 December 2026)

NRCan's optimized national building dataset (`auto_building_opti_2.parquet`, ETag
`"8ff5af77-65a98e16fe700"`, the version TOWN-BUILDINGS.md used, Open Government Licence –
Canada) was read in full for every Highway 1 route of the race. Its automatic extraction
covers the Lower Mainland, the Fraser Valley and Hope, and some of the Fraser Canyon; it has
no footprints near the highway from Cache Creek to Banff.

| Route | Within 300 m (source file) | Drawn candidates (16–240 m, 12–40,000 m²) |
| --- | --- | --- |
| Hope drive (Horseshoe Bay to Hope) | 14,940 more than the West Vancouver file | 13,100 with West Vancouver |
| Hope to Cache Creek | 2,078 (Hope, Yale, Spuzzum, Boston Bar, Lytton) | 1,877 |
| Cache Creek to Kamloops, and the four sections to Banff | 0 | 0 |

```sh
python tools/geodata/acquire_corridor_buildings.py --parquet <local auto_building_opti_2.parquet> \
  --out assets/geodata/town-buildings --reach 300 \
  --exclude assets/geodata/town-buildings/west-vancouver-source.geojson.gz \
  --route hope-highway-1=assets/geodata/hope-drive/world/route-b49a78331277f987.json \
  --route hwy1-hope-cache-creek=assets/geodata/hwy1-hope-cache-creek/world/route-7a93ebd7e113db98.json \
  --route hwy1-cache-creek-kamloops=assets/geodata/hwy1-cache-creek-kamloops/world/route-bf8d11f3dee88f0b.json \
  --route hwy1-kamloops-salmon-arm=assets/geodata/hwy1-kamloops-salmon-arm/world/route-9269d0047323933d.json \
  --route hwy1-salmon-arm-revelstoke=assets/geodata/hwy1-salmon-arm-revelstoke/world/route-b81f4a03be0ceee0.json \
  --route hwy1-revelstoke-golden=assets/geodata/hwy1-revelstoke-golden/world/route-d32a8b38abcf79b6.json \
  --route hwy1-golden-banff=assets/geodata/hwy1-golden-banff/world/route-dd9c25c9feb9eb19.json
for c in hope-highway-1 hwy1-hope-cache-creek hwy1-cache-creek-kamloops; do npm run osm:build -- tools/osm/$c-roadside.json; done
```

The selection is a whole footprint whose centroid lies within 300 m of the route line (BC
Albers); a MultiPolygon keeps its largest part; footprints already in the West Vancouver file
are left out by `feature_id`. The script gives byte-identical files on a rerun.

Hope to Cache Creek and Cache Creek to Kamloops had no roadside step; both now have a config
(`tools/osm/hwy1-hope-cache-creek-roadside.json`, `tools/osm/hwy1-cache-creek-kamloops-roadside.json`)
like the sections to Banff, with the interior land-use profiles added to their vegetation
files, so OpenStreetMap can fill all seven sections with the same fetch loop:

```sh
for c in hope-highway-1 hwy1-hope-cache-creek hwy1-cache-creek-kamloops hwy1-kamloops-salmon-arm hwy1-salmon-arm-revelstoke hwy1-revelstoke-golden hwy1-golden-banff; do
  npm run osm:fetch -- tools/osm/$c-roadside.json && npm run osm:build -- tools/osm/$c-roadside.json || break
done
npm test
```

Where NRCan and OpenStreetMap map the same building, the NRCan footprint is kept (`preferOverOsm`).

Checked: the clearance scans found no wall within 2 m of road, shoulder or structure surfaces
over the whole Hope drive (0 to 171.4 km, about 13,000 buildings) and on the joined race route
from 171 to 290 km (Hope to Cache Creek). The first scan found one building against the
Westmount overpass's approach fill at 16.9 km, which is why overpasses, portals and towers are
now kept clear (they were added after the building placement was written).

Buildings past the Fraser Canyon come from OpenStreetMap (table at the top). BC's
TRIM Enhanced Base Map buildings (openmaps.gov.bc.ca) cover the interior, but their licence
could not be confirmed (its catalogue record was not reachable), so they are not used; many
of them are fixed-size symbols, not footprints.
