# Development checkpoints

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
