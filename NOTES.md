# Pack 3
Written only. No tests, drives or map audits run. Replays use recorded transforms with simulation paused. Select roads:now for the original alignment. Set ?try=roads:d,ends:c,rivers:b,slopes:a,seams:a,towns:a,lots:b before loading. Do not use geometry trials on old recordings. Worker receives choices in the open message. Verify cache parity.
1 code written — road-links, link-profile, trials/pack-3 and tests. a constrained cut/fill via existing ground chains, b Gaussian fit, c final relaxation, d smoothed earthwork fit. Check rejection counts, host junctions, clearance and 100 km/h launches first. Paths retained with solid bollards at free entrances. Generator prunes infeasible links after refitting. Conservative anchors may reject valid roads. Trials recompute noses and crossings.
2 code written — road-links, road-link-meshes, bridge-return and tests. a extends spans and bank, b joins deck and approach into a capped body, c moves footings beyond obstructions. Check r240 and r233 first. Check suspended returns over skew lower lanes.
3 code written — outline, build-roadside, roadside-buildings, land-things, building-shapes, road-link-meshes, outline tests. Integrated polygon overlap, far footprint guard, disjoint wing grids, shoulder and stripe trimming. Added pavement-cut and two hooks in shared world-streaming-pilot.ts. Check roof joins, median paint, tile edges and partial pavement intersections.
4 code written — scripts/audit-map, package, ADDING-ROADS, synthetic-map test. Strict all-fault gate. Seeded component fixtures for hills, crossings, tunnel, river and buildings. Land audit samples water polygons and wire cell joins. Road generator now refuses unsafe grades and isolated decks, so existing data may block generation. map-mesh integrates installed ground, solids, wires and face checks. Validate runtime and terminal false positives.
5 code written — channel, water-course, inland-water, profiles.py, channel tests. a low filter b downstream network c gap fallback. Check gorge and tile seams. Generator calls scripts/water/roads.mjs for both carriageways and ramps. Added low terrain fallback, bank bisection, contact clipping, look/water palette, optional render/world metadata and six crossing cases. Regenerate profiles in integration. audit-water.json estimates mapped area from terrain vertices and reports final sheet area.
6 code written — tile-land, land-map, land-scatter, lot tests. Extend paved pads, clear brush from mapped pavement, mask brook paint through verge. Verify transitions at lot boundaries. land-rails embeds ballast, structure-bed cuts terrain through a shared installer hook. land-things adds recessed culvert mouths. Review fill at retaining walls.
7 code written — habitat, land-scatter, land-things and tests. a regional brush and scree, b rotated groups. Check speed and sign visibility. inland-water shapes gullies before planting, land-map varies grass patches, land-scatter thins trees along slides. Check tile boundaries and performance.
8 code written — town-look, roadside-buildings, building-shapes and tests. Approximate centres and aesthetic assumptions for 12 towns, modelled heights, shop bays, canopies and roof pitches. No photo comparisons. land-homes, land-scatter, land-things and tile-land add yards, street trees, walkways, parking stripes and varied lamps. Review nighttime occupancy and sidewalk grades.
9 code written — land-notices, land-stops, road-links/compile and summit tests. Two arch dimensions estimated. Check summit clearance and scale booth apron. Generator checks both edges at 2 m intervals after fitting. Regeneration remains for integration per no-build rule. r21 needs drive review under profile trials.
10 code written — seams:a splits asphalt into lane strips (a default). Files road-link-meshes, pack-3 and lane-cuts tests. Verify at 48.4 and check collision sampling along tapered joins. lane-paving and corridor-grading split both main carriageways. Check tests expecting two vertices per original row with seams:now.
Backup 11 follow-up — worker startup, trial d, road generator guards, map-source, audit-land and water/roads. Run audit:map on the base and working geometry before merging. Audit uses page defaults. Use --trial roads:d,ends:c for alternate geometry.
Backup 12 follow-up — launch estimate at three speeds in both directions, bridge return trial c and regression cases. Review false positives at short ramps, deck clearances and omitted hosts.

Backup 15 had an undefined shoulder in the structure installer. Backup 16 limits that call to the available road surface.

Backup 20 referenced the road locator before initialization. Backup 21 initializes it before erosion.

25 — Road trial e projects elevations into clearance intervals while fixing bridge and junction stations. Compare rejection counts with d. Fixed now selection and invalid-choice fixture. scripts/road-links derives output names from the route manifest. Check generated names before merging.

26 — scripts/audit-links shares the CLI road and bridge checks with seeded, multi-link leg tests. Verify generated faults and installed mesh reporting separately. All ten jobs have code and test fixtures. Integration still needs regeneration, tests, audits, visuals and driving.

27 — roads:f propagates allowable elevations forward and backward before fitting. Compare feasible road counts with e on short connections. Files link-profile, road-links, trials and link-profile tests.

28 — ends:d checks both half bays of each return at one metre spacing. Review skew roads and parapet clearance. Files bridge-return, road-links, road-link-meshes, trials and bridge-return tests.

29 — scripts/map-mesh reads visible building parts and checks same-material roof and asphalt overlaps. Added synthetic-map fixture. Review tiny trim overlaps and memory in dense sections.

30 — rivers:d uses median filtering and pooled downstream levels. Kept lakes out of river propagation and protected surveyed crossing levels from fallback. Check lake outlets and gorge transitions. Files channel, water-course, inland-water, trials and channel tests.

31 — lots:b grades mapped paved edges to 4% where movable. Audit flags residuals over 10% before later mesh thinning. Compare lots:a pads and lots:now. Check protected road edges. Files lot-grade, tile-land, map-mesh, trials, lot and selector tests. Shared edits pass land use in world-streaming-pilot and optional slope metadata in render/world.

32 — slopes:c plants along contours with wind and moisture exposure approximated by aspect and wetness. Check tree counts and cut slopes. Files habitat, land-scatter, trials and habitat tests.

33 — towns:b varies street and building details with centre and frontage distance. towns:now skips local profiles. Review estimated catchments. Files town-look, roadside-buildings, trials, town and selector tests.

34 — land-stops and tile-land use full service strip bounds for pavement, clearing, shoulder grading and openings. Added per-site clearing and tile crossing cases to summit tests. Check strip continuity and booth placement on tile edges.

35 — seams:b centres texture in each lane and compresses the sampled width near a taper tip. Check highway and ramp grain in both directions. Files lane-paving, road-link-meshes, trials and lane-cuts tests.

New comparison preset for integration
?try=roads:f,ends:d,rivers:d,lots:b,slopes:c,towns:b,seams:b
Original trial settings
?try=roads:now,ends:now,rivers:now,lots:now,slopes:now,towns:now,seams:now
These switches cover the listed trials only. Shared fixes such as duplicate removal still apply. Use start-here for an unchanged comparison.
