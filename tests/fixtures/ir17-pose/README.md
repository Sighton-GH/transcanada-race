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

## Historical own v3–14 compatibility follow-up (geometry still v17)

The exact 58 first-parent clean-source identities in
`src/world/generated/ir17-historical-sources.ts` were verified against
both old Game.snapshot and ReplayRecorder writers. The raw Hope→Cache
world asset tree, manifest and route package are identical through the
historical range. Section-source evaluation from actual fitted code
showed the c118 road profile retained live-old until **within v12**:
`8ac93fa20abf7581e8505d66d57407831c361b9d` is the earlier geometry;
`4b501f2f67da232afaca15c321a5a3e2442be284` corrects the entry tangent
of the ballistic launch rating used by the actual road profile fitter.
It changes this local road profile by up to 0.839793m without changing
the integer geometry version. Intermediate route/link-fitting revisions
were checked; their local profile has no third family.

Actual streamed physical support receipts establish both historical
families (the profiler alone would not establish this):

- Exact v3-first `1a85de78da20bb52b7a2c6b5aa89f08572898a0b` and exact
  v12-before `8ac93fa20abf7581e8505d66d57407831c361b9d` raw actual
  formed receipts are **byte-identical** (SHA-256
  `4a2b8f5e30f2d263f2f13f3b60447d7d6260dc8d35a21cd01724ae0d8e6f4f15`,
  4,497 terrain, 1,005 road, 114 shoulder triangles). This is the
  early historical support receipt. It differs in raw terrain topology
  from live v2 (4,505 terrain triangles), despite identical paved
  triangles and highest support on every sampled 1m grid point. The
  differing terrain triangles are confined to a small junction area;
  another 133,350 probes at 1cm intervals across the padded patch found
  exactly zero highest-support difference or missing/class changes.
  The actual early mesh is retained independently rather than substituting
  the live raw receipt.
- Exact v12-after `4b501f2f67da232afaca15c321a5a3e2442be284` and exact
  v14-last `4b5d5d2f96f23532facba5743cef14cac050e5d6` raw actual
  formed receipts are **byte-identical** to the existing own v15/v16
  receipt SHA-256
  `5874336b5362cb31f749fcf354dda4addd9587401994ed2286c25d4c5328039b`.
  The two v12 source receipts differ at 7,796 1m support probes; max
  1.2341875m, zero category mismatches, unchanged perimeter.
- Intermediate geometry changes were checked in source: v3–11 mapped
  directional and approach bridge work is restricted to other routes
  (Lake Louise/Rogers/Port and the other audited alignments), and the
  v12–14 shared collector paths/grades and Quartz structure fixes are
  source-scoped away from c118/c124. Generic profile-family transition
  is the exact v12 second commit above. Actual endpoint receipts,
  unchanged source packages, exact c118 rows at all version boundaries
  and every intermediate route/link-fitting change establish the
  family assignment for the explicit own revision list.

The four `historical-*.save.json` and `historical-*.tcrreplay` fixtures
were encoded by those exact historical source code versions on their
actual captured support (road row 12, and separate synthetic offroad
recovery/recorded vehicle). The original sourceRevision and original
geometry version are retained. SHA-256s:

| Fixture | Save | Replay |
| --- | --- | --- |
| historical-v3 | 6cb04b41a4912f120e26c18bbb59efebb5bc35905e78a5db851bcc64e91 | d1a5a26be2c7629626c87edb0f9c8db87d0d57f4ab2386ae7fd3c5bb6270f832 |
| historical-v12-before | 9e058e5a11c56b00aeec4d9eab1692da2d330ed9d71085a30dea4f55c96ae78d | cf6bbe7c6aab9c3fb3ef922528be9b74465f6acfa53ee841530078cf4f345c7e |
| historical-v12-after | 72a951b71871925f10db31d570e1f5afecd06e7fcec37a400c0f73f4aeba2807 | 6758acd02a0de47dafcc71ee987770efd6d5f43da970455b99d5554f05fbab33 |
| historical-v14 | cb2ee1edb9a48bc957938d4a24d17a28b818d9a1c233c43673be9a013aa0a21b | 1b923fc28d1d19d80b00f584a89779efa5d4919a49fa94ff6b3d314750785882 |

For v3–14 the migration requires the exact matching recorded revision and
version when a pose is affected by these support changes. A source-less,
unknown, mismatched or physically unresolved affected historical file is
rejected **before** the legacy migration dispatcher changes any pose or
version marker, including nested recovery and replay vehicle frames; the
original file/current save are retained. Remote and unchanged support
poses do not need a historical source identity. This is conservative and
does not reinterpret integer v12 as a single geometry source.

The same v17 road geometry remains current; the follow-up only identifies
old source support. A v3–14 file previously imported and relabeled by the
initial published v17 compatibility path may have lost original provenance
in its new marker. Retain its original historical file rather than guessing
a second migration from the later export.
