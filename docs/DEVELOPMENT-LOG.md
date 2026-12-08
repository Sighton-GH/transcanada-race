# Development checkpoints

## Plan point-cloud acquisition for the Calgary route

- The pinned federal tile index overlaps 407.458 km of the 1,078.727 km
  route centreline. The plan records source IDs and uncovered intervals
  without changing the route or marking any pavement verified.
- The Cypress window downloaded 3.68 MB by range and matched the array
  from the 258.20 MB local cloud byte-for-byte. The Calgary branch window
  also loaded by range; neither cloud header establishes its vertical datum.
- The [source and verification record](../evidence/recovery-20261207/can-elevation-acquisition.json)
  links the commands, hashes and remaining geography blockers.

## Read narrow source windows and reproduce the software pause

- `sample_copc_road_window.py` uses the existing laspy reader to query a
  local CanElevation file without decompressing the entire point cloud.
  It preserves the native height and the file's coordinate metadata
  separately from approved elevations. The [64049 check](../evidence/recovery-20261207/copc-spatial-read.json)
  matches the previous 24-bin comparison and is byte-identical on repeat.
- [Two-core SwiftShader](../evidence/recovery-20261207/stall-context-two-core.json)
  reproduced both pauses on clean `492c8ee`. The recorded trigger was
  the rAF wall-clock presentation-age check. No timing, rendering,
  physics or readiness behavior was changed in response.

## Keep opening progress continuous and attribute safety pauses

- `27f5b5c` reads chainage from the road triangles at the opening bend.
  The original distance assertions are unchanged. The focused suite
  passed 31 tests; the clean browser run timed out in GTX scene
  readiness, and SwiftShader paused before the seam at 3.26 m.
- The `246de7e` diagnostic patch passed `npm run verify` (664 tests),
  both local streaming pilots, and all four default browser scenarios
  on each renderer. The two-tile run preserves progress, the race and
  the car through the shift and reload. See the
  [exact build and failure record](../evidence/recovery-20261207/chainage-and-stall-context.json).
  The release check remains red; the device issues stay open.

## Audit the Cypress overlap and crossing edges

- `audit_cypress_join.py` checks the archived fit, original ground raster and
  packaged profile at the same source stations. The largest paired
  fit-versus-raster difference is 0.0464 m, while the old smoothed profile
  ends about 0.97 m below the fit.
- The wider cross-section has no ground-class returns across the
  centreline within 8 m in the 8,266–8,268 m bin. Right-side residuals on the
  exposed road also rule out adopting the centre plane as a shoulder.
  Keep both as blockers; no route package or collision changed.
- 76 offline tests passed. Repeat audit output matched byte-for-byte.
  The [source IDs and report hash](../evidence/recovery-20261207/cypress-join-audit.json)
  and [reproduction command](../tools/geodata/README.md#compare-the-cypress-road-fit-with-the-packaged-excerpt)
  are recorded with the tooling.

## Locate the streamed startup wait and visible approach

- `3494cbc` records opt-in startup times without changing readiness, the
  250 ms safety pause or driving checks. Standard Chromium passed on both
  local renderers. The GTX pilot timed out during Babylon scene readiness;
  the SwiftShader pilot crossed the seam and reloaded. See the
  [recorded results](../evidence/recovery-20261207/pilot-startup-3494cbc.json).
- A [separate source check](../evidence/recovery-20261207/cypress-approach.json)
  identifies the eastbound carriageway and ground-class coverage on the
  343 m approach to the crossing. A seam mismatch and a gap under the deck
  still block new drivable geometry.

## Raw LiDAR at the first unbuilt crossing

- `21876c6` adds a source-referenced seam-height discrepancy and a covered
  lower-road observation gap to the Ottawa-v2 worklist. The whole source
  comparison stays offline and cannot supply a drivable height.
- 54 geodata tests passed. Two offline runs were byte-identical. Compared
  with `1c362c2`, only one tile worklist changed. Both pilot packages,
  Calgary's checkpoint positions, and the default build's assets did not
  change. See the [compiler evidence](../evidence/recovery-20261207/cypress-height-worklist-21876c6.json).

## Tile-local meshes and the Cypress Bowl inventory

- `1c362c2` compiles the two existing pilot meshes in independent
  geographic frames and checks both the road and shoulder before either
  tile joins the live collision world. It leaves route scale, saves and
  the 250 ms safety pause unchanged.
- 653 implementation tests, 50 geodata tests, the static audits and the
  repeat compiler comparison passed. All four default browser cases passed
  on each local renderer. The pilot passed on SwiftShader and on an
  unchanged GTX 745 retry after a startup timeout. See the
  [exact results and original failure](../evidence/recovery-20261207/tile-frames-1c362c2.json).
- The [licensed bridge inventory](../evidence/recovery-20261207/cypress-bowl-bmis-02558.json)
  confirms Cypress Bowl Road crosses above Highway 1. No deck height,
  lower pavement height or new route coverage was verified.

## Native elevation and municipal structure contacts

- Added bounded native LiDAR window acquisition to `sample_road_repairs.py`.
  The 2.1 km window at the existing end has 6,083 valid observations in
  each raster. The [source record](../evidence/recovery-20261207/opening-seam-elevation.json)
  identifies the Cypress Bowl Road crossing and preserves both rasters'
  observations without adopting their heights as asphalt or deck geometry.
- The offline world compiler checks the acquired municipal bridge and tunnel
  lines against the original route legs. It reports 87 bridge contacts
  across 10 tile worklists, with each of the two intersecting source IDs
  and the canonical station estimate. It does not infer a junction.
- All 50 geodata tests passed. On the second build, all 234 national
  worklists, 21 municipal archives and the pilot mesh reused cached outputs.
  `diff -qr` found no differences. Adding the pinned Alberta archive still
  produces the Calgary approach, city roads and 43 checkpoints. The game
  gained no playable kilometres.

## Calgary first-release source inputs

- The offline compiler binds a 29-section Alberta NRN approach to the
  unmodified Ottawa-v2 chainage. The candidate ends at 1,078.727 km.
  All 43 regular checkpoints retain 25 km spacing.
- The official Calgary boundary selects 62,243 source road records
  without clipping them; 186 of the records extend beyond the polygon.
  This is an endpoint inventory, not a navigable town graph.
- The 47-test geodata suite passed. The repeat build reused 234 highway
  worklists, 21 BC towns, the Calgary inputs and the pilot, and produced
  byte-identical outputs. No new driving coverage was generated.
  See the [compiler record](../evidence/recovery-20261207/calgary-source-0ac638d.json).

## Bounded restore and cockpit retest

- Keep nearby saved vehicle visuals through the first frames before physics
  promotes the bodies. Their budget is the existing physical-actor limit.
  `npm run verify` passed 651 tests and both static audits.
- Both Chromium renderers passed the opt-in seam, origin shift, save and
  reload. Clean `89df3ec` passed all four standard cases and a separate live
  cockpit drive on both renderers. `main` advanced to that commit.
- [Development evidence](../evidence/recovery-20261207/world-pilot-retest.json)
  separates the opt-in and default builds and retains the earlier failures.
  No coverage or release gate was added by the renderer fix.
- Hosted SwiftShader on `89df3ec` still paused both driving cases at the
  start. The exact hosted manifest and browser report are preserved under
  `artifacts/temp/recovery/ci-89df3ec-decoded/`.

## Whole-town topology and browser pilot

- The compiler writes 21 offline municipal topology archives with 83,361
  road-feature memberships, 61,331 endpoint positions counted across
  towns and 530 exact Ottawa-v2 section matches. West Vancouver preserves
  the official junction matches and blocked passage. No road became
  driveable from this work.
- The second offline run reused all 234 highway worklists, all 21 town
  archives and the pilot meshes. The geodata suite passed 44 tests.
  `npm run verify` passed 649 tests and both static audits; it does not
  certify the opt-in browser test.
- The new [one-command pilot](../tools/geodata/README.md#run-the-two-tile-browser-check)
  built the game, loaded both meshes and drove past the seam on the GTX
  745. It failed live driving after reload with a 262.1 ms interruption.
  See [exact builds, distances and diagnosis](../evidence/recovery-20261207/world-pilot-retest.json).

## World compiler and renderer follow-up

- `7ec16fe` passed `npm run verify` with 645 tests and four GTX 745
  Chromium scenarios. The cockpit test drove 20.67 m without a stall.
  SwiftShader passed two scenarios and failed both driving scenarios with
  262.1 ms and 266.6 ms interruptions. No timing threshold changed.
- The first offline compiler run emitted the two Horseshoe Bay development
  meshes, source-ID worklists for 234 Ottawa-v2 tiles and 21 complete
  official-polygon road collections. All 234 worklists and the pilot mesh
  hit the cache on a second run. Output and failure evidence remain in
  `artifacts/temp/recovery/`. This is not new playable national coverage.

## Main integration and West Vancouver junctions

- `0e915cd`: main fast-forward; 614 implementation tests and four physical-GPU
  scenarios passed. SwiftShader later stopped during race driving; the safety
  pause and the failed movement assertion were preserved.
- `e73fb68`: the entire opening car fits the 1440 x 900 hardware frame.
  `a51dc4b` introduced original coastal cedar and fir silhouettes without
  changing the tree population or source road geometry.
- `0f13865`: hinted route projection now searches only segments intersecting
  the chainage window. Actual-route comparisons preserve seam and nearest-point
  results. This is not a measured FPS improvement.
- `0cdf4e8`: the whole-town NRN junction binding, including one blocked passage.
  Reproduce with `python3 tools/geodata/bind_town_junctions.py <english-gpkg>`;
  the tool rejects any database other than the pinned source. The independent
  WKB read compares junction identities, types, node memberships and road-linked
  blockages. The pinned geodata environment ran 35 existing tests; both new
  junction tests also passed.

## 2026-12-07: excerpt driving restored on physical WebGL 2

`e338744` keeps the actual warmup fence on the paused path and allows one
guarded pixel readback if the command stream stops progressing. `8208695`
removes false lane paint; `8d00fa5` adds offline bridge deck and parapet meshes
from measured stations and published design dimensions, not a promoted bridge.
`704dfa8` stages national collider batches atomically. The eight initial failing
lifecycle cases are preserved alongside the final 28-case focused run.

Both `8d00fa5` and `a64ea4f` passed all three production browser tests on the
GTX 745. The exact `a64ea4f` build hash is
`bbb04f2778db0cda39e293f56a407ffe9f7a3ac21effd37b434721f199eb14f1`.
The full implementation suite at `704dfa8` passed 574 tests in 53 files;
documentation was changing in that checkout. Reproduction commands, failures
and outputs are under `evidence/recovery-20261207`. Main remains `60276d9`.

## 2026-12-07: national source recovered without replacing main

Cloned the canonical public repository into an empty workspace, fetched both branches, inspected their ancestry and checked GitHub issues and the latest main CI result. No prior local edits were present. Pushed `52b9049` to `dev/national-recovery-2026-12-07`. Main and the original recovery ref were not modified.

The recovered adversarial-before report records two earlier failures (coalescing identical requests; retaining a poisoned rollback across clear). Main's status also reports a later **13 failures**, but the reachable recovery report is not that test suite. Do not declare the 13 closed by counting new tests. Reproduce concrete failures, preserve before/after runs and distinguish new cases from the historical report.

No source assets were newly acquired or promoted at this checkpoint. The 234 Ottawa-v2 packages' ordered provenance intervals were inspected from the original gzip payloads: maximum gap/overlap between successive declared section endpoints, including tile endpoints, was 0 m. This checks interval accounting only, not access, height accuracy, topology or playability.
