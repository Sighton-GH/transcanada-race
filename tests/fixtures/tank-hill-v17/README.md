# Actual prior Tank Hill pose fixture

This is a deterministic regression fixture, not a private recording.
The previous real game at exact revision
e1c9185c4619b16c0b46c9059da9fca11ee487bc (geometry v17) was placed
on the then-existing eastbound passing lane near old local chainage
120827.722 m / joined 292102.4557 m, using its actual streamed collision
and physics. It settled with all four wheels and no body damage, then
serialized its real snapshot/recovery and recorded replay using the
previous codecs. The stamped source identity is the precise old revision.

- Save SHA-256 5ac44754c69b4e0c5ccd013663ac85bd4b038b7468b75ec53ffae5d74f669ba0
- Replay SHA-256 e7a53832a7cf7861c895f0faab5503d0f889f164c9132e1d16f21a2984ac6749
- Prior actual native installed narrow support receipt SHA-256
  28a93bb593176730473120ec8167b5761e3ab17b8fd46f8feebcae22716e30fd
- Corrected actual native installed narrow support receipt SHA-256
  c923047353c79fe52f3da91cd41a991fbe4f94480def2b1c417f79c23ef5050a

The source native package SHA is
7a93ebd7e113db98074206b69e2934c02b331486d3ddf30fcdd749134468b155.
The two exact previous/corrected terrain, road and shoulder triangle
receipts were created by tests/tank-hill-collect-receipt.test.ts and
expanded to exact full witness tiles and sparse affected supports, then packed losslessly (the collector already records mm precision) into
src/world/generated/tank-hill-receipts.ts by
node scripts/hwy1/tank-hill-receipts.mjs old-sparse.json corrected-sparse.json.

The old car's road-relative height was 0.393172337m. The fitted source
model changes the old underpass into the real 279m highway viaduct,
so preserving that altitude requires raising the pose by approximately
14.79m while moving it into the surviving eastbound lane. The corrected
support helper maintains that height and direction using actual installed
triangles, not raw elevation samples.

The initial terrain-only broad sparse receipts (superseded by the final
obstruction-expanded mask) have SHA-256
old 997688363e6f0ea006c12ff08ada18a86fdabe0c35ca697b2bc176a31a5a9052
and new 4bbe3dec2bbb0fd32b3bfc4e15df34e0c9f90b9998e9e7442e53f9a2364b9346.
The two complete outer witness tiles are exactly unchanged; active cells
include all actual changed terrain beyond the initial narrow crop.

## Genuine old off-road fixture

The prior v17 game ran a controlled stationary-brake scenario on actual
old terrain beside the highway, after two unsuitable seeded positions
were rejected. It settled with four grounded wheels and zero body
damage. Prior final native pose x8114.914553376671, y−23.168840947698754,
z13934.334524245478; actual old terrain −23.58990673570864m, corrected
terrain −20.59787330802852m. The original prior codec generated 30
recorded replay frames, including independently moving traffic, and
saved a matching recovery snapshot.
- Off-road save SHA-256 aa5868179136d714055ea610dd0a0f92977eb1d8e27cd8aab4c101354aa03ea7.
- Off-road replay SHA-256 21e3363d22f3a1ada81039129b76c31802d676ff7b1ae422cbbc2e9bfea678d8.
- Old actual physical progress292091.51536758617m / validated race
  progress292097.5248767475m, which are deliberately separate.
- A supplementary direct prior stream collector established the old
  structure support after the old game stub's extra renderer observation
  was incomplete; both exact receipt hashes are in the source model doc.
The complete new save/replay importer proof follows the exact original
source-aware version dispatch; the pre-dispatch helper test confirms
old source altitude and real corrected installed physics first.

The final expanded runtime support receipts include all exact changed
solid/forest/water/structure footprints and their 16m neighbors, with
2,555 active cells. Final sparse SHA-256 old
15f5a0878ff4acf6145c7ea869c002ce5528b8a6d9b3fd6428fb276c5c4e8ad2,
new dc894fc3bb529c1777da64b42ef64653c30f667b0f20115fc5efe6ce136459d2.
Exact old full obstruction source parity was proven for e1c9185 and
196c563d own clean revisions; full old/new outer boundary witnesses
were exactly unchanged. Both historical raw fixture source bytes remain
unmodified. The exact branch source classifier/dispatcher determines
which other original source histories may use these receipts.
