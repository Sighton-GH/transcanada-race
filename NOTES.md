# Map maker

The only startup check reached make:leg on the short fixture. It rejected the finish run-out. That was changed without rerunning. No unit tests, game builds or drives run. Start by repeating the short case in a detached copy, then compare the long and river fixtures.

Planning estimates excluding downstream game tools are 12k triangles and 1 MB compressed per km, 60 s / 1 GB for 30 km, 240 s / 3 GB for 120 km. Sample rows on demand, cap grid sizes and stream tiles.

## Jobs

- 1 Partial. map-maker types, geometry, read-map, check-map, made-up, CLI, format guide, package command and map-check tests. Check grid gaps, overlapping polygons and unmarked crossings first. Oriented grids require declared order. Geographic input via importer.
- 2 Partial. import-flat, import-osm, import-cli, colab.py, package commands, CLI, import tests. Fixed job 1 count typing. Check GDAL availability, edge cells, ref branches and XML relations (reported, not assembled). Table stays external.
- 3 Partial. build, ground/now, design/now, trials, write-package, write-land, write-leg, CLI, package tests and command. Try now on short then long, inspect near terrain and seams. Ellipsoidal projection, approximate land heights. Each build entry gets a separate output. Game generation isolated in a detached copy.
- 4 Partial. ground a branching, b erosion, c profiles, d hybrid, build and ground tests. Check coast and drainage extrema. Grid lock except water, no guarantee of connected drainage.
- 5 Partial. design/line a spiral, b cost, c forces, rules, standards, design/now, trials and line tests. Check hairpin foldback and buildings between controls. Pinning limited to coincident controls.
- 6 Partial. design/profile a DP, b least squares, c spline, trials, design/now, build, styles/active and bank, ai/flat-out and rival-pace, profile tests. Verify bank direction, crest sight and ramp paint. Crown and actual runaway spurs incomplete.
- 7 Partial. design/support a rules, b cost, design/now, build, write-leg, trials and tests. Inspect river levels, short tunnels and walls. Bridge families labelled only. Cut drains in section trials. No new pier shapes.
- 8 Partial. cross a fitted diamond, b Bézier, build, write-land, trials, crossing tests. Check frontage routes on curves, repeated crossings and ramp grades. Other interchange families and roundabouts outstanding.
- 9 Partial. styles, build, ai/traffic-density, race/drive-look and regional-weather, ui/interface and minimap, world climate, forest-mix, land-classes, snow-line, time-zones, fixtures and tests. Compare climate and crops first. Region aliases still drive several land rules, fixed scenery and text remain. Full tree equivalence unverified.
- 10 Partial. towns a grown, b bent grid, c layered, build, trials, tests. Review farm access, coast and street intersections. Furniture and utility trials below. Station and square layouts incomplete.
- 11 Partial. horizon, build, horizon tests. Check polar extent, extrapolated coast and wetland colours. Minimap water uses area encoding. No dedicated water rendering.
- 12 Partial. signs, build and tests. Check sign spacing and translations. Paint and arrow inventory has no rendering consumer yet. Neutral sheet uses existing faces.
- 13 Partial. tools/art/trees/build_trees.py --warm, styles/warm, map-maker/warm, build and tests. Review proportions, estimated card costs and fallback choices. Models are exported only. No new atlas loaded, climbers and integration outstanding.
- 14 Partial. audit, build, CLI, package comparison, audit tests. Eight kinematic estimates and optional physics harness. Foreign asset audit and Highway 1 fault baseline missing. Validate worst-first output and sight tolerances.
- 15 Partial. build, stages, tests, format and making guide. Check cache and resume. Parallel horizon, no measured performance. --check compares package writers only.
- 16 Done as a code review. design/resample, now, approach, profile, ground/river and index, review tests. Verify sharp bend pinning, downstream tolerance, speed envelopes and lane tapers. No road acceptance claimed.

## Later checkpoints

- 17 Job 1 follow-up. coverage a swaths, b cell traversal, globe, read-map, check-map, build, CLI, trials, format and tests. Verify no-data edges and geographic origin. Geographic grids must be preprojected.
- 18 Job 2 follow-up. osm-path, import-osm, import-cli, trials, import tests. Compare osm a directed distance and b speed weighting. Check mixed speed units and split carriageways. No turn restrictions.
- 19 Job 3 follow-up. section a dense and b compact, write-package, build, trials and tests. Corrected left/right vertex order and separated ground halves against hwy1/build-leg. Check banking, benches and interpolated tile frames first.
- 20 Job 14 follow-up. drive, drive-cli, CLI, build, guide and drive test. --drive writes events for each direction and speed, no pictures. Road strip only, no streamed scene. Multiple build entries run separately. Harness not run.
- 21 Job 9 follow-up. styles, write-leg, world/styles/route, race/legs and story, ui/page and interface, render/look water, verge and tunnels, world road-scenes and road-signs, style tests. Check mapped checkpoints and neutral screens. Legacy story, signed route markers and real works suppressed for active map looks.
- 22 Geography review. projection, write-leg, horizon, globe and projection tests. Replaced spherical conversion to meet route scale checks at low latitude. Test round trips, date line and far edges.
- 23 Job 4 follow-up. ground/e, now, index, retention, trials, audit and tests. Ground e monotone cubic alone, a and d use it as their base. Report includes surveyed sample change, coast vertex changes and river bed fall. Verify seams and constrained level exceptions.
- 24 Job 10 follow-up. towns/furniture a fixed side and b alternating with driveway access, write-land, trials, build, tests. Check railway halts, field boundaries and cross-street clearance. Placement conservative where roads are close.
- 25 Job 15 follow-up. workers, horizon, build, guide and tests. Compare --workers 1 and 8 on same cache with --check. Worker count bounded by estimated input size. No scaling measurements.
- 26 Jobs 6, 8 and 14 follow-up. cross/clearance, cross/index, profile, write-land, audit and tests. Check mapped over/under marks, rail gaps and short feeder roads. Exact crossing gaps do not include full swept deck width.
- 27 Handoff. Explicit trial defaults, grid and speed checks, measured tile size in reports, supplied height interpolation, guide and formatting across map-maker, styles and tests. Final npx tsc --noEmit passed. Start with the run-out fix and inspect the downstream report before attempting a drive.
- 28 Job 1. diagnostics, check-map, read-map, make-map and map-check tests. Added independent orientation evidence and machine-readable file errors. Check sparse stream evidence first. Row reversal is advisory.
- 29 Job 2. import-flat, import-osm, osm-path and relations, import-cli, colab, read-map, types, globe, write-land, format and tests. Check partial relations, DEM CRS overrides and untagged member ways. Unhandled restrictions listed.
- 30 Job 3. cache, build, write-package, write-leg, stage tests. Atomic receipts guard all generated stages and saved lane evidence follows tapers. Check interrupted runs and the long fixture. No make:map run in this pass.
- 31 Job 4. ground/drainage, index, now and tests. Fixed job 3 report writer type. Priority flood builds a shared catchment graph for a and d. Check coast polygons and terraces near surveyed peaks. River tolerance still overrides carving.
- 32 Job 5. design/controls, line, now, resample and line tests. Refit after obstacle and shift checks. Check close parallel roads, tight loops and in-town speed transitions.
- 33 Job 6. design/escape, approach, profile, types, build, styles, write-land, road-links.ts, lane-paving.ts and road-markings.ts. Check draping over the crown, link contacts and downhill gravel beds. Crown applied in lane paving only.
- 34 Job 7. design/panels and support, types, build, styles and highway-structures.ts. Check pier exclusion against mapped channels, portal joins, long spans across legs and wall side heights.
- 35 Job 8. cross/layout and index, profile tests. Check loop clearance, short approaches, circles, turn tapers and repeated street crossings. Check connectivity through the link compiler.
- 36 Job 9. styles, land and wildlife consumers from the job list, regional-weather, tile-land, corridor-ground and far-terrain, fixtures and style tests. Compare 3000 habitat, palette and forest cases. Supplied names have a base palette for unspecified attributes.
- 37 Job 10. towns/index, build and write-land. Refit plots after ramps, include generated streets in crossing design, weight crops and orient plans. Inspect town edges near railways and wetland.
- 38 Job 11. ground/edge, horizon, src/ui/minimap and minimap-data. Check extrapolated terrain, climate snow and holes in mapped shorelines. Offshore terrain is synthetic.
- 39 Job 12. signs through styles, passing-zones, render/road-markings, world and road-sign-art. Fixed wildlife weights for mixed herds. Check tile edges, marker offsets, visibility and custom colour values.
- 40 Job 13. styles, warm, world/styles/models, route, warm, land-things, tests. Bake selected colours and geometry, use tree fallbacks. Check physical walls, flatness limits and triangle caps before publishing.
- 41 Job 14. verification, retention, audit, build and tests. Use existing known-fault keys, propagate downstream faults, drive all legs by default after generation. Check sprite fallback attribution and signs. Physics harness uses an isolated surface.
- 42 Job 15. repeat, build, CLI, stage tests, MAKING-A-MAP. Switch worker counts during --check, hash downstream outputs and include metrics in comparison rows. No timing or memory claims.
- 43 Job 16. cross/index, styles/select, route, forest-mix, snow-line, climate, bank, road-links and flat-out. Review exact shared nodes, weather across noncontiguous styles and banking on leg two.
- 44 Job 1 trial c. coverage, trials, check-map, map-check tests. Compare at seams and narrow missing patches. Interior traces capped at 65 per section.
- 45 Job 14. drive-surfaces, drive-cli, drive, build and guide. Check tile seam crossings, rebase and reverse motion. Scene details and traffic remain separate from the drive.
- 46 Jobs 9 and 13. Blender recipes, styles, build, land-map, verification and warm. Review hanging vines, palm silhouettes and palette selection. Tree costs are estimates until export.
- 47 Job 1. package.json and make-map.mjs. Removed duplicate npm entries. Check --map, --fixture and the original no-argument minimap path.
- 48 Jobs 9 and 13. planting, build, ui/interface and warm tests. Check vegetation profiles, water exclusions and standalone route text. Mapped tree species use existing cards until art export.
- 49 Job 4. ground/comparison and retention, build, guide, ground tests. --compare-ground gives a table of actual per-trial changes when built. --all-heights removes the sampling limit in that table.
