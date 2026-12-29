# Map maker handoff

All 16 jobs have implementation and synthetic test code. Done below means written. No unit tests, game builds, browser sessions, art exports or drives were run. The earlier short startup attempt reached make:leg and stopped on finish run-out. The run-out was changed without repeating the attempt. Start with the short fixture in a detached copy, then the river valley, town, motorway and long fixtures.

Work is on pack-8. Each numbered bundle is cumulative from a3017274. Earlier notes travel with the corresponding bundle. Keep outputs, reports, detached copies and the flat sample out of public commits.

## Jobs and first checks

Generator files below are in scripts/map-maker. Trial keys and defaults live in trials.ts. Each trial group has a plain now mode. New tests are in tests/map-*.test.ts and tests/fixtures/map8.

1. Done. types, geometry, read-map, diagnostics, check-map, made-up, coverage a/b/c, cli, scripts/make-map.mjs, package.json and docs/MAP-FORMAT.md. Verify grid seams and the two map:check command paths.
2. Done. import-flat, import-osm, import-cli, relations, osm-path a/b, globe and colab.py. Check split ways, licence records, CRS overrides and unknown.json.
3. Done. build, cache, write-package, write-land, write-leg, projection, sections a/b and baseline ground and design. Check run-out and long-leg joins before relying on generated routes.
4. Done. ground a/b/c/d/e, drainage, river, retention and comparison. Compare coast, peaks and bed exceptions with --only ground --compare-ground --all-heights. The ordinary audit samples large grids.
5. Done. design/line a/b/c, controls, rules, resample, now and standards.json. Check hairpin radius, pinned junctions and town shift.
6. Done. design/profile a/b/c, approach and escape. Check lateral tilt through seams, speed envelopes, ramp mouths and downhill access. The crown is in lane paving. The physical tile still has paired edges.
7. Done. design/support a/b and panels, sections and styles/structures. Check transitions between piers and natural slopes, water exclusion, cut drains and portals. Bridge shapes and earth volumes are estimates.
8. Done. cross a/b, layout, clearance and index. Check opposite directions, shared bridge nodes and loop ramps. Clearance checks sample crossings and do not certify the whole swept deck.
9. Done. styles and src/world/styles, route consumers and comparison fixtures. Compare the default race and saved games before shipping. Unspecified local attributes use base palettes.
10. Done. towns a/b/c, furniture a/b, write-land and build. Check roads through sparse towns and plots moved after junction design.
11. Done. horizon, workers and ground/edge. Inspect offshore continuation, snow and water polygons. Terrain beyond coverage is inferred.
12. Done. signs and styles. Check multilingual faces, speed changes, lines over crests and arrows near tile boundaries.
13. Done. warm, planting, styles/models and tools/art/trees/build_trees.py. Tree models use existing cards pending art export. Inspect physical walls, paddies and vegetation costs.
14. Done. audit, verification, drive, drive-cli and drive-surfaces. Compare against the existing known-fault keys. Drives load package surfaces and mapped wall proxies. Traffic, vegetation and detailed junction collisions require separate scene checks.
15. Done. stages, cache, build, repeat, workers, cli and docs/MAKING-A-MAP.md. Check resumption and --check with one and eight workers. Time, memory and throughput remain unmeasured.
16. Done. Reviewed and strengthened distance resampling, river fitting, speed approaches, shared frontage ties, geographic climate and per-leg banking. Check the second leg and a style boundary first.

## Scope and estimates

Planning estimates excluding downstream game tools are 12k triangles and 1 MB compressed per km, 60 s and 1 GB for 30 km, 240 s and 3 GB for 120 km. Use report.json for actual package sizes. No performance or Highway 1 parity claim is made.

Game files touched outside src/world/styles, grouped by directory

- src/ai — flat-out.ts, rival-pace.ts, traffic-density.ts

- src/app — tile-land.ts

- src/race — drive-look.ts, legs.ts, regional-weather.ts, story.ts

- src/render — far-terrain.ts, road-markings.ts, road-sign-art.ts, world.ts

- src/render/look — tunnels.ts, verge.ts, water.ts

- src/ui — interface.ts, minimap-data.ts, minimap.ts, page.ts

- src/world — building-shapes.ts, climate.ts, close-ground.ts, corridor-ground.ts, field-layout.ts, forest-mix.ts, forest-work.ts, habitat.ts, highway-structures.ts, land-classes.ts, land-homes.ts, land-map.ts, land-scatter.ts, land-seasons.ts, land-species.ts, land-things.ts, lane-paving.ts, passing-zones.ts, road-links.ts, road-scenes.ts, road-signs.ts, snow-line.ts, time-zones.ts, wildlife.ts

Final static check at checkpoint 50 passed with `npx tsc --noEmit`. Generated route code and assets require a later build to verify.
