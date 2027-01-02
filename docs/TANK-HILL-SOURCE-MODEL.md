
### Tank Hill post-flood viaduct (2025; source-constrained model)

The BC Ministry of Transportation confirms the post-flood Highway 1
viaduct opened on September 24, 2025, carrying three lanes. The final
design-team record gives the built length as 279 m; the original contract
Schedule 2 p73 specifies 15.64 m overall design width, 7.01 m minimum
vertical rail clearance, 7.925 m horizontal pier clearance, 7.5% maximum
road grade, and a westbound truck climbing lane. See
[official announcement](https://news.gov.bc.ca/releases/2025TT0102-000922),
[final design record](https://acecbcawards.com/the-tank-hill-project-bc-highway-reinstatement-program/),
and [contract](https://www.infrastructurebc.com/wp-content/uploads/2025/01/BCHRP-CCC-HW1-Tank-Hill-Execution-Version_Redacted.pdf#page=73).
The old MOT structure 01418 is explicitly marked NO LONGER EXISTS; it
was the railway-over-highway crossing, not the new highway-over-rail
deck. The source inventory filter excludes this status without
discarding active or transferred structures.

The OSM connected road uses reversed ways 1469475564, 1436947782,
1436947781 (ODbL; original pinned ways in tools/road-links/highway-1-roads.json.gz).
The precise as-built abutment survey and final deck elevation are not
available: the model anchors the western deck limit to the mapped western
node of 1436947782 and applies the documented nominal 279 m length. The
broader OSM bridge tag is not interpreted as a 4 km deck.
The local source roadway and two mapped creek crossings retain their
geographical alignment, and the modeled deck carries the mapped single
eastbound lane plus two westbound lanes. Taper and width are modelled.

LidarBC 2021 LAZ observations are pre-flood, used only to constrain the
original railway approach grade, not the post-flood road or track elevation.
The original source is Open Government Licence – British Columbia:
[bc_092i023_4_2_1_xyes_8_utm10_2021.laz](https://nrs.objectstore.gov.bc.ca/gdwuts/092/092i/2021/pointcloud/bc_092i023_4_2_1_xyes_8_utm10_2021.laz)
(281,585,287 bytes; SHA-256 652b3ab57317459eaa3640f7828d05ea89db7152d2639686bfc759a3e231d03a;
acquisition July 29–August 4 2021). The exact source identity, sampled
class-2 approach medians, coordinates, contractual constraints and
model parameters are retained in tools/hwy1/tank-hill-source.json.
Geoid conversion uses the original native baked ground samples, not a
new survey. No Google image is copied, traced, or stored.

Rebuild with node scripts/hwy1/tank-hill.mjs; --check verifies the
generated source overlay exactly. The bounded C1 profile fits original
route grades to the independently located railway clearance requirement
within the documented project scope; the final deck remains an
engineering-constrained estimate. The runtime overlay retains original
chainages and exact previously eased geometry outside the local blend.

The first actual-stream check also showed a separate railway grade defect:
the published CPKC line 10 land-cell track differed from the more recent
connected source railway by up to 8.97 m; the source formation did not
cover the drawn track at a cell seam. The updated OSM Thompson Subdivision
ways 89387595 v11, 952824750 v7, 89387594 v11, and 952824749 v6 were
updated March 8, 2026. The model now uses a bounded source-derived
replacement of five exact rail rows in cells 1,3 and 2,3, only after their
original published SHA-256 and row fingerprints match. It makes land
paint, ballast, sleepers and train path use the same geometry and retains
each line ID and start/end train-distance fields. The unchanged path
knots outside the local replacement preserve existing joins.

The first LidarBC file covers the railway only from roughly 205 m west
of the crossing. The official adjacent point-cloud index at UTM 10
610299.2466 E, 5568245.3069 N returns
[bc_092i023_4_1_2_xyes_8_utm10_2021.laz](https://nrs.objectstore.gov.bc.ca/gdwuts/092/092i/2021/pointcloud/bc_092i023_4_1_2_xyes_8_utm10_2021.laz):
274,370,379 bytes, SHA-256
1e28acbd6284fad117d2d8b3f5aefb6e43279f83e04f1fea7d165db638553f58,
same OP22BMRS021 pre-flood acquisition/date/datum/licence. The bounded
ROI decodes all 76,918,182 source returns and retains 1,679,969 within
the stated UTM box. Class-2 median approach observations across both
tiles now cover −550…+350 m; the generator excludes the demolished
crossing itself and smooths the 10 m median noise. The track support
follows the corrected land-cell geometry with the same 3.6 m formation
half-width as the existing directional rail-bed fitter. Source
observations constrain the central −500…+300 m. At −620 and +420 m the
bounded model blends into the existing formed terrain elevations captured
by the first actual-stream receipt (SHA-256 shown in the source JSON).
These tie-ins are model continuity constraints, not measured new rail
elevations or a claim of surveyed post-flood track grade.

Water preservation at the three mapped railway-stream crossings is part
of the model. The native inland-water fitter excavates the real narrow
brooks after the highway/rail ground formation. It had lowered the
formed railway underneath the first and third source crossings by up
to 3.43 m, creating impossible train grades despite correct source
alignment. The source ways are 116615071, 116614764, and 116614864;
the latter is east of the highway viaduct, but lies under the affected
rail approach. The generator intersects the mapped source rivers with
the actual corrected railway and validates the matching fingerprinted
packed brook (each 2.6 m model channel, source-to-packed discrepancy
less than 0.26 m). The resulting 10 m model openings account for
channel width, skew and bank support. The railway takes its ground
height from the same constrained source profile used for terrain
formation. Existing actual creek cuts and water surfaces are retained;
only where the formed mesh actually falls below the fitted railway is
a short modelled ballast-bearing concrete deck drawn, with abutments
outside the opening reaching the terrain. The second crossing already
has ground support in the actual mesh, so it is not excavated merely
to add decorative concrete. The culvert type, concrete thickness and
approach details are model assumptions, not verified as-built design
features.

The actual installed tile test checked 420 deck lane and 759 approach
lane positions, 242 rail gauge/centre clearance positions, and 186
rendered railway grade segments. Minimum actual rail-to-highway-soffit
clearance was 7.889677 m. Road geographic grade was at most 7.236188%
(native plane 7.428378%); actual rendered rail geodetic grade was at
most 2.536666%. The joined race plane alone reports 4.393310% because
its vertical axis is tilted relative to local geographic vertical,
so the grade test uses the actual rendered endpoints transformed to
geographic height and geodesic horizontal distance. Both visible
modelled culverts have actual flowing-water clearance under their
solid decks (2.4266 m and 2.4189 m). No tested lane, rail, ballast
support or water/solid obstruction violations occurred.

The old and corrected **full actual** native receipt captures cover
tiles 053–056. Sorted geometric triangle signatures for the outer
witness tiles 053 and 056 are exactly identical (terrain, road and
shoulder); only internal tiles 054 and 055 changed. The original
full actual meshes have SHA-256:
- old 1f98776a4e522c10a92e7b03f4d43efc04099d4bb9fc2ab71deef3d2fe0b4d68
- new 5e3e54918e61b9f262f930efb474d90a70395414e5a24d87953547270b74ee33

The initial narrow receipt was insufficient for arbitrary off-road
poses: actual terrain support changed at its outer north/south edges
by up to 15.39/14.57 m. The broad exact sparse reducer compares every
triangle's sorted millimetre-coordinate signature, retains all old
and new terrain/road/shoulder triangles over any cell touched by an
unmatched triangle plus one 16 m neighbor margin, and discards only
geometrically identical remote support. The initial terrain-only reduction retained 2,279 active
cells have native bounds x7488…8928, z13104…14496 m. Exact sparse
receipt SHA-256:
- old 997688363e6f0ea006c12ff08ada18a86fdabe0c35ca697b2bc176a31a5a9052
- new 4bbe3dec2bbb0fd32b3bfc4e15df34e0c9f90b9998e9e7442e53f9a2364b9346

Recreate the actual full receipts through
TANK_HILL_FULL_RECEIPT=1 TANK_HILL_RECEIPT=... vitest run
tests/tank-hill-collect-receipt.test.ts --maxWorkers=1 on the exact
old/corrected source checkouts, then run
node scripts/hwy1/tank-hill-sparse-receipts.mjs old-full.json
new-full.json old-sparse.json new-sparse.json. The packed receipt
generator accepts these exact sparse SHA values. The final production
historical receipt (expanded below) is an optional dynamically imported little-endian
integer chunk, reconstructed only when an older file actually has an
affected native pose. Any affected support that cannot be verified
fails closed before committing the replacement poses. Current and
remote historical saves need not load the chunk.

### Exact structure, water and obstruction support

The old source's actual tile collector installed 15,834 structure
triangles in tiles054/055. The corrected collector also captured actual
structure, rail/barrier triangles, inland water and solid-land tree/thing
records in the native migration rectangle (with a 5m capture margin).
- Prior raw structure SHA-256 cd565fbbc714620c86055796169694b7d8285e816d081db141cbf2bc7d906c30.
- Corrected raw obstruction SHA-256 973d5bfd51590c5e3b363841defbd1d597387a1473b1c894b2d322785bbc760a.
- Prior cropped structure triangles: 6,510; corrected structure: 5,528;
  corrected structure/rail/barrier: 8,828; inland water: 19,112;
  solid things: 18; actual solid forest trunks: 3,514.
- All 4,609 removed and 3,627 added structure triangles have every
  intersected 16m cell inside the initial 2,279-cell terrain support mask.

The dynamic supplemental receipt is millimetre-normalized actual
geometry, not a reconstructed bridge from OSM tags. A former actual
structure support at native x8111.28133,z14104.05033 has prior top
−24.85433m, corrected highest support −68.50149m: reject that uncertain
old elevated pose instead of inferring a 43.65m fall or teleporting it.
A separate actual corrected water witness has >0.8m water over ground;
unknown inundated poses fail closed. Body envelopes use actual solid
things/trunks and an oriented, exact triangle clipping narrow-phase.
Mere triangle-AABB overlap is insufficient: a diagonal wall triangle
falsely rejected three otherwise legal recorded traffic-truck poses
near the eastern boundary. The exact triangle check retained all 123
migrated poses in the authentic prior off-road replay diagnostic,
with zero rejected. The complete original replay is unchanged if a
single affected support genuinely cannot be verified.

Old poses away from the highway can have the same horizontal location
but a different corrected closest road station. Reconcile only a
verified physical progress hint (old projected station within 3m of
the saved location), without changing validated race distance, recorded
checkpoints, time or travelled distance. Ambiguous/missing source
projection fails closed. Own V9 and combined V10 raw package histories
require their own exact retained support receipts; never alias them.

The genuine prior off-road file passed the corrected real game UI
pre-dispatch import and original replay. Native horizontal location
x8114.914553,z13934.334524m was unchanged, native y−23.168841→−20.176808m
(+2.992033m), saved physical station292091.515368m and validated race
station292097.524877m unchanged. The corrected game settled four
wheels, zero body damage; all 123 affected original replay poses were
migrated and the actual replay opened. This is prior-helper proof,
not yet final source-version dispatch certification.

A separately located mobile service truck receives its own exact old
road support and corrected six-wheel plane, never the player's rigid
transform. An actual old source player at s120827.16 and truck 40m
behind migrated +14.78653m versus +12.29232m respectively, preserving
service phase/speed, new gap−40.02231m and all six actual contacts.
Adjacent prior eastbound lanes collapsed to one, so an unsafe newly
overlapping truck pose was rejected atomically, as was an unknown
former truck support. The exact active-cell bitmap is small and loaded
with the source classifier; the packed native triangles remain lazy.
The dispatcher must freeze independent primary/recovery original source
identities before any previous migration, and only retag after all
selected stages succeed. Unknown affected identities fail closed;
unknown files outside the proven affected cells are not blocked by Tank.

Known visual residual for a separate follow-up: the May 2026 source
Street View shows light concrete road surface and cap rails on both
outer parapets. This geometry candidate retains the game's generic
road material and common-deck barrier appearance. Actual matched
in-game visual captures and a source-backed material/cap-rail correction
remain necessary; adding those to this candidate would invalidate the
exact corrected obstacle receipt.

### Final expanded actual obstruction-boundary proof

The initial terrain-only mask was **not sufficient**: actual forest
trunk changes touched cells beyond it. The exact e1c historical and
196c563d latest own old checkouts were re-streamed with full four-tile
actual obstruction witnesses. Their old full support and old full
obstruction captures were byte-identical. The current corrected latest
own checkout's full support was also byte-identical to the earlier
corrected source. All five full obstruction categories' sorted actual
triangle/record signatures from outer tiles053 and056 were identical
across old/new (as were their actual terrain/road/shoulder signatures).
Only tiles054 and055 changed.

Full actual obstruction receipt SHA-256:
- old fadedd5a43dce3154aa71af8ba676b4087b17c5f5f03c00cd4d332ca0baeb2f6
- new 5da5f969ff8a6fe752a95f3e2c1324516144af874e3907670199a2bf5fd0bc9c

The expanded reduction covers every changed actual support triangle,
structure/rail/barrier/water triangle and actual solid thing/trunk
footprint plus one16m neighbor cell, with no missing required cells:
- structure 4,609 removed / 3,627 added
- obstacles 7,265 removed / 6,343 added
- water 8,727 removed / 7,664 added
- solid things 7 removed / 17 added
- solid trunks 355 removed / 375 added

The final active mask contains 2,555 cells (276 more than terrain-only)
with native bounds x7488…8928, z13104…14800m; every added cell has actual
prior and corrected support triangle witnesses. Active-cell SHA-256
0f9c51124abdfe89f165d2ec931e682e66bb143567eb301188ed30842e83ec9c.
Final exact sparse support receipt SHA-256:
- old 15f5a0878ff4acf6145c7ea869c002ce5528b8a6d9b3fd6428fb276c5c4e8ad2
- new dc894fc3bb529c1777da64b42ef64653c30f667b0f20115fc5efe6ce136459d2

Reproduce expanded full captures with TANK_HILL_FULL_RECEIPT=1,
TANK_HILL_FULL_OBSTRUCTIONS=1 and TANK_HILL_PARITY_PREFIX=... using
`tests/tank-hill-full-source-parity.test.ts`, then pass both full
obstruction paths in addition to the full support paths to the sparse
reducer. Pack the final sparse paths and the exact full obstruction paths
plus corrected expanded sparse input. Pack current obstruction geometry
only over the active and one-neighbor cells; this preserves the complete
vehicle envelope without shipping unrelated rectangle content. The two
dynamic generated receipts total 1,892,167 source bytes. The original
initial terrain-only receipts above are historical evidence, no longer
the actual runtime mask.

For articulated rigs, use the actual stored relative trailer center and
quaternion, actual coupled restorer and exact distant-renderer steer
curve. Independently check the full body footprint and the true finite
suspension ray through actual indexed triangles at every previously
supporting wheel. A recorded travel of −0.259m is not treated as the
physics' exact −0.26m no-contact sentinel. A constructed .04rad articulated
semi at actual prior source street s120930m with four actual old ray-derived
spring deflections migrated +19.024196m, retained its original relative
hitch geometry and all four corrected ray contacts. At s120630m the old
source rays all had support, but the corrected articulated tail did not;
reject the entire pose unchanged. These are exact geometry-derived rig
regressions, not an authentic old recorded semi drive. Unknown rig
support remains explicitly fail-closed.

### Current merged-main source family and absolute state

The current pre-Tank merged-main own source837c8ea33dd043e170afd9abc421017bc386cd15
was independently re-streamed from its exact current assets, as was that
source with this candidate. Both old full support/obstructions and new
full support/obstructions are **exact byte-identical** to the earlier
expanded receipts. The accepted prior own source classifier is therefore
exact original v17 + raw full joined route SHA-256
c90498795fb40f5c1e07217ebcf7716f4751850f4e7c842ce19c9de42271aa2e
+ one of the three actually verified clean revisions (e1c9185,196c563d,
837c8ea). Other source histories need their own exact proof, not a
version-only alias. In particular combined native V10 is distinct.

Absolute saved cargo, struck props, wall scars, incident anchors and
spike strips within the affected cells are not known-safe merely because
the car can be migrated. Reject those ambiguous prior-state objects
atomically before either a save or replay is mutated. Unaffected objects
are retained unchanged. Positioned tree falls retain the existing
source-position matching; an unpositioned legacy fall in changed tile054
or055 cannot be verified and is rejected. Logical road-scene chainage
is unchanged; aircraft is not a ground-support relocation.

Official November 2025 corridor bulletin describes a parking area under
the east end of the completed viaduct for fishing/hiking access, with all
three lanes open. The precise parking polygon/as-built surface is not
established by that bulletin. One independent actual native support
witness near modeled local s120980m: prior road pose migrated +18.812723m
onto actual corrected deck, prior terrain pose at that exact target XY
migrated −5.448952m, maintaining its own terrain altitude. Both corrected
poses share x8273.2280164,z13981.4641820m to less than 0.001m, with actual
deck/terrain support separation27.4508666m. This verifies separate levels,
not a surveyed parking footprint or a claim of actual parked-car access.
Source: https://www2.gov.bc.ca/assets/gov/transportation-infrastructure-projects/2021-flood-road-recovery-projects/highway-1-fraser-canyon/2025-11-highway-1-newsletter.pdf#page=1

### Own v18 dispatcher source ledger and explicit provenance marker

The independently measured prior own source family is e1c9185,196c563d,
and merged-main837c8ea with exact raw full joined route c90498795fb4…
and exact native V9 package 7a93ebd7e113… . Published own revision
c4b674ec43cfddd59da7ac0002b6b051d8cc2861 is an exact **whole Git tree**
match to measured e1c9185 (tree89b351bad08a4ca11abe9ab78fd3bce01a0bff23).
Seven exact intermediate own v17 revisions are registered by static
source-path/index equality plus independently measured exact endpoint
parity; not described as separately measured captures:

| Original revision | Relevant source variation |
|---|---|
| ba7d04962cbae76f812ae5928e7ec31683b3a134 | Storage queue only; no native geometry paths/assets changed |
| a43b6bed65ec7df83b8ee463777731326c0762f9 | Burnaby land registry cell on separate Hope-drive section |
| a0da487be5e0dca6fe9feaeaf2b133fe4561ded5 | Terminal replay metadata only |
| 8f6f292dbe4f06cc86b3d307ddb7b57a6cd96833 | Replay collision sound metadata only |
| 8eb8766a9395c618decdaa6e5c7e657fee5d7e8e | Road film checkpoint visual state only |
| a5592e761f1949f83eb1b3eb23f19e7cdeaca6f8 | Storage timeout guards only |
| 9fd3dc15571704468778301d51e0963576e59fe4 | Schkam mapped land cell1,-20, not Tank tiles/cells |

Each first-parent diff was checked against `src/world`, actual tile
preparation/land/render geometry paths, native Hope–Cache Creek assets,
route sections and public world inputs. The only native geometry asset
change in that interval was Schkam land cell1,-20. The active Tank mask
x7488…8928,z13104…14800m intersects land-grid cells1/2,3 (4096m cells);
Schkam z−20 is outside even the four complete witness tiles and Burnaby
is another native route section. Both prior full support and obstruction
endpoint receipts are exactly byte-identical. No later unspecified
revision or different raw route package is inferred from this evidence.

Own v18 emits the optional validated `tankHillSupportSha256` receipt marker
`dc894fc3bb529c1777da64b42ef64653c30f667b0f20115fc5efe6ce136459d2`
in every Tank-model save/replay, including source-less dev builds. Own
corrected identity requires original version18, this exact marker and
original full own V9 joined hash; a contradictory exact prior revision
is rejected. Prior v17 identity requires exact proven original source
revision, exact original full own V9 joined hash, and no corrected marker.
Combined V10 joined `7d827560e710ad7724d5e2da3fd2832ea0393b2bdb0636231a859d3d77b9ac4c`
is not aliased. Unknown affected source files are preserved without
retag. Original per-item primary/recovery identity is selected before
hash normalization, dynamic receipt loading or any prior migration.
The earlier IR17/Port stages and selected Tank stage run inside one
detached whole file transaction; only successful all-pose completion
updates version, marker and clean source revision (or removes absent
source revision on a dev build). Async storage acceptance tries backup
on source refusal and checks both read generation and caller lifecycle
before expensive acceptance and after awaits. The actual original raw
v17 UI regression is separate from earlier pre-dispatch helper proof.

The subsequent explicitly reviewed own v17 source commits
7aa92027a89422dd74dc4576eaba2ae96f27c6b1,
6dff1c6afe697a2443a66d90bf3fbe3cb878a032,
f6aeab2b674f60762fd12793af2b0f64d0d56696,
108cede573e8748008cbb1202a2c58d7e3c0f356,
3ec277ffdf55af14f331fb1ca18d9f7107ce2938,
8b4eb47a69cba23a9d337560219ee5014cfdad9b,
3cafdddbbff12e213aa198f4126004fd32fcc6f9,
dcb6fde63b72d19fe54580452aead4d5511fc617,
dc849241b6888f282f50ef848df1daea566bcb56,
5496cd526750fa26d087088f3c2f0b6d5a6583ea,
b8d68e5095b635ae4d5c77494a38810b9f5c6331, and
049c840dde8eb07d7ee0b2c4aefd8c3a30ee6efc are statically exact
geometry-source equivalents of measured merged837c8ea: the entire
`src/world` tree91628b747f0068f2f3fde94ceb5a657e8bcabaae and `assets`
tree0b21826fc830e54401c9f59223a75038ac9f2db2 remain byte-identical.
Individual first-parent diffs affect only UI lifecycle/diagnostics,
recorded replay/tow/weather/satellite visual logic, audio and tests;
no actual world/tile preparation, road rig, source route or native
geometry paths changed. Exact original hashes and named revisions
remain required; no future revision is silently included.

Further exact revisions 2eb41adad05c1d0751f0dd771fb5bd04f053527a,
09dc7e8144fd5dc5128b08d1f56fd90f880f1ae6 and
9443803f7e35abfa3302e78ea1912748da94258a change satellite UI checks,
recorded light-phase interpolation and visual light pools only.
65d891adf66443b3b1820756b2bbb87e9775cd28 removes one stale roadside
vegetation override at native Hope-drive km46.6–46.8 (Port Mann), not
Tank Hill native Hope–Cache Creek ~120km. The underlying public world
asset bytes remain unchanged, and the report aggregate statistics do
not drive geometry. These are explicitly registered static-equivalent
sources, not separately measured full-source receipts.

The dispatcher commits only after validation, preserving references to
existing nested data in callers. Real replay envelopes are revalidated
against their strict codec after migration and before commit; a finite
but out-of-range rotated heading fails atomically. The focused exact
identity/async acceptance and prior canyon motion suite passed eight
of eight tests before the actual raw-import runtime verification.

Before stamping a migrated file, the dispatcher also checks whether an
earlier generic alignment stage moved any originally unselected old pose
into the Tank Hill mask. Such newly affected poses have no frozen exact
source plan and are refused atomically. The selected source identity and
prior canyon motion suite, including this refusal, passed 8/8; targeted
ESLint on all changed runtime, support and test files passed.

Published own424 exact sequence 5b08ef9190a1c95010a69f177a331573d3195b2d,
f07e3828770918a26cdc4226aa7381d2d14e6a1f,
15babcaa4f25392c56f80315ff75c8c01161649e,
363ad6b4199c7f15bff72f0405bbf47ec2f04521,
290bc70f5f30435076d9a73c9916b8b53627e0b1,
87e3bca10de8af56ebf246c16ed7e8cff68788f1 and
b9180401705ea69345d8730659a428b642c0ba9c preserves the entire world and
assets trees of own417. The individual changed source paths are map
UI/data retry, replay audio unlock and camera shake with paired tests;
none participates in native geometry generation. The published final
tree99dabaf9860e16e3333dc5ec7426c64c165f15a3 exactly matches the
reviewed local candidate. These named prior v17 sources are statically
included, not independent measured receipts.

Published own428 sequence abb30ce78e345a4cec8d945300d7c141f895a86a,
528f3c823ac37c09374d5f1bd975c73aeb325fab and
081cc3be3bc7c539bf0f033de10d9b0d80dde361 changes replay particle
rendering, hidden download cancellation and startup disposal only. Final
70cba9a7c24e498eac8378cec6c3d5d807dc70cf modifies native inland water
bank processing only when tiles intersect 3.8–5.1km near Schkam Lake.
Independent base64 delta-course decoding verifies 1224 old/new body
records, only body index5 changed, old native z−80136…−79799 and new
z−80005.5…−79801; maximum indexed influence2500m cannot reach Tank
native z13104…14800. All other body records byte-identical. No public
world asset changed. These named versions remain source-compatible at
Tank, not independently measured full-source aliases. Root's actual
Schkam save-support pair independently validates road support locally.

Final isolated own-v18 acceptance: full TypeScript check passed with a
3GiB heap. The authentic original raw v17 road and offroad save/recovery
and replay bytes were imported through the actual game UI handlers,
without pretransforming. Known-source physically unsupported recovery
and replay (and unknown source variants) were refused atomically.
Current source-less dev v18 file with exact support marker round-tripped.
Both imports settled on four wheels with negligible body damage; the
road save drove 30 simulated seconds, advancing >260m. Validated race
distance and time were unchanged on import; replay migrated frame
height matched its expected receipt. Actual Rapier positions within2cm
ordinary world consistency tolerance; recovery checkpoint exact.
These raw UI tests passed 1/1 (63.72s), and the final five-file focused
source/receipt/truck/trailer/dispatcher/older canyon suite passed20/20
(17.16s). This isolation uses the exact measured837c source plus the
new Tank overlay; current-main integration and its exact final test
remain the root integrator's separate gate.

### Reproducibility and checked-in inputs

The model compiler requires the checked-in `tools/hwy1/tank-hill-source.json`
(25,299 bytes, SHA-256
`cc579df7346216f212769721f416437da8e0f497b28c6e5f37fa86a13b243376`).
It contains the exact source-derived rail/creek coordinates, measured
approach medians and their provenance, contract parameters, and original
rail row / tie-in witnesses. The full original LAZ point-cloud files are
not game assets; their precise URLs, sizes, checksums and acquisition
information are documented above and in this input. The compiler uses
only already versioned package data and the source specification:

- `tools/road-links/highway-1-roads.json.gz` (pinned OSM road extract);
- `assets/geodata/hwy1-hope-cache-creek/world/route-manifest.json` and
  `route-7a93ebd7e113db98.json`;
- same world `land/cell-1_3-b47abdfef534.json` and
  `land/cell-2_3-336de61f51c9.json`;
- same world `stream-pilot/manifest.json` and
  `stream-pilot/tile-15bc842e7847f3484dce166ca19b739a1f2529660b39e437d1220bf8d6a6f653.bin`
  (native geoid sample witness).

Every input above other than the new source spec is already tracked and
unchanged between measured base837c8ea and published own428. The output
`src/world/generated/tank-hill.ts` is verified by
`node scripts/hwy1/tank-hill.mjs --check` (passed; 78 source rows, actual
nominal 279m deck, 261 fitted rail-bed knots). No external download is
required for that check.

The four full raw actual support/obstruction meshes and two reduced
raw support files are retained separately in the Tank Hill audit
evidence archive, not as runtime assets or mandatory unit-test inputs.
Use these exact archive file names (SHA-256 values above):

- `tcr-tank-expanded-latest-old-full.json` and
  `tcr-tank-expanded-latest-new-full.json`;
- `tcr-tank-expanded-latest-old-obstacles.json` and
  `tcr-tank-expanded-latest-new-obstacles.json`;
- `tcr-tank-expanded-old-sparse.json` and
  `tcr-tank-expanded-new-sparse.json`.

To regenerate independent full captures, check out exact prior published
`c4b674ec43cfddd59da7ac0002b6b051d8cc2861` (whole-tree equivalent of
measured e1c9185), or independently measured `196c563d0684ee4d8564992fb25508f49214ff63`
/ `837c8ea33dd043e170afd9abc421017bc386cd15`. Copy only these read-only
collector helper/test files from the corrected tree into the old checkout:
`tests/tank-hill-full-source-parity.test.ts`,
`tests/support/tank-hill-receipt.ts`, `tests/support/tank-hill-obstacles.ts`,
`src/world/generated/tank-hill.ts`, and
`src/world/generated/tank-hill-receipt-bounds.ts`. Do not copy the runtime
Tank overlay into the old checkout. The two generated modules supply
collector constants only; the historical game still installs its actual
old world. Run the same collector in each checkout with the exact old /
corrected world source tree and an independent output prefix:

```sh
TANK_HILL_FULL_RECEIPT=1 TANK_HILL_FULL_OBSTRUCTIONS=1 \
TANK_HILL_PARITY_PREFIX=/path/to/old-or-new \
  npx vitest run tests/tank-hill-full-source-parity.test.ts --maxWorkers=1
```

Use the measured base837c plus the Tank geometry patch for the corrected
capture. Do not substitute a changed source or merely the current numeric
geometry version, and do not silently regenerate a different receipt.
Then from the corrected checkout, using the exact evidence paths:

```sh
node scripts/hwy1/tank-hill-sparse-receipts.mjs \
  old-full.json new-full.json old-sparse.json new-sparse.json \
  old-obstacles.json new-obstacles.json
node scripts/hwy1/tank-hill-receipts.mjs \
  old-sparse.json new-sparse.json --check
node scripts/hwy1/tank-hill-obstacle-receipts.mjs \
  old-obstacles.json new-obstacles.json new-sparse.json --check
```

The reducer was rerun from the preserved full meshes: both output files
matched the saved sparse files byte-for-byte (987,303 and 989,706 bytes).
Both pack checks passed, verifying the tracked support bitmap and the
two generated receipt modules byte-for-byte. Normal tests read the
tracked generated modules and four authentic old fixture files under
`tests/fixtures/tank-hill-v17`; full collectors are opt-in via environment
variables. The optional receipt-codec test can additionally compare
against external raw sparse files via `TANK_HILL_OLD_RECEIPT` and
`TANK_HILL_NEW_RECEIPT`.

The authentic old road and offroad fixture generation source scripts are
retained in the same audit evidence archive (`tank-hill-old-fixture.test.ts`
and `tank-hill-old-offroad-fixture.test.ts`), generated using the actual
historical game and codec with controlled driving input. These are
historical capture scripts, not current-version unit tests. They can be
copied into the historical checkout's `tests/` and invoked with
`TANK_HILL_FIXTURE=/path/to/road` or
`TANK_HILL_OFFROAD_FIXTURE=/path/to/offroad`, respectively. The captured
historical file bytes and their recorded SHA-256 values are the canonical
fixtures; ordinary time-dependent serialization fields mean a fresh
capture need not be byte-identical. The actual old/new support mesh
receipts, independently, are required to match their exact hashes.

Exact further own v17 source identities through published cb4db0f are registered explicitly: the five revisions after 70cba9a have identical `src/world` tree f55ff81778e859baa0fce50426b39b73ea7de389 and `assets` tree 8c2b1cf5241101ce786c03cd19364d507307a7fa; changes are replay water-contact rendering, audio disposal, WebGPU preparation admission and tests, not Tank geometry. This is static source parity to the already measured prior source, not a fresh physical capture for each commit. The exact new corrected support digest remains mandatory on current own v18.
