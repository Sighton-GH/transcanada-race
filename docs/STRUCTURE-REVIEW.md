# Highway 1 structure review

**Joined with the mapped line.** The builders below were run again on it. Kilometres in this report and in `plans/highway-structures/structures.csv` are on the older line. The two Salmon Arm bridges near 50.6935, −119.3277 that this report lists as too far away now lie on the road and match the map. Three deck runs of the road package were on roads the line has left, and are gone. The closed linings that the line branch drew at km 728–731 gave way to the open galleries, whose roofs cover both directions there.

G03 geography and G15/G16 visual and performance work. This is an intermediate candidate based on acff39f. Code through 91d0775. The accompanying structures.csv lists 710 projected entries, including planned spans, conditional wall runs and deferred crossings. Coordinates are centres on this road, not survey monuments. No route packages, road elevations, lane counts, ramp layouts or mapped road files changed.

## Rebuild after moving a route

Use Node 24 and npm ci. Run these from the project root, in order. The Hope compiler reads the manifest. Port Mann and Second Narrows use geographic anchors calibrated against the original road.

```sh
node scripts/highway-structures.mjs build
node scripts/east-structures.mjs
node scripts/canyon-structures.mjs
node scripts/pass-structures.mjs
node scripts/river-structures.mjs
node scripts/canyon-tunnels.mjs
node scripts/highway-walls.mjs
```

The eastern compilers project latitude and longitude against the leg manifests. Review changes if the route moves beyond the source buffer. Refresh the BC extract with `node scripts/east-structures.mjs fetch` before rebuilding if needed. Run the structure tests and check the mapped crossings again after rebuilding. The additional Banff decks are counted separately from the four existing twin boxes.

## Sources and interpretation

- Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). BC Ministry of Transportation and Transit, MOT_ROAD_STRUCTURE_SP via [OpenMaps WFS](https://openmaps.gov.bc.ca/geo/pub/wfs). The eastern extract retains 492 records with at least one vertex within 180 m of the route from 2,315 returned. Its query and licence are inside the compressed GeoJSON. The western extract is the existing Hope inventory.
- [© OpenStreetMap contributors, ODbL 1.0](https://www.openstreetmap.org/copyright). The repository's highway-1-roads.json.gz snapshot supplies Banff crossings, avalanche galleries, selected highway spans and the Phase 4 test line. Derived map data are available under ODbL 1.0. See DATA-PROVENANCE.md. No photographed geometry was traced.
- [Project facts](https://www.kickinghorsecanyon.ca/about/facts-features/), [Parsons design account](https://www.parsons.com/2026/07/solving-complex-challenges-through-innovative-design-kicking-horse-canyon/), [project drone photographs](https://www.kickinghorsecanyon.ca/about/photos-and-videos/) and [Park Bridge photograph](https://www.kickinghorsecanyon.ca/previous-phases/) informed review. Checked the four bridge lengths, materials and project totals against [Engineering News-Record, July 2023](https://www.enr.com/articles/56764-cliffhanger-451m-upgrade-for-treacherous-stretch-of-highway-1-in-british-columbia). [Parsons project photographs](https://www.parsons.com/project/kicking-horse-canyon-phase-four-british-columbia-canada/) informed the order of the cuts. The published 4.8 km four-lane divided highway includes 30–70 m bridge spans over gullies up to 65 m deep and low viaducts mostly under 5 m above ground. Actual heights in the game depend on the unchanged road and terrain. BC centre positions and map endpoints are observations. Spans, heights, wall sides inferred from line direction, profiles and support placement are models.

## What changed

The 16 eastern BC crossing candidates use the same mapped-crossing exclusions as Hope with live pavement checks. Twelve defer to existing geometry or nearby links. Tank Hill and three wildlife decks remain, plus two new OSM wildlife decks in Banff. Road decks have a 2% crown. Skew crossings use local grade projected along the deck, capped at 2% for roads, 1% for rail and 1.5 m total rise. Perpendicular crossings and wildlife decks remain level along their length. A nearby pavement can suppress a candidate even when its crossing is incomplete.

Sheep, Bighorn, Frenchmans and Blackwall use 108, 160, 134 and 110 m respectively. Nine viaducts total 1,858.5 m on this alignment. Their nominal pier spacing is 23 m, subject to sampled rows, ground and road clearances. Four modelled uphill cuts have 8–18 m ditches and 1,200 m of fence in all. The BC wall inventory supplies 256 candidate runs across the route. Individual panels require at least 1.2 m relief and clear space beside links. Their full recorded length is not necessarily drawn. Seven modelled MSE walls total 1,203 m, plus one 95 m concrete wall. The allocations and positions are estimates. The four catchment curbs are separate from the inventory.

Eight Rogers Pass galleries replace closed linings. The existing lighting shader and camera light model admit daylight through the open bays. Nineteen highway crossings receive girder or truss details in addition to the common bridge builder. Seven Fraser tunnel pairs use the closest shoulder stations to BC endpoints. China Bar spans 635.2 m against 637.12 m recorded. Cassiar's south facade has four overhead curves sharing two unobstructed bores.

Park and Yoho have braced girders. Bruhn follows the [BC replacement](https://www2.gov.bc.ca/gov/content/transportation-projects/highway1-kamloops-alberta/rw-bruhn-bridge) that opened to two lanes in October 2026. Revelstoke has inclined end posts and open approaches based on a distant [DriveBC view](https://www.drivebc.ca/images/586.jpg). Truss dimensions, girder depths and details on other crossings remain estimates.

## Audit disposition and road handoff

| Joined km | Finding |
| --- | --- |
| 0.6–0.7 | OSM 202486162 and 287132591 meet near the terminal. The mapped crossing and existing bridge are close. The precise deck start remains unresolved. |
| 15.4–15.6, 24.1–24.4, 27.6–27.8 | Kept existing approach and railway-area decks. The map mismatch alone does not establish which end to remove. Verify the Second Narrows approach and Boundary Road overlaps. |
| 227.8–228.3 | China Bar north end near 49.80874, −121.45334 had a short tunnel flag and a known underlying grade issue. Only the lining and cover intervals changed. |
| 260.2 | OSM 1476348744 and BC Jackass Mountain temporary crossing support a deck. |
| 292.1–295.9 | OSM 1436947779–1436947782 form a nearly continuous bridge tag. BC has discrete Tank Hill and Nicomen structures. No continuous four-kilometre deck inferred. Investigate near 50.2551, −121.4477. |
| 470.9–471.1, 644.5–644.6, 761.1–761.4 | Added projected paired spans. Clanwilliam near 50.9689, −118.3591 and Quartz Creek near 51.4784, −117.3607 have large line offsets. The projected Quartz interval is particularly uncertain. |
| 609.5–609.7, 657.4–657.5 | Retained. BC Craigellaghie and OSM 89482899 support the first. OSM 164835153 crosses the section join near the second. Review extents. |
| 701–704, 728–731 | Eight galleries, including a paired plain tunnel tag treated as a gallery. Near 51.3241, −117.4675 the road package still has one pavement for a mapped divided road. |
| 808.6–808.8, 809.2–809.6, 810.8–811.5 | Grouped OSM ways cross several named pieces. BC centres plus modelled lengths take precedence. Recheck gaps against the new road near 51.2999, −116.9073 and 51.3059, −116.8797. |
| 812.8–813.3, 814.9–815.1, 816.8 | Yoho, Kicking Horse cantilever and Park use paired map endpoints. Existing bridge flags can still extend beyond the details. Park's projected interval includes approaches. |

## Evidence and next checks

The updated code passed 37 focused tests in 17 files, production build, budget and requirements audits and the Chromium highway-map smoke test. Standalone single-worker `npm run verify` passed type checking and lint. Vitest recorded 2,531 passes, 79 framework skips and two failures in drawn-game.test.ts. The garage exceeded 60 seconds and the following chase could not find a control. Both failures also reproduced on unchanged acff39f. No existing tests or limits were changed.

The previous full-route Rapier drive covered 943.886 km with zero impacts and four wheels grounded at all six joins. The updated code passed new Rapier probes of 5 m clearance in both directions at eastern spans and chase-camera clearance at 180 km/h through all eight galleries. These check generated solids, not moving traffic. The full-route drive and paired pictures predate the final geometry simplification.

The independent audit checks 309 OSM ways in both directions. It documents 25 exceptions by way ID, 19 unmatched game bridge runs and two approach overlaps. Synthetic removals, duplicates and displacements must fail. This tests mapped coverage and positions. It cannot establish solidity, clearance or completeness of the source map.

## Photo review

The paired software views compare acff39f and c28bd35. Bighorn shows a girder deck and uphill cut, with much less valley depth and ditch definition than the project drone view. Park has a deep fascia and flared pier heads where the ground allows over 15 m of clearance. The game terrain limits how much of the real span is visible. [DriveBC’s west-facing Jack McDonald view](https://www.drivebc.ca/images/1161.jpg) puts the open bays on the right eastbound. The real roof slopes more steeply and columns are closer together. The other seven openings use the overall Canadian MRDEM slope, least certain at the third and fifth sheds. No imagery is redistributed.

## Updated performance results

Phase 4 geometry fell from 18,356 to 12,232 vertices and from 25,346 to 21,970 triangles across three streamed tiles. Straight sections retain a 2.5 cm sampled error bound. Nearby pieces share a draw within a 600 m box and 4,096 triangles, with cables kept separate. The paused cockpit passes now prepare distant terrain, forest, verge blades and traffic glazing.

The three updated short samples recorded zero shader or pipeline builds. The longer drive from km 808.25 to 813.86 recorded **six shader modules and five pipelines** for roadside scene 47 near the end. Its solid objects, lamps, signs, glows and stains still need real draw calls in the paused preparation pass. No structure material appeared in that trace. See proof/iteration/extended-808.25.txt.

Extreme cockpit on a 2560 × 1440 display, 3200 × 1800 internal resolution, WebGPU null backend. CPU times are frame callback milliseconds. Draws and submitted triangles are ten-frame averages across passes. Memory is the sampled peak. The earlier bundle requested 14–18 seconds and the updated and base runs requested 18 seconds after four seconds of warmup and the draw sample. Different streaming progress affects these short measurements.

| Start km | Build | Frames | CPU p50 ms | CPU p95 ms | Draws | Concrete + steel draws | k triangles | Buffer MB | Texture MB | Heap MB | Shaders | Pipelines |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 808.5 | acff39f | 94 | 177.5 | 342.8 | 337 | 0 | 5401 | 74 | 1246 | 400 | 6 | 3 |
| 808.5 | 1485cf4 | 75 | 172.1 | 411.5 | 378 | 24.0 | 4982 | 71 | 1246 | 364 | 8 | 4 |
| 808.5 | 91d0775 | 95 | 174.1 | 320.0 | 372 | 19.8 | 5323 | 80 | 1246 | 384 | 0 | 0 |
| 701.78 | acff39f | 86 | 200.6 | 350.0 | 466 | 0 | 4892 | 110 | 1246 | 405 | 6 | 3 |
| 701.78 | 1485cf4 | 72 | 213.2 | 406.7 | 475 | 9.0 | 4917 | 104 | 1245 | 415 | 6 | 3 |
| 701.78 | 91d0775 | 84 | 201.5 | 349.8 | 443 | 8.9 | 4428 | 89 | 1245 | 383 | 0 | 0 |
| 60 | acff39f | 85 | 192.6 | 322.2 | 632 | 4.0 | 3259 | 117 | 1258 | 443 | 0 | 0 |
| 60 | 1485cf4 | 85 | 197.3 | 341.0 | 634 | 4.0 | 3238 | 122 | 1258 | 437 | 0 | 0 |
| 60 | 91d0775 | 85 | 203.3 | 331.6 | 626 | 4.0 | 3173 | 115 | 1258 | 462 | 0 | 0 |

Phase 4 draws fell from 378 to 372, still 35 above acff39f. CPU median rose 2 ms versus the previous bundle and peak buffers rose 9 MB. The samples do not establish a frame-rate improvement. Nearby trees accounted for 3.87 million of 5.32 million submitted triangles, concrete and steel for about 32,000. Profile vegetation and repeated passes on the RTX 5060 first. The 144 Hz target needs 6.94 ms per frame and remains unverified. The accompanying performance-plan.md details options for WebGPU, Rust/Wasm and a custom renderer.

### Quartz Creek bridge extent (January 2027 audit)
The provincial project and contractor's survey account specify a 185 m four-lane structure ([BC project](https://archive.news.gov.bc.ca/releases/news_releases_2020-2024/2021TRAN0002-000004.htm), [TULLOCH](https://tulloch.ca/projects/quartz-creek-bridge-replacement)); designer Stantec describes a 180 m symmetrical three-span steel I-girder system ([designer account](https://acecbcawards.com/quartz-creek-bridge-replacement-project/)). The 224 m projected OSM bridge way union includes extra approach pavement. The satellite view shows the deck joints near 51.479830, −117.360998 and 51.479750, −117.358380 (geographic visual witnesses, not survey coordinates); their projected separation is 184.39 m. The generator centers the published 185 m total extent on those approximate witnesses, 103433.59–103618.59 on the corrected section, overriding only the overlapping raw bridge run. The highway centreline, grade, traffic lanes, and ground elevation source remain unchanged. August 2026 Street View confirms the four lanes, concrete median and the outer parapet with a rail on the bridge; the adjacent approach uses a low concrete barrier. The exact footing centres and span lengths are not verified by these views, so no particular pier design is inferred in this extent fix.

### Quartz Creek concrete median (separate source-backed visual correction)
The [BC project agreement](https://www2.gov.bc.ca/assets/gov/driving-and-transportation/transportation-infrastructure/contracting-with-the-province/documents/24583-0001/scht3_-_38_-_amended-and-restated-community-benefits-agreement.pdf#page=104) specifies a concrete median barrier over the 4.4 km four-laning. The generated section that contains the mapped bridge is 4.409 km long. The August 2026 west-approach Street View shows a concrete barrier between the two directions and the common bridge deck; the previous rendered game view had grass between the carriageways. Keep the mapped carriageway coordinates and widths; use the source-supported centered concrete barrier on the narrow (under 12 m paved-edge gap) sections, leave wider mapped junction medians to their existing geometry and retain mapped openings. On the corrected 185 m shared bridge, pave the strip between the verges rather than drawing two separated slabs. The exact wide-junction barrier and outer approach rail limits remain unverified.

### Port Mann directional collector continuation (January 2027 audit)
The [mapped service way 674010702](https://www.openstreetmap.org/way/674010702) is an access=no one-way service connection, not the continuation of either motorway collector. The August 2026 Street View at the westbound collector joint (49.2119716, -122.8099091) shows a continuous shared grade. Previously the two collectors were each split at the service way and the road fitter treated the service way as their host, dropping the eastbound collector up to 5.15 m below the adjacent shared deck and producing a 16.48% approach grade. The source compiler now joins only direction-consistent same-lane-count adjacent ramps across a restricted service node, when exactly one is a mapped shared-deck collector. It retains the restricted service connection and fits it to the two through collectors instead. Local approach grades are under 4.8% and the through collector edge matches the shared highway height within 0.02 m. The longer inherited north approach has a short 18% grade around km 44.265, and the restricted service connection reaches 12.8%; these remain separate audit items, not certified as surveyed slopes. Road fitting affects only the source group containing the Port Mann collector/service junction, with a versioned, compressed historical pavement archive and lazy spatial index for older saves and replays. Real streamed tests drive both directional collector sections, check the service junction, test the adjacent path and cable/road clearance, and preserve unrelated main-lane poses.
The serial streamed-surface regression probes 159 interior (nonbridge) road rows and adjacent terrain shoulders. The service connection is physically continuous at restricted-road speeds. Coarse terrain beneath the opaque pavement locally drops up to 1.81 m; edge support and actual driving are intact. The older generic under-collector column test reports the same 36 vertices before and after this correction, in km 45.339–45.395 on the north approach; that pre-existing support/extent question remains separate and is not marked as solved.

### North Port Mann collector grade above Mary Hill Bypass (separate source-backed correction)
The [August 2026 Street View](https://www.google.com/maps/@49.22779,-122.8245045,13a,75y,110h,90t/data=!3m7!1e1!3m5!1sABG9mhnFdKiIuCqtnkaDEg!2e0) shows a nearly level collector beside the through lanes, a concrete separator and the marked gore. [Satellite imagery](https://www.google.com/maps/@49.227784,-122.824533,91m/data=!3m1!1e3) confirms the bypass passes beneath the complete approach, not just the main highway. OSM source way 270786060 is the two-lane directional collector and way 183041683 is Mary Hill Bypass with layer=-1. The fitter previously constrained the lower road only under the highway; its later crossing of the parallel collector forced a short artificial 18.1% grade around km 44.265. Extend the under-road clearance constraint across the full width and skew of a future mapped shared-deck collector where it runs closely parallel to the main highway. The lower road is fitted to the collector's lowest local shared height and required clearance, instead of moving the through collector upward. Fitted maximum collector grade is now 7.0%, lower road grade 6.41%; minimum sampled roadway clearance below the deck is 5.234 m over 40 cross-section probes. Both actual streamed routes were driven with all four wheels down and no impact. Horizontal pavement, widths and source coordinates are unchanged; preserve old poses with the exact v14 vertical profile. This is a source-constrained fit, not a surveyed profile. Earlier generic-column question near km 45.34–45.40 remains separate.
