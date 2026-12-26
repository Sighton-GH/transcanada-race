# Geographic coverage and remaining release work

**PRE-RELEASE. Full route, whole towns and geographic acceptance are not complete.**

**The race today** runs on 47 packaged sections from Horseshoe Bay to Borden-Carleton ([RACE-ROUTE.md](RACE-ROUTE.md)).
The rest of this file is the record of the first excerpt and of the national source data.

## Packaged executable section

| Measure | Observed result |
|---|---|
| Area | Horseshoe Bay–West Vancouver development excerpt |
| Canonical excerpt length | 7913.866241 m |
| Actual source highway segments | 35 |
| Densified source-based samples | 708 |
| Maximum reconstructed road grade | 8.962% |
| Road data | NRN BC edition 14.0, source feature IDs retained |
| Road height data | HRDEM 1 m DTM/DSM, documented profile reconstruction |
| Scenery elevation | MRDEM native 30 m surroundings plus 26,823 HRDEM1m adaptive road-corridor observations |
| Browser geographic payload | 3,080,593 bytes before transfer compression |
| Checksum enforcement | SHA-256 plus exact byte count in loader |
| Full-route flag | false |

`public/world/route-manifest.json` is the authoritative manifest. It names immutable hashed packages and known limitations. Every sample has real geographic coordinates; one simulation metre equals one physical metre. Geodesic densification retains all source vertices. No invented route connects the current endpoint to PEI.

## West Vancouver source connections

`python3 tools/geodata/build_town_incidence.py` indexes all 2,332 NRN roads in
the adopted West Vancouver extraction. It matches 53 Ottawa-v2 highway sections
to exact, ordered vertices of those roads and preserves the direction in which
the candidate traverses them. It does not clip at the highway or municipal edge.
The [output record](../evidence/recovery-20261207/town-incidence-west-vancouver.json)
identifies the compressed index by content hash.

The 4,664 road ends occupy 1,875 distinct source positions. Nine of those
positions also occur at interior vertices; the index flags them for review
rather than creating junctions. All 2,332 roads carry unknown travel direction
and no affirmative public-access decision. Endpoint coincidence alone does not
permit turns or establish a connection across a bridge. This index adds no
playable streets or verified intersections.

## Initial national acquisition and topology — preserved historical candidate

Eight official provincial NRN archives have been acquired and indexed by reproducible tooling. The selected source archive contains 27,884 features; a separate official Manitoba 2024 extract supplies current source geometry at an edition mismatch. Calgary records missing route-name/number tags are included by their actual source street names, supported by the City's published Trans-Canada corridor description. Service lanes, private strata and resource roads are excluded from the candidate highway graph. No fictitious 71 m Saskatchewan–Manitoba connector was inserted.

There is now a **connected source-centreline candidate respecting every known source traffic direction**, measuring **5,781,798.266349 m**, with **63,449 source vertices** and all eight provinces in order. This is a geographic acquisition milestone, not completed gameplay coverage. The graph contains 372,228 nodes and 373,607 physical edges after source reconciliation. Exact metrics, original source identifiers, structure attributes and section chainage are in the compressed candidate and audit reports under `assets/geodata`.

Twelve cross-dataset endpoint reconciliations are recorded, four on the selected candidate. The default allowance is 3 m; up to 5 m is allowed only when both source records report accuracy at least as large as the discrepancy. The largest graph correction is 3.295552 m; the selected AB/SK seam correction is 3.239793 m against reported source accuracies of 5 m and 6 m. Adjoining tangents must agree. These are explicitly disclosed source-error corrections; original source snapshots remain unchanged. They do not certify surveyed alignment.

The candidate has zero edges contrary to a known traffic direction. **24,693 edges have unknown source traffic direction**, and lane/junction topology still needs independent verification. A previous diagnostic endpoint stopped on the New Brunswick portion of the bridge; that defect was repaired by requiring the endpoint to belong to PE source geometry beyond the full crossing. The independent audit now checks province order and both complete bridge source segments.

The two NRN Confederation Bridge structure segments join exactly and measure **12,953.532495 m** horizontally between their source-defined structure endpoints. The operator publishes **12.9 km** at https://www.confederationbridge.com/about-us/ . The 53.532495 m difference requires endpoint-definition reconciliation; the data has not been scaled to force agreement. Deck heights, actual structure geometry and collision remain open.

`national-route-candidate.json.gz` is an offline research input. It is not exposed as a playable complete world and contains no invented heights. All full-route/production-complete flags remain false.

## Initial full-length terrain and build packages — preserved historical candidate

The national offline pipeline has acquired **227,158 MRDEM ground observations at ≤30 m route spacing**, with all original source vertices retained, zero missing values and explicit CGVD2013-to-WGS84 ellipsoidal conversion. Only 449 needed native source blocks were read. The compressed observation file is 11,206,296 bytes; the exact source ETag, block pixel hashes, coordinate/height fields and candidate hash are preserved.

It has also built **232 immutable geographic build tiles**, spanning the exact full candidate, at 25 km boundaries and ≤12 m geometric spacing. Their combined compressed payload is **21,958,097 bytes**, with 517,485 samples counting duplicated seam endpoints. All 231 scheduled 25 km checkpoints are located at exact canonical chainage. An independent audit confirms equal seams, checksums and uncompressed geographic scale. These are actual source inputs for the production pipeline, not playable completed packages: every road surface height is null, every collision/production flag is false, and checkpoint recovery surfaces/snapshots remain unverified. Bridge/tunnel/snowshed and source-unknown-direction worklists identify the outstanding work explicitly.

## Towns

867 source road features around Horseshoe Bay are preserved in `assets/geodata/nrn-bc-horseshoe-source.geojson.gz`. The national inventory now records **350 source-named settlement candidates**, with unresolved boundary/access states retained. The complete official BC municipal polygon dataset has been acquired, and **21 full municipal polygons** have source road extractions covering **83,361 road-feature memberships**. No distance limit clips these municipalities; crossing segments are retained whole. West Vancouver's official polygon includes **2,332 source roads**; the earlier place-name-only 2,327-feature extract is preserved separately. Current public access, junction verification, road/terrain collision and actual town scenery remain open, as do other provinces' and unincorporated settlements' boundary reconciliation. No 2 km town limit has been introduced.

## Ottawa v2: geographically anchored continued development

The original shortest branch misses Ottawa. To make the mandatory **Capital Run** chapter geographically meaningful, a separate directed candidate now passes through actual eastbound NRN Highway417 in the **City of Ottawa**. No original source or initial candidate was overwritten. `national-route-candidate-ottawa-v2.json.gz` measures **5,844,195.535394 m**, retaining **60,619 source vertices**. Its independent audit checks exact source vertex order as well as membership, so removing bends and recomputing distances cannot pass. All eight provinces and both complete Confederation Bridge source parts are verified. There are zero known-direction contradictions, no repeated route nodes and **16,440 source-unknown direction edges** requiring further verification.

The twelve story IDs now have real source markers in `national-geographic-anchors-ottawa-v2.json`. Capital Run starts at chainage **4,485,054.015 m**; Final Escape starts at the source bridge exit on PEI, **5,841,865.667 m**, followed by the remaining real road to the canonical endpoint. The file includes eight province intervals, **647 source structure groups**, **360 source-named settlement candidates** and a fictional finale design envelope. The envelope is not a verified airfield or road; terrain/building/water checks and its continuous authored connection remain mandatory.

The new branch has **227,702 actual MRDEM ground observations**, with 451 native blocks and zero missing values. **234** build tiles cover it at true scale with **233** scheduled 25 km checkpoints. Numeric road-profile proposals are preserved separately from verified surfaces; detailed tile integrity/seam metrics are in `national-packages-ottawa-v2/audit-report.json`.

Native1m DTM/DSM source acquisition covers all 647 structure request groups: **129,170 locations**, **28 COG assets**, **1,876 source blocks**. Actual DSM coverage is complete for 512 of 623 bridge groups, plus one source-labelled unknown-bridge group. Eleven of fifteen tunnels have overhead observations only, while all eight snow sheds lack native1m coverage. Missing or occluded floors remain blocked.

The deterministic profile builder generated **1,289 profile groups**, with numeric candidates for **1,164**. **985** pass current numerical and source-coverage checks without an additional profile-level blocker; this is still unverified reconstruction. There are **125 groups without sufficient numeric support** and **1,037 unresolved source-height transitions**, with a largest disagreement of **33.236 m**. The coarse-ground grade audit localizes **392 suspect edges totalling 10.079 km**. Targeted native1m acquisition around those defects and transition neighborhoods is underway as a separate evidence increment. No gap, grade failure or deck transition is accepted for production merely because a numeric candidate exists.

For nearby towns, all **183** official Manitoba municipality polygons have been acquired. A strict audit exposed eight source GeoJSON ring/topology issues; native Esri ring evidence resolves them without moving the source boundaries. The full road snapshot of **18** crossed municipalities includes **40,519** memberships. It retains entire rural polygons and junction-crossing source features. Current access and complete playable towns remain open.

## Later source-backed refinement and Confederation Bridge audit

The preceding 1,037-transition figure describes the preserved initial Ottawa-v2 profile snapshot. A separate `national-road-profile-candidates-ottawa-v2-refined-v1.json.gz` now uses 308,815 additional native source locations in 658 measured defect neighborhoods, covering 226.467 km. It reduces source-height disagreements above 0.1 m to **22**, with a largest remaining difference of **7.070 m**. Source-supported endpoint pins are bounded to 3 m; unsupported pins remain rejected. Suspect-grade distance falls from **10.079 km to 6.947 km**. The finer sampling increases the count of suspect edges, so edge count alone would misrepresent the result. **182 transition tangent discontinuities** remain open. The 234 build tiles still refer to the preceding base-profile snapshot; the refined profiles require explicitly versioned repackaging and full validation before use.

The native2m supplement queried every 19,451 location without native1m DTM coverage. It supplied **72** additional actual DTM and DSM observations. The other locations remain missing rather than being relabelled as measured or filled with invented heights. The original1m snapshot remains unchanged.

**GIS-005:** independent inspection of Confederation Bridge cross-sections found the coarse NRN chord outside the observed elevated deck at 207 of 1,662 stations. The actual native1m observations cover a 65 m cross-section at each station, including both approaches; all 108,030 locations have valid source values. The diagnostic PNG and untouched raw observations are retained. The separate LiDAR-backed axis candidate follows the continuously observed deck and keeps the original shore endpoints. Its largest displacement from the coarse NRN trace is **18.098 m**; this is explicitly a surface reconstruction, not a graph-endpoint reconciliation. Independent comparison puts the fitted interior axis within **1.186 m** of the observed elevated footprint centres.

The candidate measures **12,954.077594 m** in true geodesic distance, **0.545099 m** longer than the original source chord sequence. It is not forced to the published rounded 12.9 km. The maximum reconstructed grade is **4.570%**, and the two measured approach joins are **+2.080% and −1.924%**. An initial positive-object height-filter failure is preserved alongside the repair: two isolated positive DSM anomalies require actual neighboring road observations on both sides; water or a consistently lowered unsupported deck fails the independent audit.

Primary builder dimensions are recorded separately in `confederation-bridge-design-references.json`: an **11 m roadway**, two **3.75 m lanes**, two **1.75 m hard shoulders**, and **1.1 m parapets**. The observed LiDAR return footprint of 13–19 m is not the paved width. The published dimensions are not an as-built survey; exact pier/span placement, road crossfall, rendered structure, collision and traversal remain unverified. The corrected bridge candidate has **not** replaced the canonical Ottawa-v2 geometry or been promoted into gameplay. Adoption requires a new canonical version and recalculation of all downstream true chainage.

## Open acceptance work

- G02/G03/G22: resolve all source graph gaps and road direction, select the final continuous TCH branch, validate every crossing/grade, generate production road/structure/collision packages and perform complete streamed traversal.
- G04/G14: full campaign traversal and fictional PEI ending depend on the verified complete route.
- G24: inventory and polygon-complete drivable nearby towns, 25 km checkpoints throughout the full chainage, and recovery checks. The current excerpt is less than 25 km and therefore has no scheduled 25 km checkpoint.
- G15/G23/G29: all regional visual, motion, seasonal, vegetation, architecture, living-scenery and bridge/tunnel evidence. Real elevation data alone does not satisfy photorealism.
- G19: finish the rights ledger for every new input, preserve source versions/checksums, and rerun deterministic builds against all acquired geography.
- Vertical datum: complete CGVD2013-to-ellipsoid handling consistently for geodetic transforms; validate bridge deck geometry independently. Current heights are explicitly development reconstruction.

## Executed verification

`npx vitest run tests/world-geodesy.test.ts tests/world-tiles.test.ts` covers WGS84/ECEF/ENU, endpoint precision, repeated rebases, geodesic route scale, negative invalid/compressed data, actual NRN package, GIS-001 bridge-grade repair, starting-grid source support, terrain mesh/source sampling, package corruption/404 behavior, bounded package/parsed-object caches, fail-closed tile demand and separate collision readiness. TypeScript and targeted ESLint pass. `audit_national.py --candidate-version ottawa-v2` independently checks source integrity, exact original vertex adjacency/orientation, province order, both full bridge parts, geodesic chainage and complete source sections. Seven actual-source/negative tests reject compressed distance, invented IDs, false direction, skipped bends and the premature New Brunswick endpoint. Nine additional profile/anchor/topology tests reject unsafe descents as well as ascents, geoid-unit confusion, overlapping/incorrectly promoted profiles, fake fraction-based chapter markers, relabelled capital locations and filled real municipal enclaves. `audit_packages.py` verifies full-length tile scale, immutable hashes, exact seams and checkpoint spacing. These functional checks do not certify complete geographic gates or a full real-time human playthrough.

The complete offline Python suite now runs **23 passing tests**: seven source-route tests, nine profile/anchor/topology tests, two independent geoid/local-frame checks and five actual-source/adversarial Confederation Bridge tests. The bridge cases reject forced rounded length, water substitution, partial source coverage and a uniformly lowered false deck. The independent bridge report records the primary builder design reference and its checksum while preserving the distinction between design dimensions and a current as-built survey.
