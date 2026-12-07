# Geographic coverage and remaining release work

**PRE-RELEASE. Full route, whole towns and geographic acceptance are not complete.**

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
| Scenery elevation | MRDEM native 30 m, render grid 256×256 |
| Browser geographic payload | 2,073,579 bytes before transfer compression |
| Checksum enforcement | SHA-256 plus exact byte count in loader |
| Full-route flag | false |

`public/world/route-manifest.json` is the authoritative manifest. It names immutable hashed packages and known limitations. Every sample has real geographic coordinates; one simulation metre equals one physical metre. Geodesic densification retains all source vertices. No invented route connects the current endpoint to PEI.

## National acquisition and topology

Eight official provincial NRN archives have been acquired and indexed by reproducible tooling. The selected source archive contains 27,884 features; a separate official Manitoba 2024 extract supplies current source geometry at an edition mismatch. Calgary records missing route-name/number tags are included by their actual source street names, supported by the City's published Trans-Canada corridor description. Service lanes, private strata and resource roads are excluded from the candidate highway graph. No fictitious 71 m Saskatchewan–Manitoba connector was inserted.

There is now a **connected source-centreline candidate respecting every known source traffic direction**, measuring **5,781,798.266349 m**, with **63,449 source vertices** and all eight provinces in order. This is a geographic acquisition milestone, not completed gameplay coverage. The graph contains 372,228 nodes and 373,607 physical edges after source reconciliation. Exact metrics, original source identifiers, structure attributes and section chainage are in the compressed candidate and audit reports under `assets/geodata`.

Twelve cross-dataset endpoint reconciliations are recorded, four on the selected candidate. The default allowance is 3 m; up to 5 m is allowed only when both source records report accuracy at least as large as the discrepancy. The largest graph correction is 3.295552 m; the selected AB/SK seam correction is 3.239793 m against reported source accuracies of 5 m and 6 m. Adjoining tangents must agree. These are explicitly disclosed source-error corrections; original source snapshots remain unchanged. They do not certify surveyed alignment.

The candidate has zero edges contrary to a known traffic direction. **24,693 edges have unknown source traffic direction**, and lane/junction topology still needs independent verification. A previous diagnostic endpoint stopped on the New Brunswick portion of the bridge; that defect was repaired by requiring the endpoint to belong to PE source geometry beyond the full crossing. The independent audit now checks province order and both complete bridge source segments.

The two NRN Confederation Bridge structure segments join exactly and measure **12,953.532495 m** horizontally between their source-defined structure endpoints. The operator publishes **12.9 km** at https://www.confederationbridge.com/about-us/ . The 53.532495 m difference requires endpoint-definition reconciliation; the data has not been scaled to force agreement. Deck heights, actual structure geometry and collision remain open.

`national-route-candidate.json.gz` is an offline research input. It is not exposed as a playable complete world and contains no invented heights. All full-route/production-complete flags remain false.

## Towns

867 source road features around Horseshoe Bay are preserved in `assets/geodata/nrn-bc-horseshoe-source.geojson.gz`. Separately, **all 2,327 NRN road features bearing West Vancouver as either place name** are acquired in `town-west-vancouver-source.geojson.gz`, with the exact inclusion rule recorded in `town-west-vancouver-inventory.json`. This uses no distance clipping. Source place-name membership is not an adopted municipal polygon or a claim of complete public-road playability. Named polygons, public-access classification, junction verification and full renderer/physics coverage remain open. No 2 km town limit has been introduced.

## Open acceptance work

- G02/G03/G22: resolve all source graph gaps and road direction, select the final continuous TCH branch, validate every crossing/grade, generate production road/structure/collision packages and perform complete streamed traversal.
- G04/G14: full campaign traversal and fictional PEI ending depend on the verified complete route.
- G24: inventory and polygon-complete drivable nearby towns, 25 km checkpoints throughout the full chainage, and recovery checks. The current excerpt is less than 25 km and therefore has no scheduled 25 km checkpoint.
- G15/G23/G29: all regional visual, motion, seasonal, vegetation, architecture, living-scenery and bridge/tunnel evidence. Real elevation data alone does not satisfy photorealism.
- G19: finish the rights ledger for every new input, preserve source versions/checksums, and rerun deterministic builds against all acquired geography.
- Vertical datum: complete CGVD2013-to-ellipsoid handling consistently for geodetic transforms; validate bridge deck geometry independently. Current heights are explicitly development reconstruction.

## Executed verification

`npx vitest run tests/world-geodesy.test.ts tests/world-tiles.test.ts`: fourteen tests pass, covering WGS84/ECEF/ENU, endpoint precision, repeated rebases, geodesic route scale, negative invalid/compressed data, actual NRN package, GIS-001 bridge-grade repair, terrain mesh sampling, package corruption/404 behavior, bounded package/parsed-object caches, fail-closed tile demand and separate collision readiness. TypeScript and targeted ESLint pass. `python tools/geodata/audit_national.py` independently checks source archive integrity, actual source vertices, province order, full bridge traversal, exact geodesic chainage and source section coverage. These functional checks do not certify complete geographic gates or a full real-time human playthrough.
