# Highway 1 structure review

G03 geography and G15/G16 visual and performance work. This is an intermediate candidate based on acff39f. Code through c28bd35. The accompanying structures.csv lists 710 projected entries, including planned spans, conditional wall runs and deferred crossings. Coordinates are centres on this road, not survey monuments. No route packages, road elevations, lane counts, ramp layouts or mapped road files changed.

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

The latest build at c28bd35 passed all 28 checks across 12 structure test files, the production build, budget and requirements audits. The first verification exposed a scenery exclusion issue at walls, fixed in c449fff. A standalone single-worker `npm run verify` on c28bd35 passed type checking and lint, then recorded 2,522 passes, 79 framework skips and two failures in drawn-game.test.ts. The garage exceeded 60 seconds and the following chase could not find a control. Both failures repeated in isolation on the candidate and on the unchanged acff39f baseline. See proof/drawn-base.log and proof/verify-final.log. Chromium highway-map timed out twice waiting for the game startup API under software rendering. No existing tests or time limits were changed.

The unmodified Rapier test drove from 0 to 943,886 m with zero impacts and four grounded wheels at each of six joins. Peak distance from the centreline was 0.534 m. This was a single car on the nominal line. The drive started while the last edits to Phase 4, skew decks, the Revelstoke truss and western galleries were in progress. Six runs on c28bd35 finished with zero impacts at km 48.8–50.1, 64.4–64.9, 655.3–656.0, 701.7–703.9, 808.2–813.5 and 816.55–817.5. The drive does not prove all-lane traffic, camera clearance or solidity of every surface.

The independent audit checks 309 OSM ways in both directions. It documents 25 exceptions by way ID, 19 unmatched game bridge runs and two approach overlaps. Synthetic removals, duplicates and displacements must fail. This tests mapped coverage and positions. It cannot establish solidity, clearance or completeness of the source map.

## Photo review

The paired software views compare acff39f and c28bd35. Bighorn shows a girder deck and uphill cut, with much less valley depth and ditch definition than the project drone view. Park has a deep fascia and flared pier heads where the ground allows over 15 m of clearance. The game terrain limits how much of the real span is visible. [DriveBC’s west-facing Jack McDonald view](https://www.drivebc.ca/images/1161.jpg) puts the open bays on the right eastbound. The real roof slopes more steeply and columns are closer together. The other seven openings use the overall Canadian MRDEM slope, least certain at the third and fifth sheds. No imagery is redistributed.

## Performance sample

Paired cockpit runs while the long drive ran separately. Both builds used the same three CPU cores at the shed and km 60, with unrestricted CPU affinity for Phase 4. Extreme at 2560 × 1440, WebGPU null backend, four seconds of warm-up, ten draw-count frames and eight requested seconds of timing. Times are CPU script milliseconds per frame. Memory columns give maximum sampled MB during each short run. Counts and time depend on the streamed tiles and traffic reached. Compare as diagnostics only. No 144 Hz or hardware claim follows from this sample.

| Start km | Build | Frames | p50 ms | p95 ms | Draws/frame | Buffer MB | Texture MB | Heap MB | Shader events | Pipeline events |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 808.5 | base | 26 | 266.4 | 568.5 | 329 | 54 | 1245 | 329 | 6 | 3 |
| 808.5 | candidate | 28 | 262.4 | 473.8 | 378 | 58 | 1245 | 346 | 4 | 2 |
| 701.78 | base | 30 | 260.6 | 429.5 | 461 | 74 | 1245 | 358 | 0 | 0 |
| 701.78 | candidate | 32 | 247.9 | 441.2 | 444 | 77 | 1245 | 372 | 2 | 1 |
| 60 | base | 28 | 293.7 | 521.7 | 626 | 96 | 1258 | 478 | 0 | 0 |
| 60 | candidate | 32 | 260.7 | 511.5 | 627 | 97 | 1258 | 403 | 0 | 0 |

These are the completed samples. Short interrupted Phase 4 runs, including two baseline pauses and one candidate pause, are in the evidence alongside earlier exploratory runs. The retry at km 808.5 added 49 draw calls per frame and 4 MB of sampled peak buffers. Both builds recorded mid-drive shader and pipeline events. Review batching, distance simplification and shader preparation on hardware.
