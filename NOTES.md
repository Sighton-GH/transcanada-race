# Pack 3
Written only. No tests, drives or map audits run. Replays use recorded transforms with simulation paused. Select roads:now for the original alignment. Set ?try=roads:d,ends:c,rivers:b,slopes:b,seams:a before loading. Do not use geometry trials on old recordings. Worker receives choices in the open message. Verify cache parity.
1 code written — road-links, link-profile, trials/pack-3 and tests. a constrained cut/fill via existing ground chains, b Gaussian fit, c final relaxation, d smoothed earthwork fit. Check rejection counts, host junctions, clearance and 100 km/h launches first. Paths retained with solid bollards at free entrances. Generator prunes infeasible links after refitting. Conservative anchors may reject valid roads. Trials recompute noses and crossings.
2 code written — road-links, road-link-meshes, bridge-return and tests. a extends spans and bank, b joins deck and approach into a capped body, c moves footings beyond obstructions. Check r240 and r233 first. Check suspended returns over skew lower lanes.
3 code written — outline, build-roadside, roadside-buildings, land-things, building-shapes, road-link-meshes, outline tests. Integrated polygon overlap, far footprint guard, disjoint wing grids, shoulder and stripe trimming. Added pavement-cut and a three-line hook in shared world-streaming-pilot.ts. Check roof joins, median paint, tile edges and partial pavement intersections.
4 partial — scripts/audit-map, package, ADDING-ROADS, synthetic-map test. Strict all-fault gate. Seeded profiles only. Land audit samples water polygons and wire cell joins. Road generator now refuses unsafe grades and isolated decks, so existing data may block generation. Need rendered wire, water, floating object and mesh checks and full synthetic leg.
5 partial — channel, water-course, inland-water, profiles.py, channel tests. a low filter b downstream network c gap fallback. Check gorge and tile seams. Generator calls scripts/water/roads.mjs for both carriageways and ramps. Need regeneration, bank coverage and colour validation.
6 partial — tile-land, land-map, land-scatter, lot tests. Extend paved pads, clear brush from mapped pavement, mask brook paint through verge. Verify transitions at lot boundaries. Rails, concrete intersections, pipe mouths and loose fill outstanding.
7 partial — habitat, land-scatter, land-things and tests. a regional brush and scree, b rotated groups. Check speed and sign visibility. Existing tree and grass mix retained, gullies still pending.
8 partial — town-look, roadside-buildings, building-shapes and tests. Approximate centres and aesthetic assumptions for 12 towns, modelled heights, shop bays, canopies and roof pitches. No photo comparisons. Verify street furniture, yards, parking and lighting.
9 partial — land-notices, land-stops, road-links/compile and summit tests. Two arch dimensions estimated. Check summit clearance and scale booth apron. Additional median candidates require regeneration and fitted alignment checks. r21 needs drive review under profile trials.
10 partial for link meshes — seams:a splits asphalt into lane strips (now default). Files road-link-meshes, pack-3 and lane-cuts tests. Verify at 48.4 and check collision sampling along tapered joins. Main highway mesh unchanged.
Backup 11 follow-up — worker startup, trial d, road generator guards, map-source, audit-land and water/roads. Run audit:map on the base and working geometry before merging. Audit uses page defaults. Use --trial roads:d,ends:c for alternate geometry.
Backup 12 follow-up — launch estimate at three speeds in both directions, bridge return trial c and regression cases. Review false positives at short ramps, deck clearances and omitted hosts.

Type check 15 failed

```
src/app/world-streaming-pilot.ts(497,48): error TS2304: Cannot find name 'shoulder'.
```
