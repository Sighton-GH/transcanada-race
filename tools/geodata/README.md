# Offline geographic pipeline

These tools build and validate actual licensed geographic input. The packaged first section is a development excerpt; it is not the full TransCanada campaign. No runtime third-party data requests are necessary.

## Surveys of the road beyond Banff

`python tools/geodata/build_east_corridor.py check` works out the corridor surveys
and stage files of the 40 sections from Banff to Borden-Carleton and the eastbound
line again, and compares them with the committed ones. `build` writes them. It needs
numpy only and no network: the map and place-name answers it reads are kept in
`east_corridor/sources`. Inputs, dates and checksums:
[data provenance](../../docs/DATA-PROVENANCE.md), "Making the surveys again".

## Plan and batch the Hope corridor

Use the pinned exposed-road batch and the
[structure subwindow screen](#find-exposed-road-inside-blocked-windows).
The planner selects the existing Highway 1 alignment through Water Avenue
in Hope, keeps the six canonical checkpoints, and queues adjacent-window
joins and shorter terrain checks. The compiler uses both the road and
terrain checks for every selected subwindow. Bridges and tunnels still
require separate geometry, and collision traversal requires its own pass.

```bash
python3 tools/geodata/plan_hope_release.py \
  --batch-manifest "$EXPOSED_BATCH/manifest.json" --batch-sha256 "$EXPOSED_SHA" \
  --structure-screen "$SCREEN" --structure-screen-sha256 "$SCREEN_SHA" \
  > artifacts/temp/hope-plan.json
python3 tools/geodata/build_hope_subwindows.py \
  --plan artifacts/temp/hope-plan.json \
  --plan-sha256 "$(sha256sum artifacts/temp/hope-plan.json | cut -d ' ' -f1)" \
  --build "$CALGARY_BUILD" --cache artifacts/temp/hope-mesh-cache \
  --output artifacts/temp/hope-west-subwindows --interval 10960 25000 --jobs 3
```

Both jobs use local inputs. Keep the reported `BUILT`, `REJECTED` and
`FAILED` intervals distinct. Only complete screened subwindows within
the requested interval are compiled, so changing the interval does not
move any source station. Add `--recover-cuts` to identify every road or
verge face that exceeds the 1.5 m limit and rebuild the clear runs of at
least 32 m between them. Each fragment uses its original chainage and
reruns the same full-width ground test. The original result retains its
status. Its `cutRecovery` lists the rebuilt, rejected, failed and skipped
fragments so the intervening gaps stay visible. The `rebuiltMetres`
total measures extra terrain-checked fragments. Their support, joins and
collision each have a separate gate.

The crossing-only batch checks road on both sides of a source-identified
crossing. Generate the structure screen with `--include-unresolved-crossings`
and its original road batch SHA. Plan with the corresponding exposed batch,
then run `build_hope_subwindows.py --crossings-only`. The screen preserves the
existing exclusion around every mapped crossing and records each obstructed
window's original report and contact. Each emitted fragment runs the same
full-width clearance checks. Keep the excluded spans in the crossing queue.
Split the requested interval across workers to build independent spans in
parallel without changing station or exclusion boundaries.

## Drive the joined Cypress opening

Reuse the pinned 10.960 km opening and second bridge east-cap fixture.
The compiler preserves the pavement and both source frames, replaces the
overlapping ground at km 10.960 with a 16 m transition, and exports three
tiles from Horseshoe Bay to km 11.375. It checks the whole road and verge
around the seam. The bridge keeps its source-ground reconstruction.

```bash
python3 tools/geodata/compile_cypress_opening_handoff.py \
  --opening "$OPENING" --opening-sha256 8332eb520c795ebe220c99a7c3a4cb07e53dd18dd818639c64ba3d1323b823e4 \
  --bridge "$SECOND_BRIDGE_EAST_CAP" --bridge-sha256 26266c84ae037f4d36e69ccf9d4e4bc524279f9a6ee91a42d5e67bf20c4d7571 \
  --output artifacts/temp/cypress-opening-handoff
TCR_CYPRESS_OPENING_HANDOFF=artifacts/temp/cypress-opening-handoff \
  npx vitest run tests/cypress-tile-handoff.test.ts
bash tools/geodata/verify_cypress_preview.sh artifacts/temp/cypress-opening-handoff --opening-handoff
```

The Vitest drive starts at Horseshoe Bay and checks the live two-tile
residency limit using Rapier. Chromium uses isolated saves near the new
seam to check both directions, save/reload and an unavailable east tile.
These tests use the development loader and a separate save namespace.

## Extend the opening with the next checked road package

For the span from the km 11.375 cap to km 11.644, use the two road
windows below and the pinned LidarBC window for km 11.372–11.644. Use
tile `159712` with the cloud hash in the second Cypress approach recipe.
Build both road windows with the same `--lidar-approach-window` input.
The pilot packager recomputes the fit and verifies both reports before
it uses the fitted grade for the route and tile frames.

| Road window and local split in canonical metres | Manifest SHA-256 |
| --- | --- |
| 11375.146027063533, 11456.803782762536, 11538.461538461539 | `56e5085d65f3f8ca23e58c8055e47811de5f2d8f38913bfcf7e7a10458c31004` |
| 11538.461538461539, 11591.23076923077, 11644 | `73691a1f4179ef1df0119b01baf31a918022e24023b73d1924bfb612c7131979` |

Join the road windows with `compile_calgary_exposed_fixture.py --adjacent`
and pass the same LiDAR input to `package_calgary_exposed_pilot.py`.
The exact LiDAR window manifest is
`2f1e1a4a078ca68714e4680e5822bf632109b3f0f64cc2652fa3a7f0c32cf43b`.
Then join the opening to the resulting pilot.

```bash
python3 tools/geodata/compile_hope_extension.py \
  --opening "$CYPRESS_HANDOFF" --opening-sha256 45405f3fb2fbb7297c5fd6ddb06e142bb2d20c5c1337e9642c6e32e58e51e34a \
  --adjoining "$FITTED_PILOT" --adjoining-sha256 30f4bd37a548e284d415ef4f434f6da86f518ef8af943e269027f46d241d91fe \
  --coalesce-adjoining --output artifacts/temp/hope-opening-extension
TCR_HOPE_OPENING_EXTENSION=artifacts/temp/hope-opening-extension \
  npx vitest run tests/cypress-tile-handoff.test.ts --silent=false
```

Use `--coalesce-adjoining` when two short tiles would require three
resident tiles on approach. The compiler welds the matching terrain
boundary and keeps the road and shoulder caps aligned. The seam check
allows at most one micrometre of frame-conversion roundoff at fixed
vertices and leaves those vertices in place. The simulation still
holds at most two resident tiles. The compiler also accepts a pinned
`compile_hope_bridge.py` package at the same canonical station as the
opening cap. Each exterior join gets a fresh terrain and strip check.

### Join independently built Hope segments

Either side of a join can be an already joined package. Use two checksum-bound
pilots that meet at the same canonical station. A join starting east of Horseshoe
Bay keeps its canonical offset while the collision tiles use local chainage.
Use `--coalesce-opening` when the two short west tiles need to share one resident
slot. For the isolated bridge and road at km 12.824–14.161, run the following.

```bash
python3 tools/geodata/compile_hope_extension.py \
  --opening "$HOPE_BRIDGE" --opening-sha256 5091d89ea8de6110dff0b776e020da32051505d91dd05c8ee90141e2bbadb73e \
  --adjoining "$HOPE_BRIDGE_EAST_ROAD" --adjoining-sha256 a677165fd2da6b33162a673331064d03722b7ca04e28e5bcec1c55b70a71074c \
  --coalesce-opening --output artifacts/temp/hope-bridge-road
TCR_HOPE_BRIDGE_ROAD_JOIN=artifacts/temp/hope-bridge-road \
  npx vitest run tests/cypress-tile-handoff.test.ts -t 'Hope bridge and exposed road' --silent=false
TCR_PREVIEW_PORT=4387 bash tools/geodata/verify_cypress_preview.sh \
  artifacts/temp/hope-bridge-road --hope-bridge-road
```

For paired exposed-road fixtures, the pinned km 75 and km 100 checkers use
`--hope-checkpoint-75` and `--hope-checkpoint-100` with the same browser runner.
They seed just before the checkpoint to test autosave, manual reload and
checkpoint recovery while the connecting road is under development.

Use the pinned opening package in the
[first bridge evidence](../../evidence/recovery-20261207/hope-first-bridge-continuity.json)
to repeat the continuous Rapier drive from Horseshoe Bay to km 14.159.

```bash
TCR_HOPE_FIRST_BRIDGE_EXTENSION="$HOPE_OPENING_THROUGH_FIRST_BRIDGE" \
  npx vitest run tests/cypress-tile-handoff.test.ts --silent=false
```

### Measure the next exposed road profile

Use `hope_cut_profile.py` on the pinned two-cloud LiDAR corridor and
the matching 1 m ground and visible-surface crops. It writes observations
every 4 m, keeps the original source stations, and reports missing or
ambiguous support in individual 1 m cells and their consecutive runs.
For km 11.640–12.508, use the observations pinned in the Hope extension
evidence. Give it the existing fitted pilot’s `world/stream-pilot`
directory to compare the measured height and grade at km 11.644.

```bash
python3 tools/geodata/hope_cut_profile.py \
  --build "$CALGARY_BUILD" --grade-sha256 e1a9a616826b5214b951c2149588b34e4065d886adcf15dab46be79867f90221 \
  --interval 11640 12508 \
  --lidar "$RETURNS" "$RETURNS_SHA" --dtm "$GROUND" "$GROUND_SHA" --dsm "$VISIBLE" "$VISIBLE_SHA" \
  --geoid "$GEOID" --west-pilot "$WEST_PILOT" "$WEST_PILOT_SHA" --west-station 11644 \
  --output artifacts/temp/hope-measured-profile
```

The road estimate and lateral coverage map are source inputs for a
reconstruction. They leave unsupported cells and incompatible cap
heights visible so the next terrain pass can address them.
The measured-road compiler can reuse the original pinned LiDAR window
when it encloses a shorter profile. It verifies the source checksums
and clips the raw returns to the profile interval before selecting the
upper layer.

### Join the measured approach at km 11.506

Build `hope_measured_road.py` from the pinned expanded observations for
km 11.500–12.508 and matching native DTM and visible-surface crops. The
verified km 11.506–11.566 trial uses the class-2 ground observations.
Use the same compilers for longer candidates with the source evidence
reported for each unresolved cell. The extension compiler requires a
full-width clearance pass and no open support review intervals in the
adjoining candidate.

```bash
python3 tools/geodata/hope_measured_road.py --build "$CALGARY_BUILD" \
  --observations "$EXPANDED_PROFILE" --observations-sha256 62d53d6b154171ca9cd3bb015a6985ac8af46d8d8b68688298d9c7cb32d33e16 \
  --dtm "$GROUND" --dsm "$VISIBLE" --geoid "$GEOID" \
  --start 11506 --end 11566 --output artifacts/temp/hope-measured-anchor
python3 tools/geodata/retain_hope_opening.py \
  --opening "$FITTED_OPENING" --opening-sha256 a6b3f2068197eb1e08d8cd7a67eeba80ff06428c445c29a856e84e565428fe36 \
  --cap 11506 --output artifacts/temp/hope-prefix
python3 tools/geodata/compile_hope_measured_extension.py \
  --prefix artifacts/temp/hope-prefix --prefix-sha256 bb2da4ba4e80cbe40cf99981ea5ef8b99f19ee0ad1b80b1e09a9cd3a661c846e \
  --measured artifacts/temp/hope-measured-anchor --measured-sha256 14ea34ef74399e8d0201b90404913fb58ab369ad934ff11e586fde6ced64ff34 \
  --output artifacts/temp/hope-measured-opening
TCR_HOPE_MEASURED_EXTENSION=artifacts/temp/hope-measured-opening \
  npx vitest run tests/cypress-tile-handoff.test.ts --silent=false
```

To trial the first estimated embankment, rebuild the measured road with
`--end 11582 --lidar "$EXPANDED_LIDAR"`. The fitted terrain uses the
source mesh and retains the road and verge geometry. The tool selects
vertices within 1 m of the verge strip, blends their heights toward
the source terrain, and audits both strips. Incident triangles can
extend beyond that vertex-selection radius. Use the retained prefix
above for the west seam.

```bash
python3 tools/geodata/fit_hope_embankment.py \
  --base "$MEASURED_11582" --base-sha256 7b430937449dc64534a39a3a286c1dc24c6f4de683e7b5147564e537f1e95997 \
  --start 11566 --output artifacts/temp/hope-estimated-embankment
python3 tools/geodata/compile_hope_measured_extension.py \
  --prefix artifacts/temp/hope-prefix --prefix-sha256 bb2da4ba4e80cbe40cf99981ea5ef8b99f19ee0ad1b80b1e09a9cd3a661c846e \
  --measured artifacts/temp/hope-estimated-embankment --measured-sha256 008ff90b8b10b08dd2bcaedb3849fdf04279762920fd3ae27c7052ce395c8e87 \
  --output artifacts/temp/hope-embankment-join
TCR_HOPE_EMBANKMENT=artifacts/temp/hope-embankment-join \
  npx vitest run tests/cypress-tile-handoff.test.ts --silent=false
TCR_PREVIEW_PORT=4382 bash tools/geodata/verify_cypress_preview.sh \
  artifacts/temp/hope-embankment-join --hope-embankment
```

The taper matches the existing flat pavement and reaches the measured
crossfall after 24 m. The new road and verge stay clear of the terrain
across the taper and the shared seam.

For the longer km 11.898 fixture, rebuild the measured road with
`--end 11898 --lidar "$EXPANDED_LIDAR"` using the same expanded profile.
`--breaklines` subdivides the native terrain along the measured pavement,
modeled verge and estimated toe. It keeps the source exterior fixed and
fades the estimated rise toward the native grade within 1.5 m of the verge.
The fit checks both strips. The join checks the triangle winding in the
same Float32 coordinates the browser installs. The estimated bank still
requires source review wherever the fit reports a gap.

```bash
python3 tools/geodata/fit_hope_embankment.py \
  --base "$MEASURED_11898" --base-sha256 7e418f0cd02f6d804350484c88a5d3ccd4f32d49206a165b2ebaa2388d97d7f7 \
  --start 11570 --breaklines --output artifacts/temp/hope-breaklines
python3 tools/geodata/compile_hope_measured_extension.py \
  --prefix artifacts/temp/hope-prefix --prefix-sha256 bb2da4ba4e80cbe40cf99981ea5ef8b99f19ee0ad1b80b1e09a9cd3a661c846e \
  --measured artifacts/temp/hope-breaklines --measured-sha256 6a93fef98d88363eb8ee5964287a338b1c0b9bab98c89c1fa0ff72b3d39b0d47 \
  --output artifacts/temp/hope-breakline-join
TCR_HOPE_BREAKLINES=artifacts/temp/hope-breakline-join \
  npx vitest run tests/cypress-tile-handoff.test.ts --silent=false
TCR_PREVIEW_PORT=4385 bash tools/geodata/verify_cypress_preview.sh \
  artifacts/temp/hope-breakline-join --hope-breaklines
```

For the km 12.826 west approach, use the bound m12502 prefix and measured
approach in the [parallel corridor evidence](../../evidence/recovery-20261207/hope-parallel-corridor.json).
The two-metre survey stations need more strip rows in the same full-width
audit. The default transition plane clips tiny terrain triangles that
collapse in the installed frame. The selected 9.21875 m half-width
passes the clearance, cap and Float32 checks with the same source strips.

```bash
python3 tools/geodata/compile_hope_measured_extension.py \
  --prefix "$HOPE_PREFIX_12502" --prefix-sha256 df840003534a6cbe0acf4d9b296fe989ee428b7afc9fbebf14353a59c859c081 \
  --measured "$HOPE_APPROACH_12502" --measured-sha256 7827e952729569d2586a95a6d6c2cfcd38d50ac5e6af848b984029982979f629 \
  --transition-half-width-m 9.21875 --output artifacts/temp/hope-bridge-west
TCR_HOPE_BRIDGE_WEST_APPROACH=artifacts/temp/hope-bridge-west \
  npx vitest run tests/cypress-tile-handoff.test.ts -t 'Hope measured bridge west approach' --silent=false
TCR_PREVIEW_PORT=4387 bash tools/geodata/verify_cypress_preview.sh \
  artifacts/temp/hope-bridge-west --hope-bridge-west
```

## Compile world inputs offline

From the repository root, use Node 24 with `npm ci` completed. Use the
Python environment with `tools/geodata/requirements.txt` installed (Python
3.11 or later). Run:

```bash
python3 tools/geodata/compile_world.py \
  --output artifacts/temp/world-build-v1 \
  --cache artifacts/temp/world-compiler-cache
```

The command makes no network requests and never writes to `public/`. Use the
same cache directory on subsequent runs. `national/manifest.json` lists the
Ottawa-v2 source tiles and 25 km checkpoints without moving either. Each
`work-*.json` lists blocked road or deck heights, unverified turns, and seams
by source ID and chainage, meaning metres travelled from the route start. An
interior correction changes that tile's cache key. A shared endpoint correction
also changes the adjoining tile's seam key.

The worklists also flag where separate NRN bridge and tunnel lines from
verified municipal road collections touch or cross the highway. These point
contacts are leads for checking deck and lower-road heights, not verified
vertical order or permitted turns. The manifest lists which municipal sources
were checked. Roads outside those sources and overlapping lines need separate
review.

For Cypress Bowl Road, the compiler also reads the pinned
[2025 LiDAR observations](../../assets/geodata/cypress-bowl-lidar-2025.json).
Find `roadHeightObservations` in `national/manifest.json` and the two
additional blockers in the `canada-0000` worklist. One marks the height
disagreement at the packaged road end. The other marks the unobserved
lower road near the overpass. The compiler checks the records against the
route hash, the source sections and the bridge contact. It does not put
these observations in the road-height field. The build does not need the
raw 438 MB point cloud.

In the same `canada-0000` worklist, look for `roadInventoryEvidence` to
see the pinned lane and material observations between 7,776 and 8,280 m.
The worklist keeps each station's full road ID and match status.
`national/manifest.json` lists the source report and checksum under
`roadInventoryObservations`. Missing matches remain missing; the
observations do not change the lane defaults, road height, turns or
collision. Other tiles do not need to rebuild when these stations change.

`towns/manifest.json` lists the output for each official municipality. Each
`topology-*.json.gz` contains its adopted boundary, complete source road lines,
their exact endpoint positions, and any exact Ottawa-v2 route matches. West
Vancouver also contains the official junction and blocked-passage records
bound to those endpoints and source road IDs. A shared endpoint does not
establish an accessible turn or a same-grade road connection. These archives
are offline evidence, not driveable networks.

`pilot/manifest.json` lists two Horseshoe Bay tiles from the existing road
and terrain builders. Pilot mesh schema 2 stores each tile's vertices in
metres east, up and north of its own geographic midpoint. The loader checks
both road and shoulder edges before installing either tile, then converts
the vertices into the active excerpt frame for both rendering and collision.
If you have schema 1 pilot files, regenerate them with the compiler; they
are not accepted by the current pilot loader. Existing saves are unchanged.

The road still uses the excerpt's HRDEM-based reconstruction and stated
vertical-datum approximation. The compiler does not fill missing road
heights with terrain or change any national publication flag. Generated
mesh length does not establish collision or driving coverage.

### Include Calgary in the offline build (G02, G03, G19, G22, G24)

Use the English Alberta NRN 17 GeoPackage identified in the
[Calgary source record](../../assets/geodata/calgary-first-release-source.json).
If it is not already cached, download the ZIP from the record's `roads.url`,
check its SHA-256, and extract the `roads.archiveEntry` file without
modification. The City of Calgary boundary snapshot is included in the repo.
From the repository root, with the prerequisites listed above, run:

```bash
python3 tools/geodata/compile_world.py \
  --output artifacts/temp/world-build-calgary \
  --cache artifacts/temp/world-compiler-cache \
  --alberta-nrn "$HOME/Downloads/NRN_AB_17_0_GPKG_en.gpkg"
```

Use your extracted GeoPackage path if it differs. The compiler checks the
database hash. Look for `Calgary source:` in the output and
`first-release/manifest.json` in the output directory. The manifest links
to the Ottawa-v2 worklist windows, the source-road approach and the whole
Calgary road collection with exact endpoint positions. It keeps upstream
checkpoint locations and locates the 1,075 km station on the airport branch
instead of the Ottawa-v2 continuation.

In the city topology archive, `officialJunctionEvidence.nodeBindings`
lists Alberta NRN junction rows that exactly match each road end. An empty
list means no exact match; the compiler does not snap to a nearby point.
`blockedPassages` links official passage records to road IDs, including
the parts of a road that share one NRN identifier. The compiler rejects
the approach if any of its selected road records has a linked passage.
See the [repeat-build evidence](../../evidence/recovery-20261207/calgary-town-junctions.json).

The route still follows the Trans-Canada Highway until the Calgary connector.
Source directions and exact endpoints support a candidate connection, not
verified turns or vertical alignment. The output does not create road meshes
or model a real airport interior, airfield or boarding procedure. The
fictional boarding scene remains to be built. Ottawa-v2 and the later PEI
coverage are unchanged.

### Scan structures between towns

To check the first-release highway and Calgary approach against both
provincial road layers, add the English BC 14 GeoPackage to the Calgary
compile. Use the BC NRN ZIP identified in
[the source ledger](../../assets/geodata/national-source-report.json).
Verify its archive SHA-256 and extract `NRN_BC_14_0_GPKG_en.gpkg`; the
compiler verifies the extracted database hash. Use your actual paths if
the extracted files are not in `Downloads`.

```bash
python3 tools/geodata/compile_world.py \
  --output artifacts/temp/world-build-calgary-crossings \
  --cache artifacts/temp/world-compiler-cache \
  --alberta-nrn "$HOME/Downloads/NRN_AB_17_0_GPKG_en.gpkg" \
  --bc-nrn "$HOME/Downloads/NRN_BC_14_0_GPKG_en.gpkg" \
  --terrain-plan
python3 tools/geodata/audit_first_release.py --build artifacts/temp/world-build-calgary-crossings
```

The compiler prints `Calgary structure scan:` with separate counts for
point contacts and exact 2D line overlaps. `structureCrossings` in
`first-release/manifest.json` gives the filename, SHA-256 and counts.
The audit accepts both the old point-only scan and the new format. It lists
the source records and distance from Horseshoe Bay, including on the Calgary
approach. The [pinned rebuild](../../evidence/recovery-20261207/calgary-structure-overlaps.json)
found the same 138 point contacts (nine on the approach) and no exact
overlaps. The overlap cases in the tests use synthetic geometry.

Use these results to choose where to look for surveys. Map-line contacts do
not establish road height, vertical order, clearance or a permitted turn.
Nearby lines that do not intersect and structures missing from the source
archives are outside the scan. For a rerun, use a new output directory and
the same cache. Run `python3 -m unittest discover -s tools/geodata` in the
environment with all packages in `requirements.txt`, including `laspy` and
`lazrs`, installed.

### Find the next road and structure blockers

After compiling with `--alberta-nrn`, run the audit on that output
directory. This example starts at the exact end of the current excerpt
and stops past Cypress Bowl Road:

```bash
python3 tools/geodata/audit_first_release.py \
  --build artifacts/temp/world-build-calgary \
  --from-m 7913.865871815441 --to-m 8500
```

The JSON report lists road heights, structure heights, turn evidence
and seam blockers nearest the start of the requested window. Each
record retains the source road ID and the affected distance along the
route. It excludes the Ottawa-v2 continuation after the Calgary turnoff.
Omit `--from-m` and `--to-m` to count records for the whole first-release
candidate; `--limit` caps examples per group, not the counts.
`terrain.status` indicates whether there is an offline terrain plan or
mesh manifest. It does not count driveable roads or certify collision.

### Audit exact road joins

Use the existing [Calgary compiler output](#scan-structures-between-towns).
No new source download is needed. Check every source-road transition on
the Calgary approach:

```bash
python3 tools/geodata/audit_route_links.py \
  --build artifacts/temp/world-build-calgary-crossings \
  --town calgary-erra-cqp9 --from-m 1066853.448304168
```

To check the current excerpt's end only, use `--town bc-municipality-121
--from-m 7913.865871815441 --to-m 7913.865871815441` instead. Each result in
`links` shows the incoming and outgoing source vertices, the shared town
node if both are exact endpoints, and any official junction records at
that node. An interior vertex or a nearby point is not an endpoint.
`coincidentInteriorSourceRoads` lists other road records crossing the exact
node at an interior vertex; it does not join them to the route.

`roadLinkedPassageRows` lists records attached to either road, not
turn restrictions. If a town has no official bindings, these fields are
`null` rather than empty. Grade, permitted turns and current public
access stay `unknown`. The audit cannot promote a road for gameplay.

### Generate terrain for the Calgary trip (G02, G03, G19, G22)

Use the same Node, Python and Alberta NRN inputs as the Calgary build.
To build meshes, also download the [CGG2013a geoid grid](https://cdn.proj.org/ca_nrc_CGG2013an83.tif).
The compiler checks its checksum. The grid converts source elevations to
the height system used by the game's geographic frames.

1. List the native terrain blocks needed for the trip. This does not
   fetch any data.

   ```bash
   ALBERTA="$HOME/Downloads/NRN_AB_17_0_GPKG_en.gpkg"
   GEOID="$HOME/Downloads/ca_nrc_CGG2013an83.tif"
   PLAN=artifacts/temp/calgary-terrain-plan
   CACHE=artifacts/temp/world-compiler-cache
   BLOCKS=artifacts/temp/mrdem-terrain-blocks
   python3 tools/geodata/compile_world.py \
     --alberta-nrn "$ALBERTA" --terrain-plan --output "$PLAN" --cache "$CACHE"
   ```

   Set `ALBERTA` and `GEOID` to the files you downloaded if they are
   elsewhere. Look for `first-release/terrain-plan.json` in the output.

2. Fetch the listed blocks from the pinned 30 m CanElevation raster.
   This is the only network step; the helper reuses and checks cached
   blocks. Use the same `BLOCKS` directory next time.

   ```bash
   python3 tools/geodata/acquire_terrain_blocks.py \
     --plan "$PLAN/first-release/terrain-plan.json" --cache "$BLOCKS"
   ```

   If the source version changes or a block fails verification, stop
   before meshing. Review the source ledger before accepting new pixels.

3. Build the meshes offline in a new output directory.

   ```bash
   python3 tools/geodata/compile_world.py \
     --alberta-nrn "$ALBERTA" --output artifacts/temp/calgary-terrain-meshes \
     --cache "$CACHE" --terrain-block-cache "$BLOCKS" --geoid "$GEOID"
   ```

   `first-release/terrain/manifest.json` lists the mesh paths, their
   checksums and the source blocks. The compiler stops if pixels needed
   by a patch are missing; it does not estimate heights for them.

4. Check that adjacent mesh edges meet in spite of their different tile
   origins:

   ```bash
   python3 tools/geodata/audit_terrain_patches.py \
     artifacts/temp/calgary-terrain-meshes/first-release/terrain
   ```

   Look for `"unsafeEdges":[]` in the report. This checks joins between
   generated ground patches, not road grade or in-game collision.

Each patch spans 64 native sample intervals per side and shares its
outer row or column with its neighbour. Changing a pixel rebuilds only
patches that use it, including both patches if it is on a shared edge.
The patches cover a margin around the route for scenery; they do not
establish whole-town terrain or driveable coverage. They contain no
road, shoulder, collision or structure work, and must not go in `public/`.

### Run the two-tile browser check

Install Chromium with `npx playwright install chromium` if the pinned
Playwright browser is not already available. Run one command at a time
from the repository root:

```bash
# SwiftShader (software WebGL 2)
bash tools/geodata/verify_preview_pilot.sh

# Physical WebGL 2 from a Linux desktop terminal with a working GPU
TCR_CHROMIUM_GPU=1 bash tools/geodata/verify_preview_pilot.sh
```

The script compiles fresh pilot assets, builds the opt-in game, and runs
the real keyboard seam, save and reload test. It prints a new directory
under `artifacts/temp/` containing the build manifest, test report and any
failure trace. It does not modify `public/` or the regular `dist/`. Set
`TCR_GEODATA_PYTHON` to your environment's Python executable if `python3`
does not resolve to it. The dedicated preview uses port 4207; set
`TCR_PREVIEW_PORT` to a different free port if needed. A successful run
reports `1 passed`; a failure returns a nonzero exit code and leaves the
evidence in place.

### Horseshoe Bay lane and carriageway records (G02, G24)

Use `python3 tools/geodata/acquire_bc_highway_inventory.py` from the repository
root to fetch the BC Ministry of Transportation's Highway Profile and Road
Features Inventory. This does not require an API key. The tool reads the
licence from each catalogue record, requests the IDs of features intersecting
the opening highway's bounding box, then checks that it received every ID and
the complete polyline for each feature. It retains the provider's BC Albers
coordinates and route measures. A third ordinate is a **measure, not a height**.

The [December 2026 snapshot](../../assets/geodata/bc-mot-horseshoe-inventory-2861b32abd46a157.json)
has 77 highway profiles and 34 road inventory lines. Records `21424` and
`21118` identify the eastbound and westbound Trans-Canada carriageways,
respectively. The 21 profile records labelled Highway 1 are marked divided.
They are not 21 lanes, and they need not align one-to-one with federal road
segments. Do not use the nearest line alone to set traffic direction, especially
at the ferry approaches, ramps and overpasses. Neither dataset verifies deck
heights or legal turns. The query is for the highway excerpt, not a town boundary.

Contains information licensed under the
[Open Government Licence - British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61).

### Check Cypress Bowl lane counts and road material (G02, G03, G19, G24)

With the pinned Python packages installed, run this from the repository root.
It uses the checked-in Ottawa-v2, Highway Profile, Road Features Inventory and
[Surface Type snapshots](../../assets/geodata/bc-mot-cypress-surface-source.json)
without making network requests.

```bash
mkdir -p artifacts/temp
python3 tools/geodata/audit_bc_road_events.py --from-m 7776 --to-m 8280 \
  > artifacts/temp/cypress-lane-surface-inventory.json
```

The pinned window produces 136 `inventory-match` stations. Each gives the
distance from Horseshoe Bay, the federal road ID, the provincial lane record
and the surface record. The audit checks the records against the eastbound
line and matches the two inventories by the same anchor. An anchor is a
locally measured section; its kilometre values restart on other sections.
These values are not heights or game distances. A westbound record cannot
fill a gap, and ambiguous records stay unassigned.

The report should match the SHA-256 in the
[compiler input manifest](../../assets/geodata/bc-mot-cypress-inventory-audit.json).
If a source is corrected, review the regenerated report and update its
manifest before recompiling. The compiler checks the report's checksum,
the two provincial source manifests and the exact canonical road at each
station. Do not edit the observations by hand to resolve a missing match.

Use this to choose the lane layout and material to investigate, not to
derive pavement edges or collision. The check samples stations; it does
not certify the road between them or the covered surface at Cypress Bowl.
See the [repeat result](../../evidence/recovery-20261207/cypress-lane-surface-inventory.json).

### National source pipeline

Install the pinned Python preprocessing requirements with `python -m pip install -r tools/geodata/requirements.txt`.

1. Run `python tools/geodata/acquire_nrn.py --cache /tmp` to acquire official provincial GeoPackages. The download cache is outside the repository. Download checksums and source edition names are preserved in the national source report. Existing valid archives are reused; failed partial downloads are never treated as complete.
2. Run `python tools/geodata/extract_national.py --cache /tmp`. This extracts real source-labelled route data, tests connectivity and records gaps. It does not fill a missing source edge with a straight line or claim a lane-valid campaign. Calgary's 16 Avenue connector is additionally source-selected: the City confirms its Trans-Canada identity at https://www.calgary.ca/planning/projects/calgary-west-trans-canada-corridor.html .
3. Run `python tools/geodata/acquire_manitoba.py` to acquire the separately licensed official Manitoba 2024 road geometry, then `python tools/geodata/reconcile_route.py`. The latter constructs a known-direction graph, records every source endpoint reconciliation, requires a PE-source endpoint beyond the bridge, and retains unverified source-direction states. It writes an offline candidate, never a production-world flag.
4. Run `python tools/geodata/extract_town.py` for the full source-named West Vancouver road inventory. Polygon/access/playability verification remains a separate required stage.
5. Run `python tools/geodata/build_horseshoe.py --nrn /tmp/nrn-bc/NRN_BC_14_0_GPKG_en.gpkg`. This reconstructs the 7.914 km excerpt from the exact input road geometry, committed LiDAR samples and the required MRDEM raster window. It checks the coordinate hash before accepting the committed road-height samples. Its cached MRDEM window defaults to `/tmp/tcr-mrdem-horseshoe.tif`.
6. To refresh the road-height observations for an unchanged horizontal route, run `python tools/geodata/sample_hrdem.py`, then rebuild. This streams only required 1 m HRDEM DTM/DSM raster blocks; it never downloads the national raster. Changing the horizontal route intentionally invalidates the old sample hash.
7. Run `python tools/geodata/archive_sources.py` to deterministically gzip the source snapshots and national candidate (`mtime=0`, no embedded filename), preserve both raw and compressed SHA-256/byte counts, and remove decompressed intermediates. Readers accept either raw JSON or the compressed committed copy. No generated source archive exceeds 24 MiB.
8. Run `python tools/geodata/audit_national.py`, `npx vitest run tests/world-geodesy.test.ts tests/world-tiles.test.ts` and the root verification commands. Manually inspect the actual road/collision rendering. Tests do not establish surveyed geographic fidelity or finished visuals.

## Full-length build inputs

Run `python tools/geodata/sample_national_elevation.py --workers 3 --spacing 30` for resumable, bounded native MRDEM acquisition along the entire actual candidate. It reads only touched raster blocks, persists incomplete acquisition explicitly, and records source versions and zero/missing sample counts. The default cache is `/tmp/tcr-mrdem-national`; on this execution host that path points to a workspace disk cache because the 4.9 GB `/tmp` filesystem filled. Do not store caches in Git. `vertical.py` checks the exact licensed geoid input checksum before converting orthometric observations to WGS84 ellipsoidal height.

Run `python tools/geodata/package_national.py`, then `python tools/geodata/audit_packages.py`. The output is an offline **build-input** manifest/tiles, not the runtime RoutePackage schema. It preserves 1:1 geometry, exact 25 km boundaries/checkpoints and source metadata while leaving unverified road/deck heights null. The resulting 232 tiles must not be promoted to the browser as complete driving coverage until road/structure/collision/town/visual verification is complete. Run `python tools/geodata/test_audit_national.py` for adversarial tests against the actual acquired source candidate.

## Municipal polygons and whole-town roads

Run `python tools/geodata/acquire_bc_boundaries.py` to acquire the official provincial polygons after checking their declared licence. Run `python tools/geodata/inventory_towns.py` to build the nationwide source-name inventory and extract every NRN road segment intersecting each matching/intersected BC municipal polygon. There is no town-distance clipping. The current outputs retain access/junction/road-age uncertainty rather than claiming full playability. Run `archive_sources.py` and `audit_national.py` after new source acquisition to refresh and verify archive hashes. All other provincial and unincorporated/ambiguous town boundaries remain required work.

For Manitoba, run `acquire_mb_boundaries.py`, `prepare_mb_boundaries.py`, then `inventory_manitoba_towns.py` from this directory. The first preserves all183 official records. The second crosschecks original native Esri rings against the GeoJSON export, records GIS-004 topology/inner-ring findings and produces strictly valid derived polygons without moving their coordinates. The third extracts full NRN records throughout each included municipality, including rural polygons and boundary-crossing links. Raw source responses and the initial BC inventory remain unchanged.

## Versioned Ottawa branch and source profiles

The initial shortest candidate misses Ottawa, so the mandatory Capital Run chapter cannot be placed there truthfully. Run `python tools/geodata/reconcile_route.py --via-ottawa --output-tag ottawa-v2` to create a separate source-based branch through actual known-eastbound Highway417. Versioned candidates are automatically archived as deterministic gzip with zero mtime; run `audit_national.py --candidate-version ottawa-v2` afterward. The old source candidate is historical evidence and must not be overwritten. The audit now rejects skipped source bends and inconsistent traversal orientation, beyond checking source-point membership.

Use `--candidate-version ottawa-v2` with `sample_national_elevation.py`, `sample_structure_elevation.py`, `build_road_profiles.py`, `package_national.py` and `audit_packages.py`, in that order. Every result has a versioned path and matching source hash. Structure acquisition reads actual native1m DTM/DSM pixels with persisted block caches, five lateral samples, at most4m longitudinal spacing and source approach anchors. Missing data remain missing. Ground reconstructions, exposed DSM candidates and covered-road portal hypotheses have distinct evidence classes; covered floors remain independently blocked. Build tiles keep these numeric proposals in `reconstructionCandidates`, separate from null verified-road fields.

`build_geographic_anchors.py --candidate-version ottawa-v2` exports all twelve story IDs using real source places, province entries and the actual bridge exit, plus structure markers, settlement candidates and a clearly fictional/unverified finale envelope. `sample_road_repairs.py --candidate-version ottawa-v2` targets measured grade/seam defects with further native source observations; it does not mutate the preceding profile snapshot or automatically certify a repair.

### Acquire LiDAR for one route window

To inspect a specific stretch without rerunning the national sampling, use
the pinned Python environment and an internet connection. From the repo root:

```bash
mkdir -p artifacts/temp
python3 tools/geodata/sample_road_repairs.py --candidate-version ottawa-v2 \
  --interval 7750 9850 \
  --cache artifacts/temp/hrdem-window-cache \
  --output artifacts/temp/opening-seam.json.gz
```

The bounds are metres along Ottawa-v2. The command reads only the 1 m
raster blocks it needs and samples across the source line every 4 m or less,
including the original vertices. The output keeps the terrain model and
visible surface model in separate columns. It records the source versions
and never publishes meshes or rewrites the national repair observations.
Choose a new output filename to repeat the acquisition with the same cache.
An incomplete read exits nonzero; if a result file is written, it keeps
the missing elevations as null.

Do not use the visible surface above a crossing as the road below it. The
[opening seam record](../../evidence/recovery-20261207/opening-seam-elevation.json)
locates this problem where Cypress Bowl Road crosses the highway.

The newer [LidarBC point cloud record](../../assets/geodata/cypress-bowl-lidar-2025.json)
has the exact `.laz` URL, size and checksum. To reproduce the underlying
point-cloud window, put that file at `artifacts/temp/recovery/cypress-lidar-159711.laz`
and install `laspy==2.6.1` and `lazrs==0.7.0` into the pinned Python
environment. In a checkout where the output window does not already exist,
run this from the repository root:

```bash
tar -xOf evidence/recovery-20261207/cypress-bowl-lidar-159711-method.tar.gz \
  cypress-point-cloud.py | python3
```

The program verifies the downloaded file and prints its measurements. It
should report 396,345 returns retained inside the source-aligned window and
write them to `artifacts/temp/recovery/cypress-lidar-159711-window.npy`.
Keep both the raw cloud and the generated window out of the game and Git.

### Locate CanElevation tiles along the Calgary route

First compile the [Calgary source inputs](#include-calgary-in-the-offline-build-g02-g03-g19-g22-g24)
into `artifacts/temp/world-build-calgary`. Download the 461 MB tile index once
and keep it in `artifacts/temp/` for later runs. The planner checks the
exact size and SHA-256 from the [source ledger](../../assets/geodata/canelevation-copc-index.json).

```bash
curl --fail --show-error --silent --max-time 600 \
  --header 'If-Match: "e1a3e2377f3142faad70252a7e0b45b6-55"' \
  --output artifacts/temp/canelevation-tiles.gpkg \
  https://canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com/pointclouds_nuagespoints/Index_LiDARtiles_tuileslidar.gpkg

python3 tools/geodata/plan_copc_acquisition.py \
  --build artifacts/temp/world-build-calgary \
  --index artifacts/temp/canelevation-tiles.gpkg \
  > artifacts/temp/calgary-copc-plan.json
```

The plan lists the cloud ID, URL and affected chainage intervals for
each intersecting footprint. To plan a smaller window, add `--from-m 7913.866
--to-m 8500`; this should list `nrcan-copc:64049`. The report separates
indexed and unindexed centreline distance. It does not establish that a
cloud contains pavement, that it covers the shoulders, or that this is
the only catalogue for an unindexed interval. If a footprint is invalid,
the planner reports it rather than trying to repair it.

### Group surveys around structure contacts

Build with [both provincial road archives](#scan-structures-between-towns)
and use the same pinned tile index as the preceding command. To plan the
Calgary connector alone, run:

```bash
python3 tools/geodata/plan_copc_acquisition.py \
  --build artifacts/temp/world-build-calgary-crossings \
  --index artifacts/temp/canelevation-tiles.gpkg \
  --structure-survey --from-m 1066853.448304168 \
  > artifacts/temp/calgary-connector-survey.json
```

Remove `--from-m` and its value to plan the whole first-release route.
Under `structureSurvey.windows`, each job groups contacts whose 50 m
context intervals touch or overlap. `contacts` gives the original road
and structure record IDs. `footprints` gives cloud IDs you can look up
in the top-level `sources` list. `unindexedWindowsMetres` shows where
you need to check another catalogue. If a job exceeds the sampler's
2,000 m limit, sample it in smaller windows.

The [pinned connector plan](../../evidence/recovery-20261207/calgary-structure-survey-plan.json)
groups nine points into five windows. Finding a cloud footprint at a
contact does not prove that the cloud contains a return from either road.

### Sample a CanElevation COPC window

Use this for Cloud Optimized Point Clouds (`.copc.laz`), not regular
LidarBC LAZ files. Install the pinned Python dependencies. For one
repeatable window, the source identity and full-object size are already
known. The cache stores the small byte ranges that laspy needs:

```bash
python3 tools/geodata/sample_copc_road_window.py \
  --interval 8244 8292 --half-width 6 \
  --remote-cloud 64049 '"87ce30b928d42411d33e9120291ec8c2-31"' 258198882 \
  https://canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com/pointclouds_nuagespoints/BC/Lower_Mainland_2016/bc_092g035_1_3_3_xyes_8_utm10_2018.copc.laz \
  --range-cache artifacts/temp/copc-ranges \
  --output artifacts/temp/nrcan-64049-window
```

For another tile, use the URL from the plan and obtain its exact `ETag`
and `Content-Length` with `curl -I`. Keep the literal double quotes in
the ETag. If querying the Calgary branch, add `--calgary-build
artifacts/temp/world-build-calgary` so the sampler follows the compiled
approach rather than Ottawa-v2 east of the branch. Use a new output
directory each time. Run one writer per cache. The remote reader fails
if the source changes or exceeds its per-object download cap; it does
not fall back to downloading the whole object.

If the entire source file is already available, use `--cloud` instead
of `--remote-cloud` and omit `--range-cache`. This example expects the
[pinned local file](../../evidence/recovery-20261207/cypress-nrcan-64049.json):

```bash
python3 tools/geodata/sample_copc_road_window.py \
  --interval 8244 8292 --half-width 6 \
  --cloud 64049 cf67415392891d8d176188888780de5189ed5f6776dd87a890f6c84f242fc84d artifacts/temp/nrcan-64049.copc.laz \
  --output artifacts/temp/nrcan-64049-local-window
```

Inspect `manifest.json` in the new output directory. For this example,
it lists 7,452 retained returns and an unverified vertical datum. The
array is identical in the local and remote checks. A local read records
the whole-file SHA-256. A remote read records the URL, strong ETag,
size and hashes of the bytes used by [laspy's spatial reader](https://laspy.readthedocs.io/en/latest/api/laspy.copc.html).
The height column is raw native Z, not a road profile. Do not compare
absolute heights from files with an unverified vertical datum or pass
these arrays to the LidarBC fitter. Keep the index, range cache, source
files and generated arrays out of Git and the game.

### Audit LiDAR returns within a road window

Run this offline after sampling one or more clouds. Provide the output
directory from the sampler and the original SHA-256 of its `manifest.json`.
This example checks the federal Cypress window from the previous section.

```bash
python3 tools/geodata/audit_lidar_returns.py \
  --window artifacts/temp/nrcan-64049-window \
  --sha256 YOUR_WINDOW_MANIFEST_SHA256 \
  --interval 8258 8280 --step-m 2 --centre-half-width-m 3
```

Replace `YOUR_WINDOW_MANIFEST_SHA256` with the pinned manifest hash. Adjust
`--window` if the sampler used a different output path. The command
prints one JSON report. Each 2 m interval reports return counts and
native height ranges on the left, centre and right of the route line.
A `null` range means there were no returns of that class in that band.

The report keeps clouds and their vertical datums separate. Class 2 means
the source classified the point as ground, not pavement. Missing returns
do not prove the road is absent, and the report does not certify collision
or playable distance.

### Inspect returns at the first Calgary approach contacts

Use a [Calgary build with both provincial road archives](#scan-structures-between-towns).
From the repository root, run the following in the pinned Python environment.
The range reader downloads only the requested part of the cloud. Change
`window` to a new directory if that output already exists.

```bash
window=artifacts/temp/calgary-first-structure-sample
python3 tools/geodata/sample_copc_road_window.py \
  --calgary-build artifacts/temp/world-build-calgary-crossings \
  --interval 1068640 1068740 --half-width 15 \
  --remote-cloud 196301 '"8138d72a1bd70bfe1d91524a0aba6369-38"' 315277739 \
  https://canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com/pointclouds_nuagespoints/NRCAN/Calgary_West_utm11_2020/AB_Calgary2020_20201004_NAD83CSRS_UTM11_1km_E7070_N56630_CLASS.copc.laz \
  --range-cache artifacts/temp/copc-ranges --output "$window"
sha256sum "$window/manifest.json"
```

The sampler writes the route and cloud identities to `manifest.json`.
Run `audit_lidar_returns.py` as in the preceding section, using this
directory and the displayed manifest hash, `--interval 1068640 1068740`,
`--step-m 2` and `--centre-half-width-m 3`. The [recorded audit](../../evidence/recovery-20261207/calgary-connector-structure-returns.json)
retained 174,037 returns. Its first contact bin (1,068,682 to 1,068,684 m)
has no ground-class returns in the sampled band. The file's vertical
datum is unverified, so the audit does not establish the height or
vertical order of either road.

The [second Calgary window](../../evidence/recovery-20261207/calgary-second-structure-window.json)
uses the same two commands. Set the interval to `1070350.869060315
1070466.8667271552` in both and use object `196302` with the URL, ETag
and byte length in the evidence. Neither contact bin has centre-band
ground returns. Keep raw heights separate even though the project-level
metadata lists CGVD2013: this object's LAS header specifies only a
horizontal CRS.

### Sample the Metro Vancouver archive at Cypress Bowl

Use the pinned Python environment. The [Metro Vancouver 2022 catalogue][metro]
provides a ZIP archive of LAS tiles. The sampler streams only the named tile
using checked HTTP range requests. Allow about 500 MB for the Cypress cache;
the script does not download the complete 18.14 GB archive.

```bash
python3 tools/geodata/sample_metro_vancouver_road_window.py \
  --tile 484500_5466000.las --interval 8220 8320 --half-width 22 \
  --range-cache artifacts/temp/metro-2022-ranges \
  --output artifacts/temp/metro-2022-cypress

python3 tools/geodata/audit_lidar_returns.py \
  --window artifacts/temp/metro-2022-cypress \
  --sha256 a9f12c8b1d19cb4b1f795a449ff4e3bfb1656298d5ae76bada57de89611b794f \
  --interval 8258 8280 --step-m 2 --centre-half-width-m 3
```

The sampler prints the manifest SHA-256 and the number of retained returns.
This window contains 31,900 returns. Use a new output directory on repeat
runs and keep one writer per cache. Use the printed manifest hash for a
different window. If the selected tile does not contain the full window,
the sampler fails instead of reporting a partial scan as complete.

Heights remain in Metro Vancouver's CGVD28GVRD2018 datum. Do not mix them
with CanElevation or LidarBC heights without a verified datum conversion.
The [Cypress comparison](../../evidence/recovery-20261207/cypress-metro-vancouver-2022.json)
does not establish pavement beneath the deck.

[metro]: https://open-data-portal-metrovancouver.hub.arcgis.com/content/e7044067fc2e4e6499558b33030bcd17

### Check LidarBC where the CanElevation index has gaps

Run from the repository root with the pinned Python environment and a
Calgary compiler output. Use `acquire` once per route window (at most
25 km); it queries the provincial index without downloading point clouds.
This example checks the first 12 km of a federal index gap near Ashcroft.

```bash
python3 tools/geodata/plan_lidarbc_acquisition.py acquire \
  --build artifacts/temp/world-build-calgary \
  --from-m 286685.418 --to-m 298685.418 \
  --output artifacts/temp/lidarbc-ashcroft
```

The command prints the number of selected footprints and the snapshot
manifest's SHA-256. Keep the three files in the new directory. Use the same
directory and printed hash on later offline runs. To measure what LidarBC
adds, pass a local CanElevation plan for a window covering the same route
interval and its SHA-256. Omit both `--copc-plan` options for a LidarBC-only
report.

```bash
snapshot=artifacts/temp/lidarbc-ashcroft
copc=artifacts/temp/calgary-copc-plan.json
python3 tools/geodata/plan_lidarbc_acquisition.py plan \
  --build artifacts/temp/world-build-calgary \
  --snapshot "$snapshot" --sha256 "$(sha256sum "$snapshot/manifest.json" | cut -d ' ' -f1)" \
  --copc-plan "$copc" --copc-plan-sha256 "$(sha256sum "$copc" | cut -d ' ' -f1)" \
  > artifacts/temp/lidarbc-ashcroft-plan.json
```

For a shared or restored snapshot, compare against the original printed
hash instead of trusting a newly computed one. The plan lists candidate
cloud IDs, indexed and unindexed chainage, and how much of the federal gap
each index leaves unresolved. An indexed footprint does not establish
point returns, pavement, shoulders, deck height or collision. Verify the
individual cloud's reuse terms and height datum before using it.

### Compile the Cypress Bowl research ribbon

Use the compiler prerequisites listed above, including the pinned LAZ reader
in `requirements.txt`. Download the [west point cloud](../../assets/geodata/cypress-bowl-lidar-overlap-2025.json),
the [east point cloud](../../assets/geodata/cypress-bowl-lidar-2025.json),
and the [CGG2013a geoid raster](https://cdn.proj.org/ca_nrc_CGG2013an83.tif).
The source records give the cloud URLs and hashes. The geoid raster converts
elevations above the height datum to heights above the WGS84 ellipsoid.
Put the three files in `artifacts/temp/cypress-inputs` as `159031.laz`,
`159711.laz`, and `ca_nrc_CGG2013an83.tif`.

From the repository root, run the following commands. Use a new name for
`artifacts/temp/cypress-window` if it already exists.

```bash
python3 tools/geodata/sample_lidar_road_window.py \
  --interval 7750 8280 --half-width 6 \
  --cloud 159031 879b8cb1dec05de87b2c90a8ed7c989c524c08a9425cb6b6da3420a075168c91 artifacts/temp/cypress-inputs/159031.laz \
  --cloud 159711 3587e7f69fa604ea868bcd1d59a8c30fa1e1df68928f2199bc8fd020aaee39d0 artifacts/temp/cypress-inputs/159711.laz \
  --output artifacts/temp/cypress-window

python3 tools/geodata/compile_world.py \
  --output artifacts/temp/world-build-cypress \
  --cache artifacts/temp/world-compiler-cache \
  --cypress-window artifacts/temp/cypress-window \
  --geoid artifacts/temp/cypress-inputs/ca_nrc_CGG2013an83.tif
```

The compiler verifies the input hashes before it uses the cache. A
successful run reports `480.803 m fitted road ribbon` and `0 m verified
or playable`. `cypress-research/manifest.json` lists the two road-only
meshes and their fitted heights, grades and crossfalls. Both use the same
station at the old endpoint. The first mesh starts inside the existing
excerpt; its west end is not joined to the packaged road.

The ribbon stops at 8,256.803 m, before the section with no ground-class
returns beneath the overpass. It has no verified lane edges, shoulder,
terrain or collision. It is not a browser package.

### Compare the Cypress road fit with the packaged excerpt

Complete the two Cypress commands above first. Also generate the
22-metre half-width `cypress-lidar-159711-window.npy` using the
single-cloud command in [Acquire LiDAR for one route window](#acquire-lidar-for-one-route-window).
The wider window includes returns beside the highway and beneath the
crossing where the scanner could see the ground.

Run this from the repository root:

```bash
python3 tools/geodata/audit_cypress_join.py \
  --research artifacts/temp/world-build-cypress/cypress-research \
  --fit-window artifacts/temp/cypress-window \
  --covered-window artifacts/temp/recovery/cypress-lidar-159711-window.npy \
  > artifacts/temp/cypress-join-audit.json
```

The JSON should report 36 overlap stations and a final fitted height
about 0.97 m above the packaged profile. A separate comparison with the
original elevation raster distinguishes the observed height from the
old profile's smoothing. The edge checks report counts and height
differences on both sides of the fit, out to the packaged half-width of
4.6 m. These bands are not surveyed lane edges. The crossing section lists
raw heights in two-metre steps along the highway; a `null` range means
there are no returns in that category, not that the elevation is zero.
The audit changes no route, game assets, collision or playable distance.

### Build and test the Cypress reconstruction preview

Generate `artifacts/temp/cypress-window` with the two-cloud command in
[Compile the Cypress Bowl research ribbon](#compile-the-cypress-bowl-research-ribbon).
Generate `artifacts/temp/recovery/cypress-lidar-159711-window.npy` with the
single-cloud command in [Acquire LiDAR for one route window](#acquire-lidar-for-one-route-window).
Use the pinned Python environment, Node 24 and the installed project
dependencies. Neither downloaded cloud belongs in Git.

```bash
OUT=artifacts/temp/cypress-preview-v1
python3 tools/geodata/compile_cypress_preview.py \
  --fit-window artifacts/temp/cypress-window \
  --wide-returns artifacts/temp/recovery/cypress-lidar-159711-window.npy \
  --cache artifacts/temp/world-compiler-cache \
  --output "$OUT"
TCR_CYPRESS_OUTPUT="$OUT" npm test -- --silent=false tests/cypress-reconstruction.test.ts
```

Use a new `OUT` directory for a repeat build. The compiler prints a manifest
hash and the two cached mesh builds should match the first build byte for
byte. The headless test uses the game's tile loader and Rapier to drive
across the join. It also checks that the road mesh passed to rendering is
the same one installed for collision.

`preview/` contains 8,384 m from Horseshoe Bay; `fixture/` isolates the
160 m around the crossing for browser testing. The fixture's local zero
means 8,224 m from Horseshoe Bay, not the start of the campaign. The
compiler estimates the hidden pavement from exposed LiDAR returns on
either side, blends the corrected approach into the existing route, and
builds both tiles with the same road profile. The upper deck and real-world
clearance are not modelled. Neither package is a release asset.

With Playwright Chromium installed, use the same `OUT` value to drive,
save and reload through the browser, and check that a missing tile blocks
startup:

```bash
bash tools/geodata/verify_cypress_preview.sh "$OUT"
```

The script uses an isolated preview port and prints the folder containing
the build manifest, browser report and captures. It waits for the shared
browser lock before launching; exit code 75 means the browser did not run.
On a workstation with an active hardware-accelerated display, repeat as
`TCR_CHROMIUM_GPU=1 bash tools/geodata/verify_cypress_preview.sh "$OUT"`.
The default public route and existing saves are not modified.

#### Extend the offline preview east of Cypress

If the Calgary build contains `first-release/estimated-grade/`, pass it
to the same compiler with `--calgary-build`. This extends `preview/`
from 8,384 m to 10,240 m without changing the original `fixture/`.
The compiler matches the existing Cypress height and slope, then blends
into the estimated grade over 120 m. It stops before the next mapped
bridge and rejects an unverified crossing in the added span.

```bash
OUT=artifacts/temp/cypress-east-v1
python3 tools/geodata/compile_cypress_preview.py \
  --fit-window artifacts/temp/cypress-window \
  --wide-returns artifacts/temp/recovery/cypress-lidar-159711-window.npy \
  --calgary-build artifacts/temp/world-build-calgary-crossings \
  --cache artifacts/temp/world-compiler-cache \
  --output "$OUT"
TCR_CYPRESS_OUTPUT="$OUT" TCR_CYPRESS_EAST=1 npm test -- --silent=false tests/cypress-reconstruction.test.ts
```

The east mesh preserves the source bends and joins both pavement edges at
each bend. It rejects folded road or shoulder triangles before packaging.
The headless test checks both sides of the road, including at 8,612 m.
It loads the tiles through the game, drives from 7,700 m past 10,228 m
in Rapier, and checks wheel contact at the underpass and the new seam.

Run `bash tools/geodata/verify_cypress_preview.sh "$OUT" --east` to test
driving, saving and reloading across the 8,384 m join in Chromium. The
160 m browser slice starts at 8,336 m; it does not reach the 8,612 m bend.
Omit `--east` to retest the original 8,272 m seam.

The [next bridge observation](../../evidence/recovery-20261207/next-bridge-and-canyon-sources.json)
records the licensed point cloud and its checksum. With the downloaded
cloud at `artifacts/temp/cypress-inputs/159712.laz`, run the source-aligned
sampler from the repository root:

```bash
python3 tools/geodata/sample_lidar_road_window.py \
  --interval 10248 10416 --half-width 18 \
  --cloud 159712 558450acb04131f5a5d6c020e81bc66f8cffec09757c7ef15010e6b063e8d84e artifacts/temp/cypress-inputs/159712.laz \
  --output artifacts/temp/cypress-next-bridge
```

The output manifest should report 173,744 retained returns. Use the
[return audit](#audit-lidar-returns-within-a-road-window) with `--interval
10248 10416 --step-m 4 --centre-half-width-m 3` to inspect the three bands.
Keep the observed return layer separate from the estimated deck; this
command does not measure underside clearance or generate road.

### Generate estimated grades to Calgary

First complete the [Calgary provincial structure scan](#include-calgary-in-the-offline-build-g02-g03-g19-g22-g24)
and [acquire the terrain blocks and geoid grid](#generate-terrain-for-the-calgary-trip-g02-g03-g19-g22).
If the scanned Calgary build already exists, reuse it:

```bash
python3 tools/geodata/compile_calgary_grade.py \
  --calgary-build artifacts/temp/world-build-calgary-crossings \
  --terrain-block-cache artifacts/temp/mrdem-terrain-blocks \
  --geoid "$HOME/Downloads/ca_nrc_CGG2013an83.tif" \
  --cache artifacts/temp/world-compiler-cache \
  --output artifacts/temp/calgary-grade-v1
```

If compiling the full offline world in a single command instead, pass
`--calgary-estimated-grade` to `compile_world.py` with the BC and Alberta
road archives, `--terrain-block-cache` and `--geoid`. Look for
`first-release/estimated-grade/manifest.json` in that output.

The compiler retains the highway and Calgary connector's source vertices
and 25 km checkpoint stations. It keeps ground observations separate
from estimated road heights. Where a mapped crossing or a structure
lacks a usable road profile, it estimates height from adjoining
approaches, not from pixels inside the missing span. The manifest lists
large grade corrections by source road ID and distance along the route.
Use those entries to prioritize cut, fill and structure review. These
44 profile tiles are not meshes and add no verified collision or playable
distance. Do not publish them to the game.

### Check estimated road meshes against the terrain

Build the Calgary inputs using `compile_world.py` with
`--calgary-estimated-grade`. This creates the matching road profiles and
native terrain patches. Then choose a window of at most 2,000 m and
give its start, tile boundary and end in metres from Horseshoe Bay. For
example, the first grade-review window east of Cypress is near km 16.1:

```bash
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build artifacts/temp/world-build-calgary-crossings \
  --window 15850 16100 16350 \
  --cache artifacts/temp/world-compiler-cache \
  --output artifacts/temp/road-window-16100
```

Use a new output directory to repeat the check. It writes two road-only
meshes using the game's road-strip builder, plus `manifest.json`.
The compiler joins the offset edges at the original grade stations
before it splits the mesh into tiles. A split beside a bend does not
become a new corner or change the source grade.
The manifest lists joined-edge error, reversed or degenerate triangles,
missing samples, and the difference between native terrain and estimated
road triangles at three lateral positions per station. A positive
`terrainMinusRoadMetres` means the intact terrain is above the road.
The report also includes relevant grade corrections and structure contacts
by source road ID. Keep the terrain patches and road surfaces separate.

The output is for inspection, not direct loading in the game. Matching
seams do not make a mesh usable if the road is buried, unsupported or
folded. The terrain comparison does not measure deck clearance or prove
continuous coverage between probes.

#### Test the first bridge east of Cypress in Rapier

Use the same Calgary build, Node 24 and pinned geodata dependencies.
First [sample the next bridge's LiDAR window](#extend-the-offline-preview-east-of-cypress).
Pass that observation directory and the checksum of its manifest.
Generate a fresh road window, then run the opt-in test:

```bash
BUILD=artifacts/temp/world-build-calgary-crossings
LIDAR=artifacts/temp/cypress-next-bridge
OUT=artifacts/temp/calgary-cypress-bridge-window
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$BUILD" --window 10248 10320 10416 \
  --cache artifacts/temp/world-compiler-cache --output "$OUT" \
  --lidar-bridge-window "$LIDAR" d1e27e9a589a58472cfbf6937f80ee044b9f4edd2f1e8ce900af71947b1bab8a
TCR_CALGARY_ROAD_WINDOW="$OUT" TCR_CALGARY_WORLD_BUILD="$BUILD" \
  npm test -- --silent=false tests/calgary-bridge-window.test.ts
```

The compiler checks that the single-return LiDAR layer agrees with a
separate deck estimate. The report keeps the raw-return summaries,
original grades and fitted heights distinct in `lidarBridgeGrade`.
The fit does not move the route or change the native terrain.

The test verifies the mesh hashes, installs the road and native terrain
as separate colliders, and drives down the centre through the bridge
and a local physics origin shift. It reports the distance, wheel contact
and minimum difference between deck and terrain height.
Omit `--lidar-bridge-window` and use a fresh `OUT` to reproduce the
original approach failure. Neither run establishes browser loading,
full-width approach coverage or real clearance under the bridge.

#### Load the first bridge in the browser pilot

Use the same `BUILD` and `LIDAR` as the Rapier check. Start the mesh
24 m earlier this time to give the browser fixture a physical approach
behind its local start. Use two new output directories:

```bash
CACHE=artifacts/temp/world-compiler-cache
WINDOW=artifacts/temp/cypress-bridge-with-start-support
FIXTURE=artifacts/temp/cypress-bridge-browser
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$BUILD" --window 10224 10320 10416 \
  --cache "$CACHE" --output "$WINDOW" \
  --lidar-bridge-window "$LIDAR" d1e27e9a589a58472cfbf6937f80ee044b9f4edd2f1e8ce900af71947b1bab8a
python3 tools/geodata/compile_calgary_bridge_fixture.py \
  --calgary-build "$BUILD" --road-window "$WINDOW" \
  --road-window-sha256 "$(sha256sum "$WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  --cache "$CACHE" --output "$FIXTURE"
TCR_CALGARY_BRIDGE_FIXTURE="$FIXTURE" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
bash tools/geodata/verify_cypress_preview.sh "$FIXTURE" --bridge
```

The compiler writes two tiles under `fixture-bridge/world/`. It checks
the full road and verge against native terrain triangles. It lowers
conflicting terrain only on the approaches and rejects cuts deeper
than 1.5 m, cuts below the mapped deck, and cuts at the terrain boundary.
The report lists the cuts and the minimum remaining separation.
The verge and cuts are estimates; they do not establish real pavement
edges, abutments, or underside clearance.

The Chromium check drives past the deck, shifts the physics origin,
saves and reloads, then checks that denying the second tile blocks
startup. The command does not change `public/` or the default `dist/`.

#### Extend the headless fixture across a terrain-patch boundary

In the road-window command, use `--window 10224 10320 10960`. Use fresh
`WINDOW` and `FIXTURE` directories and pass `--end-m 10960` to the
fixture compiler. The output contains 712 m from the same local zero
and still splits the road at canonical chainage 10,320 m.

```bash
TCR_CALGARY_BRIDGE_EAST_FIXTURE="$FIXTURE" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
```

The compiler checks the native patch edges in a common frame before
sharing their vertices. It rejects a missing or mismatched patch rather
than stretching terrain across the gap. The larger fixture is for the
headless test; keep the original 168 m fixture for `--bridge` in Chromium.

#### Drive across the old Cypress preview endpoint

To start west of the old preview endpoint at 10,240 m, use the same
`BUILD`, `LIDAR` and `CACHE` as the bridge example. Run from the
repository root with Node 24 and the pinned Python dependencies:

```bash
APPROACH_WINDOW=artifacts/temp/cypress-bridge-approach-window
APPROACH=artifacts/temp/cypress-bridge-approach
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$BUILD" --window 10176 10320 10960 \
  --cache "$CACHE" --output "$APPROACH_WINDOW" \
  --lidar-bridge-window "$LIDAR" d1e27e9a589a58472cfbf6937f80ee044b9f4edd2f1e8ce900af71947b1bab8a
python3 tools/geodata/compile_calgary_bridge_fixture.py \
  --calgary-build "$BUILD" --road-window "$APPROACH_WINDOW" \
  --road-window-sha256 "$(sha256sum "$APPROACH_WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  --cache "$CACHE" --start-m 10200 --end-m 10960 --output "$APPROACH"
TCR_CALGARY_BRIDGE_APPROACH_FIXTURE="$APPROACH" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
```

The focused test should report `fixture-bridge-approach`, reach at least
10,948 m, and show `minimumPreviewEndWheels: 4`. The fixture uses one
height datum and verge model throughout. Its local zero is 10,200 m
from Horseshoe Bay, with 24 m of road behind it for the starting grid.
It overlaps the earlier preview but does not connect to it.

To check the seam, save and reload, and adjacent-tile failure in
Chromium, run:

```bash
bash tools/geodata/verify_cypress_preview.sh "$APPROACH" --approach
```

This runs two browser tests on an isolated build. Read both results:
blocking startup on a missing tile does not count as a passed drive.

#### Test loading a third tile while driving

Reuse `BUILD`, `WINDOW` and `CACHE` from the 10,960 m fixture. With Node 24
and the pinned Python dependencies, run from the repository root:

```bash
HANDOFF=artifacts/temp/cypress-bridge-handoff
python3 tools/geodata/compile_calgary_bridge_fixture.py \
  --calgary-build "$BUILD" --road-window "$WINDOW" \
  --road-window-sha256 "$(sha256sum "$WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  --cache "$CACHE" --end-m 10960 --handoff-seam-m 10800.087028379352 \
  --output "$HANDOFF"
TCR_CALGARY_HANDOFF_FIXTURE="$HANDOFF" \
  npm test -- --silent=false tests/cypress-tile-handoff.test.ts
```

Look for three tile descriptors under `fixture-bridge-handoff/world/`.
The extra split uses an existing mesh vertex; it does not change the
alignment, grade or cuts. To check determinism, repeat with a new
`HANDOFF` directory and the same cache, then compare both output trees.

Three tests should pass:

- `complete` crosses both seams with at most two tiles installed at once.
- `missing-east` returns 404 for tile 3 and stops with tile 2 still installed.
- `parked-rival` rejects the handoff while a Rapier body occupies tile 1.
  After removing the body and releasing its collision pin, the test
  crosses the second seam within the same two-tile budget.

The last case supplies the occupied road interval explicitly. It does
not yet measure moving actors' swept footprints or run during the
campaign. These are headless tests with a render-resource stub, not
browser acceptance.

#### Compare the preview end with the bridge approach

Generate `artifacts/temp/cypress-east-v1` and the bridge research `WINDOW`
with the 10,960 m endpoint using the preceding steps. Compare the paved
edges at canonical chainage 10,240 m:

```bash
PILOT=artifacts/temp/cypress-east-v1/preview/world/stream-pilot
REPORT=artifacts/temp/cypress-bridge-join.json
python3 tools/geodata/audit_cypress_bridge_join.py \
  --preview-pilot "$PILOT" \
  --preview-pilot-sha256 "$(sha256sum "$PILOT/manifest.json" | cut -d ' ' -f 1)" \
  --road-window "$WINDOW" \
  --road-window-sha256 "$(sha256sum "$WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  > "$REPORT"
```

The report checks the exported mesh edges, not just the centreline. It
compares the original edges and then applies an approximate height-datum
offset for diagnosis. Read the two `status` values; a successful command
can still report `FAIL` at the 2 mm edge limit. Even `PASS` would not check
the verge, terrain, or driveable coverage. The bridge's bootstrap starts at
10,248 m; this check uses the research mesh that extends west of it.

#### Check the verge and terrain at the same join

Build the continuous east preview and the [earlier-start bridge fixture](#drive-across-the-old-cypress-preview-endpoint).
Keep the fixture's original `APPROACH_WINDOW` directory. With the pinned
Python dependencies, run:

```bash
PILOT=artifacts/temp/cypress-east-v1/preview/world/stream-pilot
python3 tools/geodata/audit_cypress_surface_overlap.py \
  --preview-pilot "$PILOT" \
  --preview-pilot-sha256 "$(sha256sum "$PILOT/manifest.json" | cut -d ' ' -f 1)" \
  --approach "$APPROACH" \
  --approach-sha256 "$(sha256sum "$APPROACH/manifest.json" | cut -d ' ' -f 1)" \
  --road-window "$APPROACH_WINDOW" \
  > artifacts/temp/cypress-surface-overlap.json
```

Read `surfacesAfterApproximateDatumAlignment` for the pavement and
verge edges. `terrainTransect` gives the difference between the
exported terrain triangles at 51 points across the road. A positive
difference means the approach terrain is higher; `null` means at
least one mesh has no triangle at that point. The offset is for
comparison only. The command does not move or join meshes.

To check a wider region for an approach cut, repeat the bridge
compilation with fresh output folders. Set `--window 9960 10320 10960`
for the road window and `--start-m 9984` for the fixture, keeping the
same LiDAR input and `--end-m 10960`. The fixture should pass the full
road and verge clearance check within the 1.5 m cut limit. Use the new
fixture output as `TCR_CALGARY_BRIDGE_WEST_FIXTURE`:

```bash
TCR_CALGARY_BRIDGE_WEST_FIXTURE="$WEST_FIXTURE" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
```

Set `WEST_FIXTURE` to the directory passed to the fixture compiler's
`--output`. The `fixture-bridge-west` case should drive from 9,992 m
past the old preview endpoint at 10,240 m and the tile split at
10,320 m. A fixture starting at 9,584 m (window starting at 9,560 m)
needs a 1.637 m cut at the verge near 9,670 m, so the compiler
rejects it. Neither fixture connects to the Horseshoe Bay preview.

#### Rebuild and drive the native terrain join

Use Node 24 and the pinned Python geodata dependencies. Set `PREVIEW`
to the output of the east preview build and `WEST_FIXTURE` to the
9,984 m bridge fixture output from the previous section. Set
`CALGARY_BUILD` to the matching offline world build (its
`first-release/terrain` directory holds the source patches). Set `GEOID`
to the local pinned CGG2013a GeoTIFF.

From the repository root, generate the long Rapier fixture and the
shorter Chromium fixture in new directories:

```bash
JOIN_ROOT=$(mktemp -d artifacts/temp/cypress-terrain-join.XXXXXXXX)
PILOT="$PREVIEW/preview/world/stream-pilot"
inputs=(--preview "$PREVIEW"
  --preview-pilot-sha256 "$(sha256sum "$PILOT/manifest.json" | cut -d ' ' -f 1)"
  --approach "$WEST_FIXTURE"
  --approach-sha256 "$(sha256sum "$WEST_FIXTURE/manifest.json" | cut -d ' ' -f 1)"
  --calgary-build "$CALGARY_BUILD" --geoid "$GEOID")
python3 tools/geodata/compile_cypress_terrain_join.py "${inputs[@]}" --output "$JOIN_ROOT/long"
python3 tools/geodata/compile_cypress_terrain_join.py "${inputs[@]}" --start-m 10128 --output "$JOIN_ROOT/short"
```

Each command should write `manifest.json` and `fixture-join/world`.
The manifest reports the pavement, verge and terrain edge gaps and the
maximum approach cut. The compiler uses one shared terrain grid with
legacy heights on the west and native MRDEM on the east. It keeps ground
beneath the mapped deck unchanged and rejects any further clearance
cut over 1.5 m. The pavement, verge and blend are estimates, not survey data.

Run the long fixture in Rapier and the short fixture in Chromium:

```bash
TCR_CYPRESS_TERRAIN_JOIN="$JOIN_ROOT/long" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
bash tools/geodata/verify_cypress_preview.sh "$JOIN_ROOT/short" --join
```

Rapier should cross the 10,240 m split in both directions and keep four
wheels grounded at the checked transition and deck. Chromium must cross
the split and deck, save and reload, and refuse to start when the next
tile is missing. Run hardware Chromium separately with `TCR_CHROMIUM_GPU=1`
and a valid `DISPLAY`. Neither command installs the join in the default game.

#### Drive from Horseshoe Bay through the rebuilt join

Use the same `inputs` array and `JOIN_ROOT` from the preceding section.
Set `BLOCK_CACHE` to the directory passed to `compile_world.py
--terrain-block-cache`, not its ETag subdirectory. It must contain the
native MRDEM blocks used by the Calgary terrain build.

```bash
TERRAIN_MANIFEST="$CALGARY_BUILD/first-release/terrain/manifest.json"
python3 tools/geodata/compile_cypress_terrain_join.py "${inputs[@]}" \
  --opening-block-cache "$BLOCK_CACHE" \
  --opening-terrain-sha256 "$(sha256sum "$TERRAIN_MANIFEST" | cut -d ' ' -f 1)" \
  --output "$JOIN_ROOT/opening"

TCR_CYPRESS_NATIVE_OPENING="$JOIN_ROOT/opening" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
bash tools/geodata/verify_cypress_preview.sh "$JOIN_ROOT/opening" --opening
```

The generator writes `fixture-opening/world` and a manifest for
0–10,960 m. The source cache stays offline. It rejects missing or
changed source blocks, uncovered pavement and verge, and any additional
clearance cut over 1.5 m. Near Horseshoe Bay it samples the existing
reconstruction rather than using unmodified native heights.

The Rapier test starts at 0 m and drives beyond the 10,240 m tile
boundary and the east bridge. The browser verifier normally checks
departure, save/reload and missing-tile protection. Set
`TCR_CYPRESS_OPENING_BOUNDARIES=1` to also drive across the old cutoff,
Cypress Bowl underpass, tile seam and east bridge on the same package:

```bash
TCR_CYPRESS_OPENING_BOUNDARIES=1 TCR_PREVIEW_PORT=4392 \
  bash tools/geodata/verify_cypress_preview.sh "$JOIN_ROOT/opening" --opening
```

For headed hardware Chromium on Linux, use a running desktop display
and set `TCR_CHROMIUM_GPU=1`. Use a dedicated port and run the browsers
one at a time. The two extra tests seed a new save near a crossing,
then drive across it and save and reload past it. They are not a single
uninterrupted browser drive. The opening uses two fixed resident tiles
and a bounded terrain band, with its own save namespace.

For a fresh free drive all the way from Horseshoe Bay, set
`TCR_CYPRESS_CONTINUOUS=1` on the same verifier. Allow up to 28 minutes
for the long case. It drives with normal keyboard input at actual
play time and saves near the end; it does not seed progress or retry
through a safety pause. To repeat a traffic pattern while still
starting at Horseshoe Bay, also set `TCR_CYPRESS_CONTINUOUS_SEED` to
the campaign seed from a previous run. A failed run attaches the last
available vehicle and campaign snapshot to its Playwright report.
See the [GTX departure](../../evidence/recovery-20261207/cypress-opening-continuous.json)
and the [SwiftShader traffic reproduction](../../evidence/recovery-20261207/cypress-opening-continuous-swift.json).

#### Build a local preview that opens directly on the longer route

Build the opening first so `JOIN_ROOT/opening/fixture-opening/world`
contains both tiles. From the repository root with Node.js 24 and the
locked npm packages installed, run:

```bash
TCR_CYPRESS_BUILD_ONLY=1 \
  bash tools/geodata/verify_cypress_preview.sh "$JOIN_ROOT/opening" --opening-preview
```

The script checks the route, terrain and tile hashes, then prints a
`Preview command`. Run that command and open the local URL Vite prints.
No `stream-pilot` flag is needed. The menu should show `10.96 km` and
say that Calgary is not driveable. The preview keeps its own saves.
Neither `public/` nor the standard `dist/` is changed. To run the
serial Chromium smoke tests, leave out `TCR_CYPRESS_BUILD_ONLY=1`.
This is a development build; do not use it for Cloudflare deployment.

#### Replay a save from a pilot test trace

Use Node 24, the Playwright Chromium bundled with the project, and
`unzip`. Start an isolated preview that matches the recorded dataset and
route checksum and includes the `tcr-restore:before-resume` diagnostic.
For example, reuse the build in `artifacts/temp/cypress-browser.sNF5JsXh/dist`:

```bash
TCR_BROWSER_DIST=artifacts/temp/cypress-browser.sNF5JsXh/dist \
  node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4363 --strictPort
```

In a second terminal at the repository root, set `TRACE` to the trusted
local Playwright trace. Select the `call@...` result for
`window.__tcr.snapshot()` taken after the save confirmation and before
reload. The historical failure uses `call@539`:

```bash
TRACE=artifacts/temp/cypress-browser.27HQDlXo/browser/cypress-reconstruction-G03-4fb0f-n-the-Horseshoe-Bay-opening-chromium/trace.zip
flock -E 75 -w 120 /tmp/blastline-browser.lock \
  node scripts/replay-pilot-save.mjs "$TRACE" \
    84a2d16987b928634da15109601db02ca66215a477713c7a174f9e9e9d073c42 call@539 \
    http://127.0.0.1:4363/
```

Use the matching hash and call ID if you select a different trace. The
script starts a disposable browser, encodes the snapshot with the game's
save code and selects Continue. `restoreDriftM` measures the body before
physics restarts. `current.lastImpact` and `current.lastStall` distinguish
contact and frame stalls during the resumed drive. A successful exit
does not imply the run was stall-free. Set `TCR_CHROMIUM_GPU=1` with a
working desktop display to check hardware rendering.

### Audit all Calgary mesh windows

Use the same offline build supplied to the single-window command. Run
the batch audit from the repository root with Node 24 and the pinned
geodata dependencies:

```bash
python3 tools/geodata/audit_calgary_road_batch.py \
  --calgary-build artifacts/temp/world-build-calgary-crossings \
  --cache artifacts/temp/world-compiler-cache \
  --output artifacts/temp/calgary-road-audit
```

The command covers the first-release route by default. Add `--interval
7900 27500` to audit only the approach through the first checkpoint.
The batch divides the interval into windows of at most 2,000 m without
moving checkpoint stations. Use `--jobs 1` to reduce local CPU use.
Run the audit separately from browser timing tests.

Open `manifest.json` in the output directory. Each window lists source
IDs and structure intervals. `BLOCKED` with `blockReason: mapped-structure`
means the window contains a bridge, tunnel, snowshed or unrecognized
structure type. It retains the mapped intervals and crossing contacts
but writes no ordinary mesh. Use the structure worklist to plan a
separate reconstruction. This does not block the isolated LiDAR tools.

For `GENERATED` windows, open the detailed report and check
`foldedTriangles` in the batch and `crossingContacts`, `gradeReviewWindows`
and `terrainComparison` before using the mesh. Exported road edges are
compared in one Earth-centred frame. The batch records `FAIL` for gaps
over 2 mm and `NOT RUN` if either window has no mesh. A successful
command does not certify any road.

`generatedWindowChainageMetres` counts source intervals for exported
windows, including meshes with unresolved findings. The collision and
playable counters stay at zero. Turn permissions remain in the source
worklists. Run with a new output directory and the same cache to reuse
unchanged geometry. The default game does not read these artifacts.

#### Find exposed road inside blocked windows

Use Python 3 and an audit of the full Calgary route. From the repository
root, set `ROAD_BATCH` to the directory produced by the batch audit
and `CALGARY_BUILD` to the source build you used for that audit:

```bash
CALGARY_BUILD=artifacts/temp/world-build-calgary-crossings
ROAD_BATCH=artifacts/temp/calgary-road-audit
ROAD_BATCH_SHA=$(sha256sum "$ROAD_BATCH/manifest.json" | cut -d ' ' -f 1)
python3 tools/geodata/screen_calgary_structure_gaps.py \
  --batch "$ROAD_BATCH" --batch-sha256 "$ROAD_BATCH_SHA" \
  --grade "$CALGARY_BUILD/first-release/estimated-grade" \
  --output artifacts/temp/calgary-structure-subwindows.json
```

Use a new output filename. The command checks that the profile matches
the pinned audit, then writes `candidateSubwindows` with original
chainage (distance along the route) and parent window IDs. It excludes
mapped structures, crossing contacts and flagged grades with a 42 m
planning margin. It also copies the checkpoint schedule without moving
any checkpoints.

Use the listed endpoints as inputs for the existing single-window
road and terrain checks. A listed span still needs full-width clearance,
support, and checks at both ends before packaging. Nothing in this
report changes the ordinary-road guard or can be loaded as game data.

To reproduce the km 17.699–19.069 trial, use the same build, Node 24,
and the pinned geodata environment. `CACHE` is the offline road-mesh
cache directory you supplied to the batch. The output directories
must not exist yet.

```bash
CACHE=artifacts/temp/world-compiler-cache
ROAD=artifacts/temp/calgary-exposed-17km-road
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY_BUILD" --cache "$CACHE" --output "$ROAD" \
  --window 17698.96462195179 18383.88557728068 19068.80653260957
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" --window "$ROAD" \
  --window-sha256 "$(sha256sum "$ROAD/manifest.json" | cut -d ' ' -f 1)" \
  --output artifacts/temp/calgary-exposed-17km-terrain
```

The [trial record](../../evidence/recovery-20261207/calgary-structure-gaps.json)
shows 42 shared terrain edges. In the terrain output's `manifest.json`,
`terrainAudit.maximumCutMetres` is 1.373 m and
`terrainAudit.maximumSurfaceAboveNative["0"].gapMetres` is 2.618 m for
the pavement. A cut-check pass does not verify support.

#### Build exposed road and terrain candidates from the batch

Use the same Calgary source build, the batch output from the preceding
section and its manifest SHA-256. This step needs the pinned Python
dependencies but no network. Point `CALGARY_BUILD` to the same path
you passed to `--calgary-build` and `ROAD_BATCH` to the batch output.

```bash
CALGARY_BUILD=artifacts/temp/world-build-calgary-crossings
ROAD_BATCH=artifacts/temp/calgary-road-audit
ROAD_BATCH_SHA=$(sha256sum "$ROAD_BATCH/manifest.json" | cut -d ' ' -f 1)
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" --batch "$ROAD_BATCH" --batch-sha256 "$ROAD_BATCH_SHA" \
  --output artifacts/temp/calgary-exposed --jobs 2
```

Use a new output directory. The tool preserves all source stations and
checkpoint boundaries. It skips mapped structures, unresolved crossings,
flagged grades and windows that already fail the sampled cut check.
For the rest it checks both the pavement and verge against native
terrain triangles. The build can succeed with rejected windows;
consult `windows` in the output `manifest.json` for each result.

On the [pinned build](../../evidence/recovery-20261207/calgary-exposed-batch.json),
81 windows built and 29 more failed the full-width cut check.
`builtWindowMetres` sums separate windows. It does not count joined or
drivable road. Both collision and continuously playable counters
should be zero. To rebuild a single audited window, replace
`--batch` and `--batch-sha256` with `--window` pointing to the
corresponding `window-NNNN` directory and `--window-sha256` from that
window's `reportSha256` in the input batch manifest.

To connect two adjacent windows, add `--adjacent-window` with the
following directory and its manifest hash. This uses one native
terrain grid under both windows, then splits at their common station.
For the pinned batch, use:

```bash
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" \
  --window "$ROAD_BATCH/window-0052" \
  --window-sha256 678faa4bc8bf56a576706f8def65494adb60442de40c6b710d717c74decf90d6 \
  --adjacent-window "$ROAD_BATCH/window-0053" c9b81e99e3a26c732a5544e6c3fc46bb8c6fd6515f6e5c3b252f6a2f12c182cc \
  --output artifacts/temp/calgary-exposed-join
```

The [adjacent-pair record](../../evidence/recovery-20261207/calgary-exposed-join.json)
gives the full report hash for km 100.000 to 103.846. Expect the common
station at km 101.923 and 31 terrain edges shared by the output tiles.
The tool rejects gaps, different source manifests and terrain that
does not cover both strips. This output is still offline and needs
support and collision tests before it can be used in a release.

#### Generate retaining fill beneath exposed road

Use the Python environment from `tools/geodata/requirements.txt` and
the output of `compile_calgary_exposed_fixture.py`. Pass `--batch`
for the directory containing all exposed candidates, or `--window`
for a single candidate directory. Both modes require the input
`manifest.json` checksum and a new output directory. From the repo root:

```bash
python3 tools/geodata/compile_calgary_roadbed.py \
  --batch artifacts/temp/calgary-exposed \
  --sha256 "$(sha256sum artifacts/temp/calgary-exposed/manifest.json | cut -d ' ' -f 1)" \
  --output artifacts/temp/calgary-retaining-fill
```

Read `windows` in the output manifest. `PASS` means the retaining fill
fits below the original pavement and verge and reaches at least 5 cm
into the repaired terrain across its entire footprint. `FAIL` identifies
an exposed candidate that could not pass those checks or needed more
than 3 m of fill depth. `NOT RUN` means the source batch did not build
that window; this includes every window blocked by a mapped structure.

The mesh represents a simplified vertical-sided fill, not a survey
or a measured embankment. It does not change any road, terrain or
checkpoints. Its top touches the pavement and verge, so do not install
it over those colliders. Exterior joins, rendering and driving still
need separate tests.

#### Load and drive the joined road in development

Use the same `CALGARY_BUILD` and `ROAD_BATCH` as for the join, the
joined output directory, and its manifest hash. Run from the repository
root with the pinned geodata Python environment and Node 24. These
commands use the two road windows and the joined mesh; they do not
need a new download or write to `public/`.

```bash
JOIN=artifacts/temp/calgary-exposed-join
PILOT=artifacts/temp/calgary-exposed-pilot
python3 tools/geodata/package_calgary_exposed_pilot.py \
  --build "$CALGARY_BUILD" --candidate "$JOIN" \
  --candidate-sha256 4aeb8f2e7ea435ab3742f6db783d35d78748ae38e201890a1014653a07e36e01 \
  --before "$ROAD_BATCH/window-0052" 678faa4bc8bf56a576706f8def65494adb60442de40c6b710d717c74decf90d6 \
  --after "$ROAD_BATCH/window-0053" c9b81e99e3a26c732a5544e6c3fc46bb8c6fd6515f6e5c3b252f6a2f12c182cc \
  --output "$PILOT"
TCR_CALGARY_EXPOSED_PILOT="$PILOT" npm test -- \
  --silent=false tests/calgary-exposed-pilot.test.ts
TCR_PREVIEW_PORT=4395 bash tools/geodata/verify_cypress_preview.sh \
  "$PILOT" --calgary-exposed
```

Use a fresh pilot output directory and an unused preview port. The
packager prints the manifest hashes. The Rapier test reports final
canonical stations and wheel contact for each direction. It starts from
rest inside each cap, not from a save. The browser check drives only
from the west end and verifies that startup rejects a missing second
tile. See the [verification record](../../evidence/recovery-20261207/calgary-exposed-pilot.json)
for the exact GTX and SwiftShader runs. The fixture uses metres
relative to canonical km 100 and retains the source checkpoint
coordinate. It neither tests checkpoint recovery nor connects to
Horseshoe Bay.

#### Test three windows with two resident tiles

Use the Calgary source build and the pinned road batch from the
[joined-edge audit](../../evidence/recovery-20261207/calgary-joined-road-edges.json).
The three windows below share one native terrain grid. The combined
grid must still fit within six terrain patches. Check each input pin
against `windows[].reportSha256` in the road batch manifest.

```bash
W1="$ROAD_BATCH/window-0251"
W2="$ROAD_BATCH/window-0252"
W3="$ROAD_BATCH/window-0253"
S1=83c7025fb12935df08bcc6fd00e5f2ec87b8e36047f0c3f8fff33813c8ae6313
S2=45b97daeb51f265e608b53c3c1ee761392b3d00cbb3c176282e7c9c557d7910c
S3=91767926ae3ef2d35a384721604824a48f76df4bff86700f287d8a6385b9a0b7
JOIN=artifacts/temp/calgary-three-window-join
PILOT=artifacts/temp/calgary-three-window-pilot
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" --window "$W1" --window-sha256 "$S1" \
  --adjacent-window "$W2" "$S2" --third-window "$W3" "$S3" --output "$JOIN"
python3 tools/geodata/package_calgary_exposed_pilot.py \
  --build "$CALGARY_BUILD" --candidate "$JOIN" \
  --candidate-sha256 9ead26fe6713f0e65efe020d169bf8f2c874de2b487830d7dafead52302f115d \
  --before "$W1" "$S1" --after "$W2" "$S2" --third "$W3" "$S3" --output "$PILOT"
TCR_CALGARY_EXPOSED_HANDOFF="$PILOT" npm test -- \
  --silent=false tests/cypress-tile-handoff.test.ts
```

Use fresh output directories. The compiler reports the two seam
stations in the joined manifest; the runtime manifest lists three
tiles. The Rapier test checks both seams, a missing third tile, and
whether a parked rival keeps its collision tile installed. Cypress
cases are skipped unless `TCR_CALGARY_HANDOFF_FIXTURE` is also set.

#### Drive a live tile handoff in Chromium

Use the three-window `PILOT` from the preceding section, Node 24, and
Playwright Chromium. The verifier stages a separate build and prints
the directory containing the build, budget report and browser results.
Run the software and hardware tests one at a time on unused ports:

```bash
TCR_PREVIEW_PORT=4409 bash tools/geodata/verify_cypress_preview.sh \
  "$PILOT" --calgary-handoff
TCR_CHROMIUM_GPU=1 TCR_PREVIEW_PORT=4410 \
  bash tools/geodata/verify_cypress_preview.sh "$PILOT" --calgary-handoff
```

The hardware command requires a working desktop display. Each drive
starts from a test save on the middle tile and uses keyboard input.
One drives east across the eastern seam and tests manual save and
reload. The other drives west across the western seam. The missing-tile
case returns a 404 for the east tile and checks that retry leaves the
body position, clock and save unchanged.

This 5.769 km excerpt has no scheduled checkpoint. The test drives do
not cover its full length or use campaign traffic. Only this build
loads moving coverage, and it requires `?stream-pilot`. It stores saves
in a separate database from the standard game and the fixed-coverage
pilots.

#### Join six windows across the km 350 checkpoint

This example uses six adjacent windows from the same pinned
`ROAD_BATCH` and `CALGARY_BUILD` as the three-window test. It covers
canonical km 342.308–353.846. Use Node 24, the geodata Python environment,
the local MRDEM block cache used to compile the terrain, and the pinned
CGG2013a GeoTIFF. Set `BLOCKS` and `GEOID` as in the Calgary source build.
The block cache is the parent of the directory named for the source ETag.

The extended compiler uses one native raster grid even where the batch
did not export all the mesh patches in the surrounding rectangle. It
checks full pavement and verge clearance against that grid before
splitting the terrain at the five existing road boundaries. It does not
move the km 350 checkpoint.

```bash
W1="$ROAD_BATCH/window-0178"
W2="$ROAD_BATCH/window-0179"
W3="$ROAD_BATCH/window-0180"
S1=7324cb3a456cc4ebafacf1d7cc77db9752034b0e5807fb0900fa49d89f52dff4
S2=2b8c12937f5325e9e83658e2e5dfa4d87a1584460a2340fc9a91390f0b4913ca
S3=e2dcc1455243a6ec23c9e0b8d80ee05a17ea59a1e024690eb348cfaff3b12014
following=(
  --next-window "$ROAD_BATCH/window-0181" a4d78b5e0ca35633e405c7e7e735c2c1593d37410daa675e51561a8a8d2cd441
  --next-window "$ROAD_BATCH/window-0182" e79ea2f738afa18cf3cf96c073bf0aadad9087232873a44e72c062af41468705
  --next-window "$ROAD_BATCH/window-0183" 7575865cce4f303a831c72aca649e265db5c9ab2778d64db61a507e6ce3435e1
)
JOIN=artifacts/temp/calgary-six-window-join
PILOT=artifacts/temp/calgary-six-window-pilot
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" --window "$W1" --window-sha256 "$S1" \
  --adjacent-window "$W2" "$S2" --third-window "$W3" "$S3" "${following[@]}" \
  --terrain-block-cache "$BLOCKS" --geoid "$GEOID" --output "$JOIN"
python3 tools/geodata/package_calgary_exposed_pilot.py \
  --build "$CALGARY_BUILD" --candidate "$JOIN" \
  --candidate-sha256 2bf1b64b142a73bf793facf0c9f8019d5df736d06d33cc059b843feb6e3c5848 \
  --before "$W1" "$S1" --after "$W2" "$S2" --third "$W3" "$S3" \
  "${following[@]}" --output "$PILOT"
TCR_CALGARY_SIX_WINDOW="$PILOT" npm test -- \
  --silent=false tests/cypress-tile-handoff.test.ts
TCR_PREVIEW_PORT=4415 bash tools/geodata/verify_cypress_preview.sh \
  "$PILOT" --calgary-span
```

Use fresh output paths and an unused port. The final manifest lists
six tiles and `checkpointMetres: [350000.0]`. The Rapier test drives all
five seams and checks that no more than two tiles are resident. The
Chromium test starts from a test save just west of km 350. It checks
the crossing, autosave and both restores; it does not drive the whole
excerpt. Neither command installs this road in the default game.

For a two- or three-window join whose exported terrain patches cannot
cover the complete rectangle, pass the same `--terrain-block-cache`
and `--geoid` flags to the compiler. The packager uses the resulting
checksummed bootstrap grid. This still runs the 1.5 m cut check. A
cut failure reports the affected surface and its canonical station
range. The [six-window report](../../evidence/recovery-20261207/calgary-six-window.json)
records the rejected west and east joins.

#### Test a checkpoint across a source tile boundary

Use the same pinned `CALGARY_BUILD` and `ROAD_BATCH` as in the
three-window test. Run from the repository root with the geodata
Python environment, Node 24 and Playwright Chromium installed.
Choose fresh output directories and an unused local port.

```bash
WEST="$ROAD_BATCH/window-0038"
EAST="$ROAD_BATCH/window-0039"
WEST_SHA=5d550d02cf56d2d95715c9fafc84bc255551c097e6471ec7582358fc8209d102
EAST_SHA=d3666ccb5bfa7140d3799424db09648fcc2041ee54bcb761a1f2ffd9ff207325
JOIN=artifacts/temp/calgary-checkpoint-join
PILOT=artifacts/temp/calgary-checkpoint-pilot
python3 tools/geodata/compile_calgary_exposed_fixture.py \
  --build "$CALGARY_BUILD" --window "$WEST" --window-sha256 "$WEST_SHA" \
  --adjacent-window "$EAST" "$EAST_SHA" --output "$JOIN"
python3 tools/geodata/package_calgary_exposed_pilot.py \
  --build "$CALGARY_BUILD" --candidate "$JOIN" \
  --candidate-sha256 d17ad710e0b99f7e9db110c7bbde347e10a914e32fdd9acd6605a91d2ef5b5ba \
  --before "$WEST" "$WEST_SHA" --after "$EAST" "$EAST_SHA" --output "$PILOT"
TCR_PREVIEW_PORT=4401 bash tools/geodata/verify_cypress_preview.sh \
  "$PILOT" --calgary-checkpoint
```

The package manifest lists two source tiles and `checkpointMetres:
[75000]`. The game stores metres relative to the start of this excerpt.
Its route package supplies the offset that puts the save marker at
75 km from Horseshoe Bay, not 25 km from the excerpt start.
The browser test starts from a save 22 m before the marker and uses
keyboard input to cross it. It checks the actual autosave, writes a
later manual save, and loads each position separately. The missing-tile
test checks that startup refuses to offer a drive without the east tile.
The command prints the directory containing the build and reports.

For a GTX 745 run, use a working X display and repeat the last command
with `TCR_CHROMIUM_GPU=1` and a different unused port. Run the browsers
one at a time. This tests a fixed, two-tile excerpt, not live eviction
or a continuous drive from Horseshoe Bay.

For the isolated measured Hope crossing at km 25, use the two-tile
package pinned in the [checkpoint evidence](../../evidence/recovery-20261207/hope-measured-anchor-rapier.json).
The browser runner checks the package identity and exercises the same
autosave, manual reload and restore assertions at 800×500.

```bash
TCR_PREVIEW_PORT=4402 bash tools/geodata/verify_cypress_preview.sh \
  "$MEASURED_HOPE_CHECKPOINT" --hope-checkpoint
```

#### Turn the batch findings into a repair queue

Use the batch output directory and the checksum reported by the audit.
This command reads the existing reports; it does not rebuild any meshes.
For the pinned Calgary rebuild recorded in `calgary-joined-road-edges.json`:

```bash
BATCH=artifacts/temp/calgary-road-audit
python3 tools/geodata/triage_calgary_road_batch.py \
  --batch "$BATCH" \
  --batch-sha256 fa0006654fc79a81ef2ed4c5462d3ea77b1a1c79b435a27834419175ecb60082 \
  --output artifacts/temp/calgary-road-repair-worklist.json
```

Use the checksum from your own batch run if the inputs or interval differ.
In the output, filter `windows[].terrainWork` by `reason` to find runs
of flagged stations. `full-width-cut-candidate` means the three sampled
points per station are within the bounded repair limit. It does not
mean a cut will pass. Check the full road and verge against native
terrain triangles before building a package.

The queue keeps mapped structures, contacts and nearby stations out
of the shallow-cut list, including across a window boundary. It also
separates missing samples, failed seams and grade-review flags. Counts
are sampled stations, not kilometres, and may include duplicate stations
at adjoining window edges. This command never declares collision-ready
or playable coverage.

#### Locate cuts and gaps by road section

Use Node 24, the pinned Python dependencies and the
[offline Calgary build](#generate-estimated-grades-to-calgary) with
both `first-release/estimated-grade/` and `first-release/terrain/`.
From the repository root, replace `YOUR_CALGARY_BUILD` with that
directory's path. This example checks km 11.300–12.820, between two
mapped bridges. It reuses the offline source files without a download.

```bash
CALGARY=YOUR_CALGARY_BUILD
mkdir -p artifacts/temp
OUT=$(mktemp -d artifacts/temp/calgary-section-audit.XXXXXXXX)
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 11300 12060 12820 \
  --output "$OUT/mesh"
SHA=$(sha256sum "$OUT/mesh/manifest.json" | cut -d ' ' -f 1)
python3 tools/geodata/audit_calgary_approach_ground.py \
  --calgary-build "$CALGARY" --window "$OUT/mesh" --sha256 "$SHA" \
  > "$OUT/ground-audit.json"
```

Read `cutCheck` for the whole window and `sectionExtents` for the peaks
and their exact station intervals. A positive `maximumGroundAboveSurface`
means ground intersects the road or the estimated verge. A positive
`maximumSurfaceAboveGround` means the surface sits above bare earth;
it does not prove that an embankment or other support is present.
`requiredCutMetres` adds the 5 cm margin to the worst intrusion, with
a minimum of zero. The 1.5 m cut limit is unchanged. A result can
report `FAIL` and still list the measurements for every source
section. Missing coverage, unaligned section bounds or invalid inputs
instead stop the command. No terrain changes or game assets are written.

For the pinned inputs, the first two sections exceed the cut limit.
The last needs only about 0.70 m of cut, but its pavement sits up to
2.66 m above the 30 m terrain model. See the
[recorded run](../../evidence/recovery-20261207/cypress-east-section-ground-audit.json)
for the input hashes and exact intervals.

#### Compare 30 m ground with a 1 m crop

Use the same Calgary build, the pinned CGG2013a geoid used to build its
grades, and network access to CanElevation for the crop step. Replace
`YOUR_CALGARY_BUILD` and `YOUR_GEOID_TIF` with those local paths.
This example checks two 60 m windows east of the second bridge.
It compiles each road once and compares that same mesh against both
ground models, without modifying either model.

```bash
CALGARY=YOUR_CALGARY_BUILD
GEOID=YOUR_GEOID_TIF
mkdir -p artifacts/temp
OUT=$(mktemp -d artifacts/temp/calgary-ground-comparison.XXXXXXXX)
for SITE in cut gap; do
  case "$SITE" in
    cut) WINDOW=(11880 11910 11940); PIXELS=(17527 23037 17635 23120) ;;
    gap) WINDOW=(12760 12790 12820); PIXELS=(18055 23720 18145 23826) ;;
  esac
  python3 tools/geodata/compile_calgary_road_window.py \
    --calgary-build "$CALGARY" --cache "$OUT/cache" \
    --window "${WINDOW[@]}" --output "$OUT/$SITE-mesh" || break
  python3 tools/geodata/acquire_hrdem_ground_crop.py \
    --pixels "${PIXELS[@]}" --output "$OUT/$SITE-ground" || break
  ROAD_SHA=$(sha256sum "$OUT/$SITE-mesh/manifest.json" | cut -d ' ' -f 1)
  GROUND_SHA=$(sha256sum "$OUT/$SITE-ground/manifest.json" | cut -d ' ' -f 1)
  python3 tools/geodata/compare_calgary_ground.py \
    --calgary-build "$CALGARY" --window "$OUT/$SITE-mesh" --window-sha256 "$ROAD_SHA" \
    --crop "$OUT/$SITE-ground" --crop-sha256 "$GROUND_SHA" --geoid "$GEOID" \
    > "$OUT/$SITE.json" || break
done
```

Check for two nonempty JSON reports, `cut.json` and `gap.json`.
Read `mrdem30m` and `hrdem1m` side by side. The 1 m crop must cover
the full road and verge, with no required cut at its outer boundary.
The comparison accepts at most 65,536 pixels per crop. Use the
original manifest hashes when restoring saved input directories.
The [recorded comparison](../../evidence/recovery-20261207/cypress-east-1m-ground-comparison.json)
gives the pinned hashes, expected findings and exact peak locations.
A cut verdict is not pavement, support or collision verification.

#### Compare centreline heights before refitting an exposed road

Run the previous comparison first so `OUT` contains the two `*-ground`
directories and `CALGARY` and `GEOID` point to the same inputs. Use the
pinned Python environment (including `laspy` and `lazrs`) and Node 24.
The two new crops need network access. You also need LidarBC tile `160295`;
use the [source ledger](../../evidence/recovery-20261207/cypress-east-centreline-heights.json)
to fetch and check the 427 MB LAZ file. Replace `YOUR_LOCAL_LAZ_FILE` with
the path to that file. The sampler checks its SHA-256 before reading it.

The digital terrain model (DTM) represents bare earth. The digital surface
model (DSM) includes objects visible from above. Neither identifies
asphalt. This comparison reports both raster heights, a median of LiDAR
ground-class single returns, and the old grade at the centre of each 4 m
bin. It writes no road or terrain meshes.

```bash
CLOUD=YOUR_LOCAL_LAZ_FILE
CLOUD_SHA=e363ee912d912d819713bb7f9cf30a607b611bd61ea66dbddd303471673e8d67
GRADE_SHA=e1a9a616826b5214b951c2149588b34e4065d886adcf15dab46be79867f90221
for SITE in cut gap; do
  case "$SITE" in
    cut)
      FIT=(11736 12136); CHECK=(11880 11940); PIXELS=(17527 23037 17635 23120)
      LIDAR_SHA=7160e4950b72171890f67c7399d7994d55de459f3097a0ecf9e311487739a3a9
      DTM_SHA=f6e993ea3f2e8a0674b0aee01f50d2b294dbda9a167858204435264c0eb97c11
      DSM_SHA=a1c882a1b88eb1a98c258b7826ae5a82a8c704a965d0c5d8ce34eae9b0639df6
      ;;
    gap)
      FIT=(12596 12864); CHECK=(12760 12820); PIXELS=(18055 23720 18145 23826)
      LIDAR_SHA=33a32f71e5ccad222163d093007ba88e67d5e0fb8034023b2b538a498b9ffbd8
      DTM_SHA=660d622ce6c3ca9bd4f91b4eb22b7da535a64615ed4f10cd0da634336599728e
      DSM_SHA=7a6b2dead95bac4c35020b7b810d647fa3add73ce0f725bdc06967abcd6409d8
      ;;
  esac
  python3 tools/geodata/sample_lidar_road_window.py \
    --interval "${FIT[@]}" --half-width 18 --cloud 160295 "$CLOUD_SHA" "$CLOUD" \
    --output "$OUT/$SITE-fit-returns" || break
  python3 tools/geodata/acquire_hrdem_ground_crop.py --product dsm \
    --pixels "${PIXELS[@]}" --output "$OUT/$SITE-visible" || break
  python3 tools/geodata/compare_calgary_centreline.py \
    --calgary-build "$CALGARY" --grade-sha256 "$GRADE_SHA" --interval "${CHECK[@]}" \
    --lidar "$OUT/$SITE-fit-returns" "$LIDAR_SHA" --dtm "$OUT/$SITE-ground" "$DTM_SHA" \
    --dsm "$OUT/$SITE-visible" "$DSM_SHA" > "$OUT/$SITE-centreline.json" || break
done
sha256sum "$OUT/cut-centreline.json" "$OUT/gap-centreline.json"
```

The reports should contain 15 bins each and match the hashes in the source
ledger. At 11,910 m the LiDAR median is 117.500 m and the DSM is
118.251 m. Check that discrepancy and identify the carriageway before using
the heights as road anchors. At km 12.760-12.820 the two readings differ
by at most 0.059 m; the DTM also tracks the centre, but does not prove
support across the pavement width.

To rebuild the eastern candidate with the existing bounded fit, run:

```bash
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 12760 12790 12820 \
  --lidar-approach-window "$OUT/gap-fit-returns" 33a32f71e5ccad222163d093007ba88e67d5e0fb8034023b2b538a498b9ffbd8 \
  --output "$OUT/gap-fit-mesh"
python3 tools/geodata/compare_calgary_ground.py \
  --calgary-build "$CALGARY" --window "$OUT/gap-fit-mesh" \
  --window-sha256 539fd97b5f3883df71b3e8373959775ed5c020aeda300c8e59ff9bef300d5819 \
  --crop "$OUT/gap-ground" --crop-sha256 660d622ce6c3ca9bd4f91b4eb22b7da535a64615ed4f10cd0da634336599728e \
  --geoid "$GEOID" > "$OUT/gap-fit-comparison.json"
```

Expect `hrdem1m.cutCheck` to be `PASS` and `maximumCutMetres` to be
about 0.266 m. For the western trial, use `--window 11880 11910 11940`
and the `cut-fit-returns` directory and hash from the first command
block. That trial should produce no mesh: the existing fit rejects a
departure from the baseline at 11,882.3 m. Do not increase the limit
to make the trial pass. Neither trial adds in-game road.

#### Check the western height discrepancy across the road

Reuse `OUT`, `CALGARY`, `GRADE_SHA`, `cut-fit-returns`, `cut-ground`
and `cut-visible` from the centreline comparison. To reproduce the
separate 2022 LiDAR check, allow about 300 MB of range downloads from
the pinned Metro Vancouver archive and run:

```bash
python3 tools/geodata/sample_metro_vancouver_road_window.py \
  --tile 489000_5464500.las --interval 11860 11960 --half-width 16 \
  --range-cache "$OUT/metro-ranges" --output "$OUT/west-hotspot-metro-2022"
python3 tools/geodata/compare_calgary_centreline.py \
  --calgary-build "$CALGARY" --grade-sha256 "$GRADE_SHA" --interval 11880 11940 \
  --lidar "$OUT/cut-fit-returns" 7160e4950b72171890f67c7399d7994d55de459f3097a0ecf9e311487739a3a9 \
  --dtm "$OUT/cut-ground" f6e993ea3f2e8a0674b0aee01f50d2b294dbda9a167858204435264c0eb97c11 \
  --dsm "$OUT/cut-visible" a1c882a1b88eb1a98c258b7826ae5a82a8c704a965d0c5d8ce34eae9b0639df6 \
  --metro-lidar "$OUT/west-hotspot-metro-2022" 407d78bab73e7fe2cbf9ca99dac3bd80dbd9758def8883370e308abdad978c71 \
  --lateral-offsets -9.5 -8.5 -7.5 -6.5 -5.5 -4.5 -3.5 -2.5 -1.5 -.5 .5 1.5 2.5 3.5 4.5 5.5 6.5 7.5 8.5 9.5 \
  > "$OUT/west-hotspot-observations.json"
sha256sum "$OUT/west-hotspot-observations.json"
```

Expect 20 bands, each 1 m wide, and 15 centreline comparisons.
Negative offsets are right of the mapped line in the direction of
increasing chainage. `lateralComparison` keeps ground-class and
unclassified single returns separate. `relativeLidarComparison`
subtracts each cloud's own median at 11,882 m from the rest of that
cloud's series. It does not convert Metro Vancouver's native heights
or use them as absolute elevation anchors.

For the visual check, use the source ledger's member hashes, image
crop and world file. The 2025 Metro Vancouver orthophoto places the
centre band on the mapped side of the median and shows a vehicle near
11,910 m. The orthophoto and federal surface raster have not been
shown to share the same exposure, so the vehicle does not establish
the cause of the DSM spike.

#### Refit and audit the approach to the second Cypress east bridge

Use Node 24, the pinned Python geodata dependencies, the Calgary
offline build with native terrain and the provincial point-and-overlap
scan, and the cached LidarBC cloud `159712`. The commands below reuse
that file without downloading anything. Replace `YOUR_CALGARY_BUILD`
with the directory containing `first-release/`, and `YOUR_CACHED_CLOUD`
with the path to the pinned LAZ file.

```bash
CALGARY=YOUR_CALGARY_BUILD
CLOUD=YOUR_CACHED_CLOUD
OUT=artifacts/temp/cypress-second-approach
mkdir "$OUT"
python3 tools/geodata/sample_lidar_road_window.py \
  --interval 10680 11140 --half-width 18 \
  --cloud 159712 558450acb04131f5a5d6c020e81bc66f8cffec09757c7ef15010e6b063e8d84e "$CLOUD" \
  --output "$OUT/returns"
```

The sampler writes a manifest and one array of returns. Its manifest
SHA-256 is `58f4d8f410614180fc18d5a80c78c218078ada7d0f5600dd730aa4ffa76f0db8`
for these inputs. Compile the same km 10.772–11.108 window with and
without the `--lidar-approach-window` option to compare the profiles:

```bash
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 10772 10960 11108 \
  --lidar-approach-window "$OUT/returns" 58f4d8f410614180fc18d5a80c78c218078ada7d0f5600dd730aa4ffa76f0db8 \
  --output "$OUT/fit"
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 10772 10960 11108 \
  --output "$OUT/baseline"
```

The fit uses class 2 single returns within 1.25 m of the centreline.
Those returns are classified as ground, not pavement. The fit changes
heights only at existing knots and blends to the original grade at
both ends. It rejects a mapped structure, an unresolved crossing or
flagged grade in the fit interval.

Run the full-width cut and support audit on each mesh. The SHA-256
argument pins the manifest whose road and terrain inputs the audit
checks.

```bash
for KIND in fit baseline; do
  SHA=$(sha256sum "$OUT/$KIND/manifest.json" | cut -d ' ' -f 1)
  python3 tools/geodata/audit_calgary_approach_ground.py \
    --calgary-build "$CALGARY" --window "$OUT/$KIND" --sha256 "$SHA" \
    > "$OUT/$KIND-ground-audit.json"
done
```

Read `cutCheck` and `maximumSurfaceAboveNative` together. The original
grade needs a 1.570 m cut against the 1.5 m limit; the fitted grade
needs 0.559 m. The fitted verge still lies up to 4.016 m above native
bare earth. A cut pass is not a check of embankment support or
collision. This command emits no game assets.

#### Compare the second deck with the 1 m surface raster

Use the same Calgary build, cached cloud and output root. The default
bridge fit compares LiDAR with the smoothed Calgary grade; it rejects a
1.142 m mismatch near 11,178 m. For the mapped bridge at km
11.176–11.239, use the preserved CanElevation 1 m digital surface model
(DSM) samples as the reference instead. The compiler checks the same
0.5 m agreement limit for every deck bin.

```bash
python3 tools/geodata/sample_lidar_road_window.py \
  --interval 10940 11300 --half-width 18 \
  --cloud 159712 558450acb04131f5a5d6c020e81bc66f8cffec09757c7ef15010e6b063e8d84e "$CLOUD" \
  --output "$OUT/deck-returns"
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 10940 11168 11300 \
  --lidar-bridge-window "$OUT/deck-returns" 298fc806e0ddab968209f4d3e5aaa29e811f5b0b6ad77a6b501a39c37c108fa3 \
  --hrdem-bridge-deck --output "$OUT/deck"
```

Check `lidarBridgeGrade.independentDeckReference` in the resulting
`manifest.json`. The LiDAR bin comparison and the fitted grade
comparison are separate. The latter checks the union of the grade
knots and DSM stations, including the deck ends. Both use the 0.5 m
limit. The reference records the source bridge, its interval and the
exact LiDAR window. Regenerate road-window manifests made before this
binding was added; do not edit their checksums. The DSM shows the upper
visible surface. It cannot establish the deck underside, abutment
geometry or the grade of a covered road.

#### Check the complete deck width against 1 m ground

Use the same Node 24, Python, Calgary build and cached LidarBC cloud
as in the previous step. Set `GEOID` to the local pinned CGG2013a
GeoTIFF used by the Calgary grade compiler. The ground crop command
also needs network access to the CanElevation raster. It reads a
306 by 382 pixel window, not the entire raster. The remaining steps
use local inputs.

Extend the cloud sample west to 10,680 m so the height correction has
settled before the 360 m audit window. Use fresh output directories:

```bash
GROUND_RUN=$(mktemp -d artifacts/temp/cypress-deck-ground.XXXXXXXX)
python3 tools/geodata/sample_lidar_road_window.py \
  --interval 10680 11300 --half-width 18 \
  --cloud 159712 558450acb04131f5a5d6c020e81bc66f8cffec09757c7ef15010e6b063e8d84e "$CLOUD" \
  --output "$GROUND_RUN/returns"
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 10940 11168 11300 \
  --lidar-bridge-window "$GROUND_RUN/returns" 958361769a95e644f0b1bd8b80422d1d308c0af7246f2e97dfdd42f04121a998 \
  --hrdem-bridge-deck --output "$GROUND_RUN/deck"
python3 tools/geodata/acquire_hrdem_ground_crop.py \
  --pixels 16763 22465 17069 22847 --output "$GROUND_RUN/ground"
python3 tools/geodata/audit_hrdem_bridge_ground.py \
  --window "$GROUND_RUN/deck" \
  --window-sha256 "$(sha256sum "$GROUND_RUN/deck/manifest.json" | cut -d ' ' -f 1)" \
  --crop "$GROUND_RUN/ground" \
  --crop-sha256 887d4e4fec856f1c8a2a3f433cdd748bfc0d1b0cb3d5a89e80634c218f57f360 \
  --geoid "$GEOID" \
  --lidar-crossfall "$GROUND_RUN/returns" 958361769a95e644f0b1bd8b80422d1d308c0af7246f2e97dfdd42f04121a998 \
  > "$GROUND_RUN/clearance.json"
```

Read `deckClearanceCheck` under both `flat` and `crossfall` (the
estimated slope across the road). A negative minimum gap means the
terrain intersects the surface; a positive gap under 0.05 m still
fails. This run should report 0.026 m of pavement clearance with
crossfall and a -0.157 m verge gap. Check `extents` for the approach
and deck intervals where the largest differences occur. The audit
does not move the native ground, measure the deck underside, or
write game assets.

#### Build and drive the isolated second bridge

Complete the 1 m ground check first so `GROUND_RUN` contains `returns`
and `ground`. Set `OPENING` to the output directory of the
[10,960 m development opening](#drive-from-horseshoe-bay-through-the-rebuilt-join),
not its `world` directory. Keep `CALGARY` and `GEOID` set as in the
ground check. Run these commands from the repository root with the
same Python environment and Node 24:

```bash
LIDAR_SHA=958361769a95e644f0b1bd8b80422d1d308c0af7246f2e97dfdd42f04121a998
CROP_SHA=887d4e4fec856f1c8a2a3f433cdd748bfc0d1b0cb3d5a89e80634c218f57f360
WINDOW="$GROUND_RUN/bridge-window"
SECOND_BRIDGE="$GROUND_RUN/second-bridge"
python3 tools/geodata/compile_calgary_road_window.py \
  --calgary-build "$CALGARY" --cache "$OUT/cache" --window 10900 10960 11300 \
  --lidar-bridge-window "$GROUND_RUN/returns" "$LIDAR_SHA" \
  --hrdem-bridge-deck --output "$WINDOW"
python3 tools/geodata/compile_cypress_second_bridge.py \
  --build "$CALGARY" --window "$WINDOW" \
  --window-sha256 "$(sha256sum "$WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  --opening "$OPENING" \
  --opening-sha256 "$(sha256sum "$OPENING/manifest.json" | cut -d ' ' -f 1)" \
  --crop "$GROUND_RUN/ground" --crop-sha256 "$CROP_SHA" --geoid "$GEOID" \
  --lidar "$GROUND_RUN/returns" "$LIDAR_SHA" --output "$SECOND_BRIDGE"
```

The compiler writes `manifest.json` and `fixture-second-bridge/world`.
Check `clearance` for the largest cut and the count of unchanged
vertices beneath the deck. The fixture spans canonical 10,924 to
11,300 m and uses the earlier opening's pavement and shoulder edges
at 10,960 m. It rebuilds the overlap rather than appending a tile to
the opening. The deck rise, tapered shoulder and approach fill are
game estimates. The report flags structural support as unverified.

Drive both directions through the loader and Rapier, then run Chromium
separately on each renderer:

```bash
TCR_CYPRESS_SECOND_BRIDGE="$SECOND_BRIDGE" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
TCR_PREVIEW_PORT=4368 bash tools/geodata/verify_cypress_preview.sh "$SECOND_BRIDGE" --second-bridge
```

For hardware Chromium, rerun the last command with `TCR_CHROMIUM_GPU=1`,
an active `DISPLAY`, and `TCR_PREVIEW_PORT=4369`. Run the browser
commands one at a time. The headless drive checks both directions,
wheel contact, origin shift and deck separation from terrain. The
Chromium verifier checks forward driving past the deck, save and
reload, and refusal to drive with a missing tile. The recorded
browser runs failed before reaching the deck; see the
[fixture evidence](../../evidence/recovery-20261207/cypress-second-bridge-fixture.json).
Neither command installs the fixture in the default game.

#### Measure the east cap of the second Cypress bridge

Build the second-bridge fixture and the
[11,300–12,820 m road window](#locate-cuts-and-gaps-by-road-section)
first. Use the same `SECOND_BRIDGE`, `CALGARY` and `GEOID` paths as in
those steps. Set `EAST` to the road-window output directory containing
its `manifest.json`. Use the pinned Python environment and network
access for the 1 m CanElevation crop. The audit itself reads local files
only. Use the checksums of your generated manifests: rebuilding an
input can update its compiler fingerprint without changing its mesh.

```bash
FIXTURE_SHA=$(sha256sum "$SECOND_BRIDGE/manifest.json" | cut -d ' ' -f 1)
EAST_SHA=$(sha256sum "$EAST/manifest.json" | cut -d ' ' -f 1)
CROP_SHA=92a182761f0f3813205c3bc488d2b0c4c421d89ca3a45a5212335739692cf48a
CAP_RUN=$(mktemp -d artifacts/temp/cypress-cap.XXXXXXXX)
python3 tools/geodata/acquire_hrdem_ground_crop.py \
  --pixels 16975 22751 17175 22930 --output "$CAP_RUN/ground"
python3 tools/geodata/audit_cypress_second_bridge_cap.py \
  --build "$CALGARY" --fixture "$SECOND_BRIDGE" --fixture-sha256 "$FIXTURE_SHA" \
  --window "$EAST" --window-sha256 "$EAST_SHA" \
  --crop "$CAP_RUN/ground" --crop-sha256 "$CROP_SHA" --geoid "$GEOID" \
  --output "$CAP_RUN/trial"
```

Read `trial/report.json`. For the pinned inputs, the unmodified
pavement and shoulder gaps at 11,300 m are both about 0.205 m. The
75.146 m trial meets the two pavement edges and the two shoulder
edges within 2 mm, but `trialAgainstFixedFixtureTerrain.status` is
`FAIL`. The old terrain rises above the trial shoulder east of the
cap, leaving a 0.315 m shortfall against the 0.05 m clearance margin.
The cut measured against unmodified bare earth does not resolve that
overlap.

The audit writes only `report.json` and `transition-strips.json`.
Repeat the audit with `--output "$CAP_RUN/repeat"` and run
`diff -rq "$CAP_RUN/trial" "$CAP_RUN/repeat"`; it should print nothing.
The [evidence](../../evidence/recovery-20261207/cypress-second-bridge-cap.json)
records the hashes for the original inputs and outputs. Neither input
is changed. These strips are not a drivable tile.

#### Rebuild and drive the east-cap fixture

Use the completed east-cap audit and the same `CALGARY`, `OPENING`,
`GEOID`, `GROUND_RUN` and `LIDAR_SHA` as in the
[second-bridge fixture build](#build-and-drive-the-isolated-second-bridge).
Here `WINDOW` must point to the bridge road window covering 10,900 to
11,300 m, not the road window east of it. `CAP_RUN/trial` must contain
the two files from the east-cap audit. Network access is needed only
to acquire the larger ground crop.

```bash
WINDOW="$GROUND_RUN/bridge-window"
REBUILD=$(mktemp -d artifacts/temp/cypress-east-cap.XXXXXXXX)
python3 tools/geodata/acquire_hrdem_ground_crop.py \
  --pixels 16763 22465 17160 22918 --output "$REBUILD/ground"
python3 tools/geodata/compile_cypress_second_bridge.py \
  --build "$CALGARY" --window "$WINDOW" \
  --window-sha256 "$(sha256sum "$WINDOW/manifest.json" | cut -d ' ' -f 1)" \
  --opening "$OPENING" \
  --opening-sha256 "$(sha256sum "$OPENING/manifest.json" | cut -d ' ' -f 1)" \
  --crop "$REBUILD/ground" --crop-sha256 4250177039a105ca2608694ceeafbd61f8e348aff21bf4db704f71c893276888 \
  --geoid "$GEOID" --lidar "$GROUND_RUN/returns" "$LIDAR_SHA" \
  --east-cap-trial "$CAP_RUN/trial" "$(sha256sum "$CAP_RUN/trial/report.json" | cut -d ' ' -f 1)" \
  --output "$REBUILD/east"
```

Check `$REBUILD/east/manifest.json` for the 11,375.146 m endpoint, a
cut no greater than 1.5 m, and unchanged ground beneath the mapped
deck. The compiler rebuilds the terrain across the old endpoint
rather than attaching two terrain meshes there. It does not modify
or replace the earlier fixture. Independent support remains unverified.

Run these checks with Node 24. The headless tests drive both ways
through the same installer used by the game. The browser uses an
isolated build and checks driving past 11,300 m, save/reload and refusal
to start with a missing tile.

```bash
TCR_CYPRESS_SECOND_BRIDGE_EAST_CAP="$REBUILD/east" \
  npm test -- --silent=false tests/cypress-reconstruction.test.ts
TCR_PREVIEW_PORT=4388 bash tools/geodata/verify_cypress_preview.sh "$REBUILD/east" --second-bridge-east-cap
```

For hardware Chromium, use an active `DISPLAY`, set
`TCR_CHROMIUM_GPU=1`, and rerun the last command on port 4389. Run the
browser checks one at a time. Neither test changes the default game.

### Verify and package the source data

Run `python -m unittest discover -s tools/geodata -p 'test_*.py'` for the independently derived geoid checks and adversarial source, profile, story-anchor and municipal-hole regressions. These checks do not replace visual, collision or full-world acceptance.

Run `refine_road_profiles.py --candidate-version ottawa-v2` after targeted source acquisition to produce a separate native-source refinement. It records every bounded transition pin, rejects unsupported pins, and reports both physical suspect-grade distance and tangent discontinuities. The existing build tiles are not silently changed to use this derived revision. Run `sample_structure_supplement.py --candidate-version ottawa-v2` to acquire actual native2m observations only at missing1m locations; retain the different native resolutions and source assets.

For the independently discovered coarse Confederation Bridge trace, `sample_bridge_alignment.py` preserves full native1m cross-sections and generates the diagnostic JSON/PNG. `build_bridge_reconstruction.py` writes a separate measured-axis/profile candidate with unchanged shore endpoints and both real approach supports. It never mutates the source route or forces the rounded published bridge length. `audit_bridge_reconstruction.py` independently recomputes source deck selection, centre displacement, measured widths, geodesic length, height support, signed grades and approach joins. The failed median-only height candidate and negative evidence remain committed. Published builder roadway dimensions are a separate factual reference, not inferred from the wider LiDAR return footprint. Any adoption of the corrected bridge requires an explicitly new canonical geometry version and recalculated downstream chainage.

Run `snapshot_geodata.py --version ottawa-v2` only after source writes finish to preserve the current raw/decompressed checksums, deterministic gzip headers and byte bounds without rewriting the historical `source-archives.json` ledger. Native raster caches, downloaded provincial GeoPackages and temporary preprocessing files remain outside Git.

## Actual starting-grid support and fine terrain

`build_start_support.py` attaches the preserved real upstream NRN/HRDEM support samples to the current route, requiring an exact seam at canonical zero. `build_horseshoe.py` retains that support on deterministic rebuild. The original source observations and reconstruction method are in `horseshoe-start-support.json`; no synthetic apron or race-distance change is introduced.

For adaptive near-road terrain, export the actual mesh vertices with `TCR_WRITE_CORRIDOR_REQUESTS=1 npx vitest run tests/terrain-road-clearance.test.ts`. `sample_corridor_ground.py` acquires native HRDEM1m ground at those vertices. `attach_corridor_ground.py` validates source/request/frame consistency without changing the runtime by default; `--attach` updates the immutable terrain package and manifest when the preceding runtime increment is integrated. Rerun all actual collider clearance, vehicle-launch and browser visual checks on that changed package. The necessary ground cut under reconstructed road surfaces remains an explicit engineering reconstruction.

Dijkstra's shortest-path algorithm selects connected Highway 1 source segments between the nodes nearest the documented start and development boundary. The generator retains the original vertices and inserts points at intervals no greater than 12 m along each geodesic segment. The checksum manifests and build report list coverage and unresolved gaps.

Raw packages, whole-town inventory, bridge/tunnel profiles, direction/lane graph, continuous streaming and full-route traversal remain mandatory. Do not reinterpret this tooling or selected data as a release PASS.

### Continuous Hope development drive

With the pinned Python environment and the offline directory containing
`first-release/terrain` and `first-release/terrain-plan.json`, run
`python tools/geodata/compile_hope_preview.py --build BUILD --output artifacts/temp/new-hope-drive`.
Use a fresh output directory. Compare its report and world digests with
`assets/geodata/hope-drive`. The development loader and local preview
script pin the reviewed digests. The build requires no downloads or raw
LiDAR returns. The compiler preserves the earlier fitted opening and
the offline alignment. It never assigns release readiness.

To exercise the packaged version, run
`TCR_HOPE_THROUGH_DRIVE=assets/geodata/hope-drive/world npx vitest run tests/hope-through-drive.test.ts --silent=false`.
The controller turns, accelerates and brakes a real Rapier vehicle.
It checks streaming residency, contact at seams, six serialized
checkpoints and the unscored Free Drive finish. This run has no browser
rendering or live traffic. See [source notes](../../docs/DATA-PROVENANCE.md#hope-development-drive).
