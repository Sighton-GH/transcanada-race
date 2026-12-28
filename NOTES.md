# Pack 7 • G02 G03 G15 G29
All 13 jobs have partial implementations. Rows 14 onward update the earlier entries. No tests, builds or map generation run. Costs are estimates per km. Start with worker parity and the all-leg audit. Switches default to now. Example `?try=land:d,ride:d,bank:c`. Generator accepts `--trial land:d,ride:d,bank:c` and `--check`. Use 26 or later for the audit.
Land a/b/c 0 extra faces, lattice up to 0.15 MB per join, clipping budget 2000 faces.

01 Partial land a/b/c. Shared datum and owner cells. Check holes on bends and near roads. Offline bake and common triangulation remain. Pilot passes fields.
src/app/tile-workshop-host.ts, src/app/tile-workshop.ts, src/app/world-streaming-pilot.ts, src/trials/pack-7.ts, src/world/corridor-ground.ts, src/world/join-field.ts, tests/pack7-land.test.ts
Ride a/b/c no mesh increase, temporary solver arrays ~0.1 MB/1000 rows.

02 Partial ride a/b/c. Held junction blocks and constrained smoothing. Check infeasible pins, clearance and 100 km/h launches. No new removal rule.
src/trials/pack-7.ts, src/world/network-profile.ts, src/world/road-links.ts, tests/pack7-ride.test.ts
Supports a/b reuse abutments, max 12 new deck rows/link (~600 faces, .12 MB).

03 Partial support a/b. Reuses deck, parapet and wall builders. Check wing ends, creek pipes and rail coverage. No new culvert survey.
src/trials/pack-7.ts, src/world/link-support.ts, src/world/road-link-meshes.ts, src/world/road-links.ts, tests/pack7-support.test.ts
Bank a/c up to 1200 triangles, ~0.11 MB. b no new faces. Shader shared in render/look/water.

04 Partial bank a/b/c. Check edge interpolant, pools and step heights across packages. No guaranteed inter-leg descent, tidal mud or full bank ecology.
src/app/inland-water.ts, src/render/look/water.ts, src/trials/pack-7.ts, src/world/river-bank.ts, src/world/water-course.ts, tests/pack7-water.test.ts
Canyon a/b/c redistribute existing ground allowance. No added budget.

05 Partial canyon a/b/c. Check sight estimates and silhouette. Second relief is a displacement layer, only outcrops can overhang.
src/trials/pack-7.ts, src/world/canyon-error.ts, src/world/close-ground.ts, src/world/rock-pieces.ts, tests/pack7-canyon.test.ts
Rock a/b charge 10, 18 or 34 triangles against existing cap. No new draws.

06 Partial rock a/b. Terrain collision triangles and shader wear. Check near shader coverage and contact, avoids overlap but no vertical pile packing.
src/render/land-shader.ts, src/trials/pack-7.ts, src/world/rock-pieces.ts, src/world/rock-rings.ts, tests/pack7-stone.test.ts
Parking a/b 56–104 triangles per car, 42 detailed per tile, about .45 MB delta. Shared road-model constants exported in render.

07 Partial parking a/b. Shared traffic profiles and solid records. Check wheels and crash handoff. No dynamic activation, boat or farm rigs yet.
src/render/road-models.ts, src/trials/pack-7.ts, src/world/land-things.ts, src/world/parking-shapes.ts, tests/pack7-parking.test.ts
Homes a/b max 96 upgrades x 90 triangles x 256 bytes <2.3 MB/tile. Distant boxes 10 triangles each.

08 Partial homes a/b. Pilot supplies land use. Check driveway registration, regional variants and Vancouver bytes. Distant boxes batched, no GPU instancing yet.
src/app/world-streaming-pilot.ts, src/trials/pack-7.ts, src/world/building-shapes.ts, src/world/frontage.ts, src/world/roadside-buildings.ts, src/world/street-detail.ts, tests/pack7-homes.test.ts
Junction a/b no extra pavement triangles. Paint up to 256 extra ribbons ~.06 MB.

09 Partial mouth a/b. Short-edge weld, deck-aware drape and chevrons. Check slivers and outline continuity. Rumble strips pending.
src/trials/pack-7.ts, src/world/junction.ts, src/world/mouth-weld.ts, src/world/road-link-meshes.ts, tests/pack7-mouth.test.ts
Furniture a/b 32 mapped site batches capped at ~2000 triangles, .3 MB per tile.

10 Partial civic a/b. Stored tags and optional Colab query, mapped fixtures. Check placements, rules and duplicate crossings. Site ground and industrial silhouettes incomplete.
scripts/surroundings/build-surroundings.mjs, scripts/surroundings/civic.mjs, scripts/surroundings/furniture.py, scripts/surroundings/land-common.mjs, src/trials/pack-7.ts, src/world/civic-fittings.ts, src/world/land-classes.ts, src/world/street-detail.ts, tests/pack7-civic.test.mjs
Tiles a/c 8 bytes vs 24 per packed render vertex. b/c 128 m visual blocks, fallback at 256 blocks or 15% duplication. Physics unchanged.

11 Partial parcels a/b/c. TypeScript produced no diagnostics. Check transfer and cancellation. Renderer expands on receipt. No neighbour cache or GPU codec.
src/app/tile-parcels.ts, src/app/tile-render-buffers.ts, src/app/tile-workshop-blocks.ts, src/app/tile-workshop-codec.ts, src/app/tile-workshop-host.ts, src/trials/pack-7.ts, tests/pack7-tiles.test.ts
Generators no added runtime geometry. Check operates in a temporary copy.

12 Partial generator check mode, bounded missing heights, keep steep roads, all-leg audit and fixtures. Check alternate package paths and map parity. Per-step omission reporting incomplete.
scripts/audit-map.mjs, scripts/leg-guard.mjs, scripts/make-leg.mjs, scripts/map-source.mjs, scripts/road-links.mjs, scripts/water/profiles.py, tests/pack7-leg.test.mjs, tests/pack7-mouth.test.ts
Carryover a/b no additional faces. Fit irrigation to full circle, stitch catch fences and constrain lot slopes.

13 Partial carry a/b. Revisited field exclusion, flume probes, catch nets and diagonal lot grades. Check tile boundaries, missing survey points and conflicting lot pins.
src/trials/pack-7.ts, src/world/forest-work.ts, src/world/highway-walls.ts, src/world/lot-grade.ts, src/world/pivot-fit.ts, tests/pack7-carry.test.ts
Land d clips within the shared 820 m corridor. Up to 2000 split faces, .25 MB. Offline lattice quantized to decimetres.

14 Land follow-up a/d. Offline grid step, bend compensation, 8 m common transect. Check transitions at 36 and 820 m, missing data, loops and channel cuts.
scripts/join-grids.mjs, scripts/make-leg.mjs, scripts/map-source.mjs, src/trials/pack-7.ts, src/world/corridor-ground.ts, src/world/generated/join-grids.ts, src/world/join-clip.ts, src/world/join-field.ts, tests/pack7-land.test.ts
Ride d uses shared constraints and nearest active pair projection. No new geometry.

15 Ride a/d now co-solve junction contacts across roads. Reject worse components, never delete their links. Check infeasible fixed contacts and stacked approaches.
src/trials/pack-7.ts, src/world/network-profile.ts, src/world/road-links.ts, tests/pack7-ride.test.ts
Support c: 8 extra pipe mouths at 160 triangles plus 30 guarded bays per tile ~.34 MB.

16 Support c. Extend brook mouths to covered non-bridge link crossings and add capped high-bank parapets. Check short pipes, skew mouths and collision clearances.
src/trials/pack-7.ts, src/world/land-things.ts, src/world/link-support.ts, src/world/road-link-meshes.ts, tests/pack7-support.test.ts
Water follow-up: shared station constraints at generation, no new geometry. Signed bank data reuses existing byte.

17 Bank follow-up. Cross-package course ties, signed shoreline cutoff, slope-driven foam. Check residual floor conflicts, ShaderMaterial translation and map limits.
scripts/water/continuity.py, scripts/water/profiles.py, src/app/inland-water.ts, src/render/look/water.ts, src/world/water-course.ts, tests/pack7-water-joins.py
Canyon d/rock c: support planes and up to two loose stones per ledge paid from existing cap.

18 Rock c and canyon d. Crown-supported chips and curvature error share existing budgets. Fixed forest clearance predicate reported by TypeScript. Check support normals.
src/trials/pack-7.ts, src/world/close-ground.ts, src/world/forest-work.ts, src/world/rock-pieces.ts, src/world/rock-rings.ts, tests/pack7-stone.test.ts
Parking c: up to 4 rest-stop rigs per piece, ~900 triangles and .15 MB. Per-model batches reuse traffic design lines.

19 Parking c. Per-model batches, solid and vertex ranges, rest rigs and reversible motion adapter. Pack 5 must bind dynamics and GPU updates. Check truck and boat axle fit.
src/trials/pack-7.ts, src/world/land-stops.ts, src/world/land-things.ts, src/world/parked-body.ts, tests/pack7-parking.test.ts
Homes c: 4 templates per tile, 10 triangles each, 48 bytes of basis and 64 bytes GPU matrix per background house. Cap near extras at 64.

20 Homes c. Four instanced background templates, regional roof slopes and dormers. Shared render/world skips damage on distant templates. Check bounds, lighting and transition when far from highway.
src/app/world-streaming-pilot.ts, src/render/facades.ts, src/render/world.ts, src/trials/pack-7.ts, src/world/building-shapes.ts, src/world/facade-mesh.ts, src/world/roadside-buildings.ts, tests/pack7-homes.test.ts
Mouth c: 48 extra ramp cross-sections/group, max 96 rumble tabs/tile. ~1600 faces or .3 MB.

21 Mouth c. Refine curved rows and use maximum-altitude cuts, drape, chevrons and capped rumble bars. Check slivers and shared boundaries. TypeScript clean through 20.
src/trials/pack-7.ts, src/world/curved-mouth.ts, src/world/junction.ts, src/world/pavement-cut.ts, src/world/road-link-meshes.ts, src/world/road-links.ts, tests/pack7-mouth.test.ts
Civic c: limit 24 sites, 96 triangles each, .36 MB, mapped area tags classified before generic land.

22 Civic c. Site-specific ground, stacks, aggregate piles and mapped crossing preference. Check building, railway and street exclusions in dense towns.
scripts/surroundings/build-surroundings.mjs, scripts/surroundings/civic.mjs, src/trials/pack-7.ts, src/world/civic-fittings.ts, src/world/street-detail.ts, tests/pack7-sites.test.ts
Parcels d: no triangle increase. Weak cache holds 256 keys, split transfers at render partition boundaries.

23 Parcels d helper and tests only. Wiring completed in 24.
src/app/tile-parcels.ts, src/app/tile-workshop-share.ts, src/trials/pack-7.ts, tests/pack7-tiles.test.ts

24 Parcels d. Wired per-part transfer, weak topology sharing, cancellation and failed-install disposal. Check release while transferring. Supersedes 23.
src/app/tile-parcels.ts, src/app/tile-workshop-host.ts
Generator follow-up zero runtime cost. Audit observes all trial switches and expands instanced shells.

25 Generator and audit follow-up. Actual package fixtures, trial forwarding, instanced facade audit, 820 m land inspection, parked ranges and uphill water. No generated outputs or baselines changed.
scripts/audit-links.ts, scripts/make-leg.mjs, scripts/map-mesh.ts, scripts/road-links.mjs, scripts/route-parity.mjs, scripts/synthetic-leg.mjs, tests/pack7-synthetic.test.mjs

26 Keep open parcel edges at source precision and limit audit transforms to instances. TypeScript clean. Check seam continuity and transfer savings including the 16 bytes per boundary vertex.  
NOTES.md,scripts/map-mesh.ts,src/app/tile-workshop-codec.ts,tests/pack7-tiles.test.ts
