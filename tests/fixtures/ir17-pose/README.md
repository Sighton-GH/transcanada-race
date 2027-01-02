# WR023 / geometry v17 pose migration receipts

Geometry v17 follows the published Port transfer v16 correction. This
folder retains exact source receipts and deterministic codec fixtures.
Integer canyonVersion 2 is insufficient to uniquely identify a private peer
source, so the dispatcher uses conservative contact evidence as described
below, rather than assuming every v2 pose came from live main.

- Exact previously fitted own source: `9af114f2bbad4511c4d5905999b30a09b25691f9`;
  current candidate: `78ca4dabeb28b9da42f60c7aa8f9fb5d7ef89a64`.
  Both were v15 and the same joined route SHA-256
  `c90498795fb40f5c1e07217ebcf7716f4751850f4e7c842ce19c9de42271aa2e`.
- Section `hwy1-hope-cache-creek-dev-v1`, package SHA
  `7a93ebd7e113db98074206b69e2934c02b331486d3ddf30fcdd749134468b155`.
  Mapped group `x-107983`, link `c118`, IR 17 Road.
- `pre-fix-v15.save.json` and `pre-fix-v15.tcrreplay` were serialized
  with the actual old source codecs using actual old fitted lane row 20,
  u=77.30422414357265m, s=279287.227849762m, lane offset -1.8m,
  stock atlas-v16 position at old road +0.51m. Their exact old
  sourceRevision metadata is retained. This is a synthetic, deterministic
  regression pose, not a player's private recording or a historical live file.
  SHA-256 save `fdb1197f64747208befb3e2bc07c7a8dbfa470bb375e7e26adf3276c4871e252`,
  replay `c8fe4bfc95ed4fc64e7987b143b7b2dbb98cf1af918424fe60666bf9c7498c42`.
- Actual road height old y=-1561.8353118602215, new y=-1563.4819773131042,
  old car pose y=-1561.3253118602215, all in joined frame.
  Unmigrated candidate import leaves the car 2.1568m over the new road;
  a headless real-game observation had 0 wheels grounded after 10
  physics frames, then landed after 120 frames. Its imported replay
  retained the excess height indefinitely. The original old-world control
  (without geometry change) had 2 wheels grounded at frame 10, all 4
  at frame 120, no body damage, and ~1.017m of normal downhill settling
  during the first second; the corrected explicitly migrated candidate
  had the same wheel behaviour and ~0.984m settling. Its native x/z
  and road-relative height are preserved on import.
- Old/new frozen terrain, paved road, and shoulder receipts are
  `src/world/generated/ir17-v15-surface.json` and
  `src/world/generated/ir17-corrected-surface.json`. They capture actual
  streamed, formed triangles, not raw HRDEM data. The native section
  frame rectangle (-1320..-1010 x,10780..11120 z) contains the complete
  changed link and crop with a safety margin. Millimetre quantization
  of the source mesh buffers is recorded. The original old raw receipt
  SHA is `5874336b5362cb31f749fcf354dda4addd9587401994ed2286c25d4c5328039b`,
  new `ca61328ab4cfb7e65c038bd01ccbbd71ef0bd1aa9c8f9e0809869c364601c5b3`.
  For regeneration copy `tests/ir17-collect-receipt.test.ts` to each
  exact revision's checkout, then run:
  `IR17_RECEIPT=/tmp/ir17-raw.json npx vitest run tests/ir17-collect-receipt.test.ts --maxWorkers=1`.
  The generated JSON adds the exact revision and raw receipt hash.
  All original map/crop licensing is documented in WR023 provenance.
- Dot2's primary pre/candidate commits 80e784c/cfdeb41 and final
  befe94df use literal canyonVersion 2 and no sourceRevision. Its archived
  prior profile differs from this old profile by up to 0.839793m, whereas
  the archived peer-combined pre/candidate profiles exactly match both
  own receipts. Neither uploaded archive contained a serialized old
  save/replay. Unknown private v2 provenance must not be classified
  solely as a particular known source.

## Live-v2 discrepancy and source identity

- Live main `f5acc6d3eff88fde1c8bbd586a5949c1731dead8` writes v2
  without sourceRevision. Its actual local source receipt (same route
  identity and native origin) is `ir17-live-v2-surface.json`, original
  SHA-256 `6a4a022df2e66e253136480224d76197c918694c60808c4bf5e9285d0926fb24`.
  Its c118 row at u36.1m is 0.839793m higher than the own v15 profile.
  Actual streamed local live→own-v15 support also differs at 7,796
  1m grid points, up to 1.2341875m; this includes changes to nearby
  terrain outside the later WR023 crop.
- Last published own v15
  `7a1821d1d29aa966520fb23a9ec51eef51dca99e` has a **byte-identical**
  wide formed receipt to the local adapted v15 and published Port v16
  sources (raw SHA `5874336b5362cb31f749fcf354dda4addd9587401994ed2286c25d4c5328039b`).
  `published-v15.save.json` and `published-v15.tcrreplay` were generated
  by that exact published source during the actual receipt collection.
  Their old sourceRevision is retained; both use mid-road row 12 plus
  old ground-supported synthetic recovery/replay vehicle.
- Published own Port v16
  `88285b1b9d3a35d82f7a5b2a38cfff5bcddf482f` has **byte-identical**
  wide IR17 source receipt to the exact v15 pre-fix receipt above.
  The integrated WR023/Port corrected receipt is likewise byte-identical
  to the earlier candidate `78ca4da` receipt.
- The actual live-v2 save/replay fixtures were encoded by the exact live
  source codecs, without a sourceRevision. Mid-road row 12 u36.1,
  offset -1.8m; a nested recovery and second replay vehicle rest on
  actual old terrain. The previous full v2→v16 dispatcher left every
  pose in `live-v2-alias` unchanged, then advanced its version:
  old road relative clearance +0.51m became +1.35m, and the offroad
  recovery +0.51m became -0.7241875m (buried). Relabelled-v16 regression
  fixtures are constructed from that proven exact no-motion earlier
  dispatch, not inferred from integer version alone.
- Actual corrected primary peer `cfdeb412d5011ce96d688680928a79f41ffc00b9`
  also writes v2 with no sourceRevision. Its actual streamed reference
  receipt is `ir17-peer-corrected-v2-surface.json`, raw SHA-256
  `36ff2261d09bf2da84e033bcf3d1895f5b24f96fd0e46b718ed873f6ef3dd729`.
  Its c118 road profile differs from our corrected profile by up to
  0.503297m. Its raw codec save/replay are negative controls.

| Fixture | Actual origin | Saved recovery / second replay vehicle |
| --- | --- | --- |
| pre-fix-v15 | own old v15 | none |
| published-v15 | exact last published own v15 | old ground support outside crop |
| pre-fix-v16 | published Port v16 | old ground support outside crop |
| live-v2-crop | live main v2 | old ground support inside changed crop |
| live-v2-alias | live main v2 | old ground support outside crop, ambiguous |
| peer-corrected-v2 | primary private corrected v2 | same ambiguous support |

These are artificial regression vehicle states on real pre-fix supports,
serialized using the old code, not private user files. The ground recovery
and replay poses deliberately test the offroad support mapping and codec;
they are not claims that manual saves are allowed anywhere offroad in
the game. Validation uses the real imported checkpoints and ground replay
poses, and the live-v2 raw game road import.

Source-less v2 migration requires credible positive wheel contact
(two grounded wheels for a save, two positive compression entries for
a replay), a car's expected centre-of-gravity clearance, and clear
separation from actual corrected peer and current support heights.
Unknown/overlapping evidence is deliberately not interpreted as a
revision. For a source-less replay, several distinct frames providing
consistent old support evidence identify one recording source; then the
same old support field maps its airborne and other ground vehicle poses.
Conflicting evidence leaves poses alone. Known published own v15/v16
poses map from the exact own old receipt, except strong contact evidence
of a live-height pose relabelled by the previous dispatcher maps from
the actual live old support.

**Explicit non-identifiability:** at native x=-1228.75, z=10891.25
the live v2 and corrected private peer v2 surfaces are both exactly
28.6794375m, while own v15/v16 and v17 surfaces are 29.913625m.
A standalone source-less v2 recovery at that support cannot identify
which source wrote it, so it is left unchanged. The same old live replay
has multiple clear live-road contact frames identifying the one source,
and its offroad frame is relocated. Both actual private corrected v2
save/replay negative controls retain their poses. This is an inherent
missing-provenance limitation; no false universal v2 equivalence or
automatic double correction is claimed. Old v2 files that are known
source-less/ambiguous should be retained if further source identification
is needed.

The exhaustive 1m-grid direct support tests checked 684 changed paved and
11,892 terrain points from own-old, and 1,411 changed paved and 16,269 terrain
points from live-old to candidate, with zero class mismatches or changed
perimeter samples (200 unchanged pose controls for each). Ground and
airborne offsets through 12m were retained, not snapped. The real game
import test used the **unchanged original files** from local v15, published v15, published v16 and live v2;
all tested sources resume with at least two grounded wheels at frame 10, four at
frame 120 and zero body damage, and replay imports preserve the migrated
position.
