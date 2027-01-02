# Known issues and release blockers

**PRE-RELEASE. No owner waiver exists.** Every issue below remains OPEN or BLOCKED. Source fixes or partial test successes do not close issues without the original reproduction and passing exact-candidate proof. A capability blocker is explicit rather than represented as passing acceptance.

## Port Mann, source water boundaries and historical IR17 compatibility (2 January 2027; G02, G03, G06, G12, G15, G16, G23)

- The false north-interchange flood is corrected in a matched candidate frame and independently probed streamed surfaces. North r309 and the south collector barriers are now shown in actual source-matched Minimum-detail screenshots and the 116 accepted streamed shoulder probes passed without lane obstructions. North r310 inventory geometry remains held pending exact lane-surface/adjacency diagnosis. Other incomplete source water relations remain to be reconstructed; the 95 incomplete polygons found in the source-only scan are not a measured count of visually flooded places.
- Single-sample ghost-tree arrival is addressed; the same view was rendered again within 0.017° of the original camera heading and the dotted conifer is gone. Native hardware, other trees and complete route visual acceptance remain.
- The IR17 geometry v17 migration has actual positive proof on published v15/v16 and distinguishable live v2. The older audit versions v3–14, including a same-integer-version v12 profile change, need exact source-family/formed-ground provenance before broader compatibility is claimed. Ambiguous source-less exports must not be guessed or silently presented as verified.
- Additional active work: worker/page lazy-terrain mesh parity, long replay-render integration, and the exact local combined peer branch; no release gates waived.

## Schkam Lake residual source terrain and visual verification (2 January 2027; G02, G03, G16, G23)

The previously incomplete native source outline, stale lake profile and four remaining hanging water edges are addressed. A profile-only trial would have excavated a native dry hillside by28.945m; it was rejected. The accepted atomic source-stage and bounded native dry-bank cap preserves all four dry bank heights exactly, all eight nearby mapped brook actual water/ground/depth answers, all70 dry road samples, and zero hanging edges. Eight actual source-wet points now at141.39988–141.40064m, not a surveyed free-water elevation. At176 tested independently native dry centres, mean source error9.3231→8.2674m; max residual43.5139m from existing coarse terrain remains, one centre has2.09984m worse error (within5m native excavation tolerance), none worsens >5m. One old narrow brook probe remains slightly below ground (depth−0.276m), unchanged; existing uphill maxima2.68764m/.375802m and pavement diagnostics unchanged. The permanent actual source regression includes independent 130 interior native points, dry grid, banks, brook and road controls. Native 30m resolution does not establish exact slope or surveyed stage. Matched actual software-rendered views remove the false lake partitions and water cliff but retain heavy haze (Minimum overhead), sparse visible trees and an unclear barrier at the fixed geographic source road eye (4.91m from modeled centerline); roadside source barrier and foliage realism remain independent work, no hardware acceptance. All16,455 sampled legal save-envelope terrain/support points exact;2 of3,936 sampled outside-envelope wheel-margin points change ≤2.343mm. Far off-road historical replay geometry may differ where source bank and bed heights genuinely changed (largest sampled dry terrain changes −27.90m/+18.13m at actual lateral422.54m/356.43m). Ordinary sampled eligible save support preserved, not universal off-road replay equivalence.

## Burnaby Lake stage and visual verification (2 January 2027; G02, G03, G16, G23)

Complete source-outline repair restores six missing actual water probes while preserving both mapped source islands, two dry banks and all115 identical dry road samples. Newly recovered estimated WGS84 ellipsoid stages vary −7.6714 to−7.0032m, a natural still-water body requires source-backed level review; do not infer a surveyed absolute stage. No hanging edges, uphill maxima tile15 .31085m and tile16 .48060m retained, pre-existing pavement diagnostics unchanged. Exact shoreline/hardware visual acceptance is not claimed.

## Shuswap Lake residual stage and visual verification (2 January 2027; G02, G03, G16, G23)

The paired four-tile actual stream check recovered all six previously absent source-wet points without changing road geometry or any of the 96 dry lane samples. Three newly covered Sorrento probes have 328.140–328.620 m WGS84 ellipsoid stage, 0.420–0.900 m below the existing 329.04 m scene target measured at the other seven wet probes. The source outline repair does not establish an independently surveyed lake stage; retain this level-accuracy issue for source-based refinement, alongside the unchanged tile031 uphill-water diagnostic (13.608 m) and native hardware visual acceptance. Do not invent a level or lower the audit threshold.

## Little Shuswap Lake stage (2 January 2027; G02, G03, G16, G23)

The separate native source outline repair restores all three missing actual mapped-water samples on tile027 while preserving all 27 dry lane samples and the exact road geometry. Actual lake stages at the five tested source points near section km60.6 are 327.1498–327.2991m WGS84 ellipsoid, below the nearby existing estimated 328.39m scenery profile (which ends locally at km60). The historic 08LE057 gauge provides local-datum stage records and a historical GSC adjustment, not a certified current ellipsoidal target. Retain stage accuracy/flatness and hardware imagery as outstanding checks; do not assign the larger Shuswap Lake stage or a historic observation without source datum and seasonal design decisions.

## Fraser far-bank terrain, km 228.253 and 228.705 (2 January 2027; G02, G03, G16)

A bounded source-backed correction now removes the two historical unsupported-edge clusters (4 + 3 edges), preserving the mapped water and identical road/structure surfaces in the exact local comparison. Remaining uphill flow is not eliminated and nearby steep 30 m terrain is not a precise stream survey. Keep known-fault buckets until the complete route audit; no hardware visual acceptance inferred.

## Save body-spin overflow (1 January 2027; G06, G12)

- A checksum-valid save with a finite angular velocity beyond float32 range entered Rapier as Infinity. Now: invalid player/rival spin is rejected before restoring or writing the snapshot. Actual Rapier boundary regression and ordinary/legacy spin tests pass on the local correction; browser and full candidate validation remain pending. No migration of valid saves is required.

## Peripheral road junction tessellation (2 January 2027; G03, G16, G23)

- The c35 mouth near km428.035 has a constrained generator repair for its verified exposed-edge overlap; Abbey Road's nearby 17 mm altitude triangle was upward-facing and uniquely supported, not a missing roadway. Skinny triangle diagnostics remain enabled. Other mapped junctions, including the startup junction's pre-existing exposed pairs, still need review; do not infer hardware visual acceptance from triangle probes alone.

## Roadside visual artifacts and interchange transitions (2 January 2027; G03, G15, G23, G29)

- The dense-planting budget failure is addressed by an essential visible-card reserve, not by removing physics collisions. Source-backed tests confirm protected trees at several locations; further screenshots, moving-camera LOD transitions, partial foliage silhouettes and hardware performance remain under audit.
- Retaining-wall and barrier joins, unusual collector merge paint and neighboring terrain transitions remain open for exact source and rendered comparison. The north Port Mann grade correction alone is not a visual sign-off.

## Replay road readiness (1 January 2027; G16, G22)

- The controller now holds replay playback time and frame updates while the road is not ready. Native visual/network acceptance and replay audio under a prolonged loading hold remain open.

## Replay request cancellation diagnostics (1 January 2027; G16, G22)

- Superseded replay request failures are no longer reported as the current road failure; real current failures retain diagnostics. Native asynchronous network acceptance remains open.

## Replay scrub ownership (1 January 2027; G16, G22)

- A differing pending replay request is superseded even when the newest tile is already installed. Controlled regression; real asynchronous scrub and native rendering remain open.

## Replay exit ownership (1 January 2027; G16, G22)

- Replay frames and queued controls no longer request or take ownership of road during the live-drive return. Focused controller regression; long real replay and hardware rendering acceptance remain open.

## Three Valley Gap roadside fidelity (1 January 2027; G02, G23)

- Five positive mapped centreline rumble intervals have a visual-only representation. Exact milling geometry, full driveway clearance, native rendered appearance, audio and vibration remain unverified or unimplemented.

- Nine positive concrete shoulder barrier intervals are now sourced from the BC guardrail inventory; exact profile detailing, source-to-mesh endpoint precision and the complete real-world barrier layout still require review. The separate suspended rockfall net installation bounds are not yet verified against licensed mapped data.

## Controller modal focus (1 January 2027; G08)

- The inactive settings slider adjustment is fixed in the audit candidate and covered by a menu-poll regression. A native controller and browser scene acceptance check remain outstanding.
- The already-connected controller startup timer also has a focused regression fix. Actual hardware controller coverage remains open.
- Controller handoff no longer inherits another controller’s held button state in focused and isolated Chromium simulated-input checks.
## Unnamed Fraser tributary near km232.332 (1 January 2027; G02/G03/G16)

Current two unsupported water edges (worst3.29m, historically larger) were reproduced on both primary and peer. Native source terrain on the missing mesh and a cap on procedural excavation toward the unrelated Fraser datum restore the local bank; zero unsupported-edge fault remains on the exact target tile. A real uphill-flow report is reduced, not eliminated. The separate geodetic audit correction removes tangent-frame false uphill results and exposes a previously masked genuine flag at km296.774. The known-fault registry is unchanged; full map, physics and release checks remain open.

## Unnamed lake near Harper Creek, bounded bank correction (1 January 2027; G02/G03/G16)

The earlier 13.42 m hanging-water edge at km489.757 was reproduced in five
edges on tile hwy1-kamloops-salmon-arm-018. Original far terrain here spans
400 m triangles; the native 30 m survey restores the accurate source
shoreline heights while preserving existing mapped water level and shape.
The local target now has zero unsupported water edges. Other river/creek
and broad map/release issues remain open; the known fault registry is not
changed.

## New Afton mine lot classification, bounded geography correction (1 January 2027; G02/G03/G16)

Two earlier parking-slope flags around the mine at km 429.542 and 430.281
were caused by treating the entire source-mapped industrial mine boundary
as a parking/industrial paved lot. The source-backed local exclusion
preserves the native hill terrain and still grades actual mapped parking.
Other lots and all broad map/release checks remain outstanding. Native
MRDEM showed a 58.60 m mean absolute error across the separate
far-terrain grid around km 430.281 (667 m lateral) after that initial
classification change. The later retained native terrain supplement brings
that bounded grid to 0.70 m MAE; existing nearby audit rows are unchanged.
The rest of the far mine terrain and visual details remain unverified.

## Fraser gorge far-bank survey, focused source correction (1 January 2027; G02, G03, G16)

The known 23.12 m hanging-water cluster at km 223.375 (six edges), and
one smaller pre-existing edge at km 224.051 on the same tile, were associated
with missing detailed terrain and inaccurate coarse/edge-blended ground.
The new retained native MRDEM crop and two bounded feathered survey windows
correct this local terrain without moving the mapped streams. The whole-map
fault registry is untouched; other terrain, water, rail scenery, full-route
traversal and release validation remain open.

## Fraser tributary, focused source-backed repair (1 January 2027; G02, G03, G16)

The previously recorded 82.22 m hanging water edge at km 225.835 is no longer
reported in the exact 223–229 km bounded map audit after the native HRDEM bank
excavation cap. The remaining 16 flags at that earlier checkpoint included creek hanging edges at
223.375, 228.253 and 228.705. The first is now covered by the separate
far-bank survey correction above; the latter two are addressed by the bounded km 228 native far-bank survey above. Do not retire known
fault buckets without the complete independent audit and release process.

## Cache Creek far hillside, residual join faults (1 January 2027; G02, G03, G16)

The targeted common native-30 m fallback and boundary correction greatly reduce
the verified far overlap height separation. The full 362–367 km audit still
reports 20 known faults. Existing exposed ground edge length totals decrease
from 693.23 to 680.56 m, but the lengths redistribute (outgoing 662.44 to 510.93 m;
incoming 30.78 to 169.63 m). Low doubled-ground counts increase (162+115 to
238+130), partly because the diagnostic only counts gaps between 0.1 and 6 m.
The exact bounded grid shows 125 fewer overlapping samples with unchanged outer
rim coverage. Do not interpret this as complete seam closure; inspect and repair
residual low overlapping/edge geometry and confirm other traversal and hardware
acceptance. The full-height water and pavement seam flags remain unchanged.

## Cache Creek package boundary (1 January 2027; G02, G03, G16)

The bounded 362–367 km map diagnostic now attributes each streamed tile to its
owning package while still comparing it with its neighbours. It reports 20 known
fault rows rather than 36 (16 incorrect duplicate attributions). Actual terrain,
water and pavement remain unchanged: the two join-adjacent tiles still have 162
and 115 doubled-ground probes, and exposed terrain edge lengths of about 662 m
and 31 m respectively. These are total edge lengths, not cliff heights. The known
water seam is about 0.466 m and the pavement boundary mismatch about 0.098 m.
The Minimum-preset near-road and overhead views do not establish distant terrain
acceptance or both-direction driving at this join. Do not remove known-fault
buckets or claim the seam repaired on the strength of the diagnostic correction.

## Water-course diagnostic candidates (1 January 2027; G02, G03, G19)

The offline diagnostic now executes rather than aborting. All-seven-package source
sampling reports 121 possible pavement-level conflicts and 10,299 below-water
bank-pair samples. These are candidate flags only: a nearest pavement sample or
terrain sample is not a final water triangle or a measured real water level.
Compare the flagged watercourse with its licensed source, final streamed mesh,
both driving directions and adjacent terrain before changing the generator.
No earlier known water or geographic defect is thereby closed.

## Automatic after a change of screen (31 December 2026; G08, G15)

- Going from a 144 Hz to a 60 Hz screen in the middle of a drive, Automatic can keep aiming at the faster one and lower the resolution for no reason. Seen only with made-up frame times; it needs a try with two real screens, and a safe way to tell it from a computer that is too slow.

## Comprehensive audit continuation, 31 December 2026 (G02, G09, G15, G16, G23)

- **Map report integrity:** custom filenames could destroy the separate water report. Focused CLI fixtures pass. Scoped `--accept` now preserves unrelated legs and partially inspected buckets; the existing known-fault list is unchanged. The known-fault gate still keys only a kind, side and 250 m bucket, so it may miss a more severe or additional fault in a known bucket; detailed baseline and strict comparison are needed.
- **Posted limit consistency:** gameplay was enforcing a leg-wide constant despite changing inventory signs. Candidate uses the local posted zone and tests a real limit boundary. Independently verify sign placement, traffic speed behaviour, road geometry and real rendered views.
- **Streaming landscape after transient faults:** incomplete cell classifications were cached and an evicted failed promise could delete a replacement. Both focused regressions pass; real streaming and graphics regression checks remain pending.
- **Rendering settings:** unrelated sliders rebuilt rendering passes repeatedly; candidate avoids that work, preserves full layout changes and explicit Auto warmup. Measure actual GPU stalls and rendering results. Compatible far-view target recreation, device pixel ratio/display changes and stalled road cache writes warrant separate review.
- **Release proof:** the winter scene script now asserts actual selections. Original ignored selections or missing controls falsely succeeded. Fixtures pass; native browser run and candidate full verification remain outstanding.
- **Geography:** sampled eastbound alignment is generally within 12 m on the current pinned OSM extract, but matching carriageway direction and geometry matter. North Vancouver km 20.95–21.00 is corrected in the candidate with connected eastbound OSM ways and scoped westbound profile; actual opposing centreline residual still reaches 4.39 m at the five critical samples, due to the modelled median/inside shoulders. Native driving and visual proof, roadside state persistence and the exact lane-width survey remain open. Bridge tags at km 292–296 conflict with the tagged provincial structure inventory; identify actual bridge extents instead of manufacturing a long deck. Directed hydrographic networks and a consistent vertical datum are still needed for the Fraser/Thompson false water-level profiles. No Google imagery used as reconstruction data.

## Comprehensive audit, 31 December 2026 (G08, G09, G15, G16)

- **Legacy binding conflict:** a saved arrow can perform its normal driving action and an unrelated remapped action. Candidate fix and focused test pass; full-candidate/browser validation pending.
- **Unread save overwrite:** a tab with no known copy can replace another drive if startup storage access failed. Candidate fix and focused test pass; native browser and full suite pending.
- **Wide-angle camera clearance:** a fixed collision ball was smaller than the near-plane corners for wide FOV/aspect. Candidate geometry and renderer-path regression passed; inspect whole-route camera views and rendered images before release.
- **Repeated fallback buildings:** cell-relative appearance seeds repeated every 4 km. Candidate now varies roof, paint and face seed by map position without changing solid shapes or impact material. Five-cell test verified distinct appearances and identical geometry/solids. Inspect rendered towns for the actual effect.
- **Canopy collision mismatch:** front canopy and supports were visible without corresponding solids. Candidate preserves the footprint, makes the structural pieces firm, and leaves decorative trim separate. Focused visual/solid geometry checks pass; broader route and graphics checks are pending.
- **False-positive release check:** browser/scene failures and logged page/console errors could produce a zero exit status. Release runner and browser driver now fail closed, keep diagnostic evidence, require the exact clean served candidate, and close the browser on failure. Regression fixtures pass; full release check pending.
- **Display transition:** synthetic 144 Hz to 60 Hz callbacks retain the old target for Auto graphics. A 60 fps sequence with low simulated rendering work temporarily reduced resolution to 75%, while a fresh 60 Hz sequence did not. Requires a genuine display-change check and a safe way to distinguish it from a struggling computer; do not claim a native-hardware reproduction.
- **Performance:** exact-state traffic step optimization passed focused tests. Measure whole-game costs and hardware separately; no release-level speed claim.

## Directional carriageway alignment diagnostic (31 December 2026)

The normal highway check already compares the driven line with compatible OSM ways, but its 12 m drift tolerance and 14 m tolerance for tight opposing roads do not detect a road that sits almost on the wrong way. `node scripts/audit-highway.mjs --direction-check --no-output` now reports and fails on unresolved candidates where the mapped opposing one-way line is over 2 m closer to the model than the mapped own direction, with own-direction drift over 4 m. Current pinned inventory: 42 station candidates on the 50 m whole-route pass. These are candidates, not 42 independently verified physical errors; mapped lane centres, width, collector lanes and ramps need source review. The ordinary 18,885 station/7,874 westbound budget and geometry checks remain unchanged and still pass. The strict diagnostic deliberately fails while candidates remain; no new known-fault baseline was accepted.

The Lower Lynn km 20.9–21.0 candidates are verified strongly by the connected, signed OSM ways, with maximum 13.71 m westbound error in a separate 5 m scan. A bounded alignment correction would require coordinated pavement/ramp/bridge changes and exact save/replay geometry revision handling; do not shift the line alone. Other clusters near km 414.7, 698.5, 729, 730, 781.5, 802.2, 871–875 require review rather than automatic geometric reconstruction. OpenStreetMap contributors (ODbL 1.0); no restricted imagery used as data.

## What is open today (27 December 2026)

This file is a log: the newest entries stand on top, and old ones stay as they were written. Many faults below are fixed. Where
that is so, a line that starts with "Now:" says it. What is still to do is in `docs/plans/`, one page a subject:

- Autodrive at about 375 km/h changed its mind twice half a second before it met an oncoming car near km 563.1, went off the left shoulder and ended against a tree (one 120 km drive, traffic number 1, from km 480). Shorter drives through the same place, and 100 made-up meetings like it, went well, so the cause is not known.
- the highway's own line, its bridges and the ramps: `docs/plans/highway/`, `roads-left.md`;
- the frame rate and the driver's seat: `144-fps.md`, `drivers-seat.md`;
- what only a real graphics card or phone can show: the lists "To check by hand" below, and `land-left.md`.

Left as they are on purpose: trains and animals are pictures that a car passes through; at Minimum and Low, trees are pictures
that turn to the camera; a player who stands in the only open lane before roadworks holds up the rivals behind, as on a real road;
there are no money fines, offences bring the police instead.

## What a player would call a glitch, 31 December 2026 (G02, G11, G16)

Found by `tests/visual-glitches.test.ts` and by looking all round at places on the whole route. Its list `KNOWN` holds what is left:

- A sign post on a side road at km 145.15, 73 m from the highway, stands 7 m over its ground. Railings end in the air for a few metres at km 59.0 and 498.6.
  Now: corrected the Herrling Island sign and the 100 km/h sign at km 96.1 (January 1, 2027). Exact candidate 69c7aec checked 41 actual streamed panels in those windows and found no clearance faults; Herrling grounding also passed on the newer audit candidate. The sign exception is removed and both locations are in the normal tests. Railings remain separate open issues.
- At km 44.06, 66 m left of the highway, the edge of a side road stands half a metre over the pavement beside it, with nothing under it.
- Two short pieces of road became steep where they now reach the road they end on: a side road at km 934.55 (18%) and the ramp at km 46.56.
- Things far from the road at km 3.6, 117.4, 280.1, 465.5 and 551.2, and one side of two buildings at km 106.3 and 194.8, stand up to a few metres over a steep bank.
  Now: the km 117.381 retail awning was floating 2.13 m above its ground. Candidate 43ece79 retains its original roof collider and adds two grounded structural posts (actual streamed checks pass); its specific exception is removed. The other locations remain separate checks.
  Now: the km 280.063 mapped street bridge pier had one side 1.29 m above its ground. Candidate 1db7b41 buries its full-width foundation using actual terrain samples; its centre, width and height stay unchanged, and the actual streamed test has no remaining floating fault there. Its exception is removed.
  Now: actual km 465.484 bridge deck and km 551.209 water tower head were intentional elevated structural overhangs. Their supports and any wholly unsupported piece still participate in the grounding test, while the supported deck/tank outer edge no longer triggers a false warning. Both actual locations pass with no exceptions. The water tower also now has a closed underside and separate stalk/tank collision bodies.
  Now: candidate 1b76b78 samples final terrain after water/bank refinement and before emitting foundations. The exact mapped houses at km 106.288 and 194.791 retain their footprints; previous 0.67 m and 0.39 m gaps are gone, with actual wall corners at least 0.50 m below terrain. Both exceptions are removed.
  Now: the former km 3.56 floating scenery exception no longer reproduces in three independent streamed checks on the audit branch. Its exact cause is not assumed; the location is now an unwaived normal regression. The grounding sample exception list is empty, not a certification that the entire route has been inspected.
- People who get out of vehicles are not in a recording, so a replay shows none.
- The tests see shapes, not pictures: colours, light, shadows, flicker and motion stay a check by hand on a real graphics card.

## What the whole map check still finds, 28 December 2026 (G16)

The list is `tools/audit/known-faults.json`; the check fails only on what is not in it. The largest of each kind:

- **Gravel across the mouth of a side road.** The side road is cut off where the highway's gravel begins, so a strip of gravel 5 to 8 cm lower crosses the mouth at some joints (km 248.3).
- **Steps beside ramps.** Where a ramp's lane leaves the highway while it already climbs, a wedge of 5 to 10 m has a step beside the road, 16 to
  28 cm high at 7 places (km 14.4, 15.5, 43.9, 54.7, 89.7, 442.2, 484.6). The ramp's height has to meet the road's before
  `pavement-cut.ts` cuts it.
- **Water at a cliff.** Historical reports include 82 m at km225.8, 17 m at km297.9 and232.3, and 13 m at km489.8. The two documented source corrections at225.835 and489.757 are bounded; the other sites and full-map clearance remain open.
- **Water that runs uphill** in the sheet as it is drawn, mostly where a creek meets a river: 394 road pieces, the most 51 m.
- **Where two sections of the map meet**, far from the road, the ground has steps of up to 20 m at 600 to 760 m from the road (km 364.5), and the check finds the edge of
  one section's ground above the other's.
- **The railway on the far bank at km 809** goes up and down and jogs sideways, since the land's cells are coarse there, and its bridge near km 809.1 climbs steeply.
- **Playgrounds and benches** are not in the fetched map files (one of each).
- **Slivers and doubled edges in pavement** at nearly every junction: not visible, but they cost triangles.
- **Lots steeper than 5%** at 76 places at that historical checkpoint. The largest apparent slope at km 429.5 was later identified as a mapped mine boundary, not a parking lot; see the bounded source correction above. Other lots remain open.
- **Small creeks near Vancouver** are filled to 85 to 91%; over all, the section from Horseshoe Bay to Hope is at 94.5%.

## Crashes, crews and traffic, 28 December 2026 (G06, G08, G11, G17)

- **Dense traffic is still too heavy**: 2.5 to 3.6 ms a step with 60 cars on a cloud machine (2.9 to 4.0 before, side by side); the goal is 1.5 ms.
- Two cars that hit each other still push within one step; only a car against something solid crumples over several.
- A slow driver who keeps weaving needs almost two minutes to be caught at 60 km/h.
- A wreck half in a lane holds drivers up: at worst 68 s in the runs measured, while the medics work in the road. In two runs of eight the wreck still
  stood after four minutes; in one of them a long truck had pulled over between the crews and held the tow truck up. A crew whose
  vehicle is pushed off its spot no longer starts its work again, which kept the tow truck waiting too (29 December).
- To check by hand: the pull of a bent wheel, how hard a crash feels, the crews and the stretcher up close, the tilting bed,
  the siren and radio, and a roadblock with rivals around you.

## Light, plants, weather and garage, 28 December 2026 (G02, G12, G15, G17, G27)

- Drawn in software only. To look at on a real graphics card, moving: how trees and grass come in at the end of their reach, the
  stones in the asphalt near by (they must not shimmer), and white water on the Thompson near km 330.
- The driving display has two other looks, `?try=hud:a` (quiet until something changes) and `?try=hud:b` (in the colour of the car).
- Softer shadow edges further from what casts them are not in the game: the way Babylon does it drew no shadow at all here.

## Making a route, 28 December 2026 (G16)

- On the made-up road the map check finds 7 faults: ground 5 to 10 cm over the shoulder at the junction's mouth and six slivers of pavement there,
  a step of 1.75 cm across the shoulder where a junction's stretch begins and ends, ground lying double at the tunnel's portal and once beside
  the side road, and 0.1% of the river's water missing (it was 7.7%). Highway 1 has the same kinds.
- Vancouver's pieces take 4.0 to 6.8 s to lay on a four-core cloud machine. The first piece of each stretch pays for planning
  all its overpasses.

## Close to the road, 28 December 2026 (D37, G02, G15, G29)

- Drawn in software only. The depth of windows, the seams of concrete and the cracked rock need a look on a real graphics card, moving.
- The map data holds no hydrants, bins, stop signs, signals or crossings yet. All of them are placed by rule until it is built again with them.
- The water courses hold false heights: the Thompson reads 176.4 m from km 281 to 322, the Fraser 42.1 m from km 198 to 216. The build of the
  courses follows a river the wrong way when one end has a false height, and then carries the lowest one along. The game goes round it at the
  Thompson; the courses need to be built again. In the Fraser canyon the river still lies too deep, with torn banks (km 214, 223.5).
- Blocks of rock have ten triangles each. From two metres away they look plain.

## Speed and picture trials, 28 December 2026 (G02, G12, G15)

- `?try=sharp:a` (WebGPU, desktop) waits for a comparison on a real graphics card: speed, and trails behind what moves.
- Auto dropping a level during a drive still builds one to five shaders late (blended wires, road scenes, bridge concrete, barrier).
  Now: it builds none in the drive (30 December, `docs/STATUS.md`).
- On screens 320 px wide the place card touches the race position, and with text at 130% a few cards touch at 320, 360 and 568 px.
- The phone layout was checked in a layout tool, not on a phone.

## Speed checkpoint, 27 December 2026

At `0a34e22`, the Extreme km 60 drive with `cam=5 check=1` reported missing grass 20 m ahead. The checker uses six columns per row and the existing verge layout has ten. Verify the row indexing using the production constants, retain all checks and test the median and both shoulders at speed. Two shader modules and one pipeline also appeared during the drive. Trace the reported `forest-close` draw in the side mirror and cover the missing layout in the pre-drive rehearsal. Then repeat the drive check. Terrain staging, markings, vegetation and some other work still exceed 4 ms on the test host.

The untouched start failed two tests in `tests/drawn-game.test.ts` after the garage case timed out. Run the file and the full verification suite alone before accepting the candidate. No target hardware, complete speed matrix, appearance pass or release sign-off yet.

## Land follow-up at a6ddb70

Extreme CPU frame time regressed on the null backend. Profile visual updates and drawing before claiming recovery. Recheck texture residency and shore edges on native hardware. See [the bank list and measurements](LAND-RESULTS.md) for all 23 crest samples and open gameplay evidence.

## Land branch device and driving checks

- Measure frame times, stalls, shader compilation and VRAM on the target RTX 5060 at 2560 × 1440. Software rendering cannot certify the 144 Hz target.
- A driver may lose speed at a closure. A shoulder or verge requires usable width, grip and clearance throughout. Red signals, queues in the chosen path, missing terrain and unsafe geometry retain the traffic and braking plan.
- The solid route scan checks trees, fixed geometry and breakable board faces. Lamps and wire posts require separate impact tests. Holes in walls and fallen things last for the drive but are not saved: a loaded save or a checkpoint has them whole again, and a replay shows neither.
- A car has no crush zone of its own: against concrete it stops within one step, with its nose at the wall. Its bodywork is pushed in for the eye only.

- A fresh overpass scan flagged 23 sharp height changes near abutments. These can include legitimate stepped banks or a different surface under a deck. Review at driving height before signing off every angle. The two confirmed exposed wall bottoms have a separate regression test.
- On a busy software renderer some streamed approaches pause at the 15-second road loading guard. Recheck under representative hardware load. No timeout was extended.
## Highway survey limitations (G02, G03)

From Vancouver to Hope (km 24.1–170.5) the line moved to the mapped eastbound
road. Its heights there follow the package's own 30 m ground from the old
profile, at most 20 m apart from it, and are modelled. The established
Water Avenue handoff conflicts with mapped division around km 170.1–171.35.
Directional tags can be incomplete. Transitions, deck grades and terrain
are modelled. Check geographic positions of station-based assets against
the revised line. The opposing road has its own line and
height on 394 of 405 divided km; WESTBOUND.md lists the rest. Both decks of a
bridge still begin and end together, on the eastbound limits: 12 of 102
mapped westbound bridges differ, and the one at km 38.19 is drawn on fill.
The highway audit checks lane runs and both directions against the stored
extract. It cannot certify real-world elevation or newer construction.

Three corners at side-road mouths reach into the last metre of the mouth: the
highway's edge stands 33 to 35 cm over steep ones at km 226.5 and 540.4, and a bridge
rail ends 1.35 m beside the lane at km 396.1. Two were there before the line
moved. The clearance check looks at every metre and can step over them.

## Structures on the mapped line (G03)

The seven structure builders read the mapped line (`scripts/hwy1/corrected-route.mjs`).
The kilometres in `plans/highway-structures/` are those of the older line, up to
186 m off. The wildlife crossings near km 902.7 and 907.6 are earth decks over
both roads, without the arched portals of the other four.
The Yellowhead Flyover at km 447.5 in Kamloops is left out: its straight, modelled
approach would stand across a mapped ramp. It needs the mapped line of Highway 5.

## Golden eastbound alignment (G02, G03)

The loaded line changes at km 806.286–822.733. Deck heights and ground shaping are modelled. The Yoho approach continues the correction to km 829.65. Its existing elevation profile is modelled. Full-route visual, save, driving and release checks remain open.

## Release of 26 December: to check on a real computer

- At 0bed17a the driver's seat still costs more script time than the outside view (97.6 vs 57.2 ms at km 60 on the stand-in). Check Extreme 2560 × 1440 at 144 Hz on the RTX 5060 and i7-14700F. Check for visible lag or flicker with cars and police behind at 400 km/h, by day and night on WebGPU and WebGL2, especially at low frame rates where a reused frame lasts longer.
- The farthest zoom of the autopilot's camera now follows the render distance: 500 m on Extreme, but 250 m on High and 75 m on Minimum, where it was 300 m on every level.
- Whether freezes are gone. If one comes, Copy details in the pause menu gives what is needed to look into it.
- Snow at speed on a real graphics card; it was seen drawn in software only.
- A player who stands still in the open lane before roadworks on a divided highway can hold most of the rivals up behind the car. In 7 of 8 drives of 150 s, 4 to 6 of 15 had got past, with the rest standing. The live version before this release queues the same way.

## Frame budget and tab memory (G08, G16, G24, G31)

The 144 Hz goal remains open. Low exceeded the 700 MB target in Chromium software rendering. The simulation interrupted before a sustained browser memory measurement. Next run the production preview on an isolated Linux Chromium machine with hardware acceleration and run `node scripts/tab-memory.mjs Extreme 3600`, then Low. Check the per-process totals against snapshots, repeat the same road in reverse and reopen a replay. The script flags growth over 32 MB across rising five-minute lows and between minutes ten and sixty. It counts browser overhead and excludes the whole GPU process, so use separate tools for an exact RAM split. The recorder's JS heap field is not whole-tab memory.

## Camera and performance follow-up (G08, G16, G31)

The 75 Hz Extreme target at 2560 × 1440 remains open. Watch draw work did not improve in the short CPU runs. Recheck on the RTX 5060 with `?diagnostics=speed` at km 60 and km 300, including a long drive for memory. Compare the mirrors at a quality change and after crossing a tile seam. Check zoom at the route start, over bridges and around hills. Now: the camera keeps out of what is solid (`src/render/camera-room.ts`). The beginning of the road is visible from above at Horseshoe Bay.

The zero-pipeline result covers a measured interval of one clear summer drive. Unloaded geometry, a quality or weather change and newly introduced vertex layouts may still need first-use pipelines. The persistent effect cache trades memory for reuse until engine disposal. Profile unseen materials with `list='camera|pipeline'` and record heap and graphics memory on a longer route before closing this.

Chromium software rendering can still interrupt a drive or report a WebGL device timeout under high load. Confirm on real hardware whether the stall guard fires on a camera change, and compare graphics API, quality and the frame timings immediately before the pause.

## Vehicle art review remains open

The Atlas front wheel still shows a thin crescent beyond the brake disc. Inspect the arch returns and steering clearance from below before changing that space. The recessed Atlas intake needs a moving inspection. Check the roof, seat, shoulder belts and pedals across all shapes. Rival helmets have individual panel layouts. Check readability at speed. Moving traffic, full-field timing, hardware WebGPU and route-wide visual acceptance remain open.

## Race and Freeplay — hardware and long drives

The mode rules in [Status](STATUS.md) supersede older descriptions of free drives and autopilot below. Check the map on physical phones and a controller, including pinch, the town list, the slider and returning to the road. Time jumps over a real network and repeat police changes during a long drive. The local Chromium check used software graphics, emulated touch and a simulated gamepad. It did not measure live download times or sustained play on those devices.

This build reads older Race and Freeplay saves without migration. Older builds reject a Freeplay save with 15 rivals. Export a copy before switching builds.
## Road and ferry checks

The fitted road network closes many old gaps. Short connectors between kerbs are inferred, and
the source map stops at some trailheads. Compare `tests/surroundings.test.ts` with the mapped
data before extending any remaining street, especially near a water crossing. A real crossing
can require a bridge: eleven are drawn (`src/world/land-bridges.ts`). Some crests stay sharp, by up to
19%, where a street meets a sloping highway or a deck must clear another road. An uninterrupted line of paint alone cannot verify the height.
Run the edge and clearance checks in MAPPED-ROADS-AND-LAND.md after changing a junction.

## Pursuits and local scenery damage (G06, G08, G09, G17)

Exercise turnarounds amid dense traffic. The streamed scene tests cover separate approaches, not continuous unattended drives. The two seeds used shoulders and open lanes. Test off-pavement travel on suitable streamed terrain before certifying that manoeuvre. A clear path at planning time can become blocked. Posts and trees return on tile reload. Props follow the road plane and can push each other. Additional props stay fixed while all 24 dynamic slots are busy. Check fallen objects, lights, frame costs and pursuit spacing on hardware WebGL and WebGPU.

## Checkpoint retry traffic (G12, G24)

Check a retry amid a dense race and active pursuit on device. The placement search backs up for stopping distance and closures but cannot guarantee a gap at chainage zero.

## HUNT-1225 — Bug hunt fixes awaiting real devices

Checked in tests and in Chromium with software drawing only (STATUS.md, bug hunt of 25 December). To check by hand:

- an iPhone and an Android phone, upright and on their side: the driving screen, the garage with the car above it, and a slide of the thumb from Handbrake to GAS;
- a laptop with a touch screen: a touch, then another window: the game pauses;
- WebGPU: change the graphics engine in Settings at the main menu and close them; and a computer where WebGPU starts and fails;
- a connection that drops while a saved drive opens: the message, and Continue again once it is back.

Known limits:

- browser specs built for older separate stretches of road (`calgary-checkpoint`, `calgary-live-handoff`, `cypress-*`, `hope-embankment`, `hope-live-race`) need packages that are no longer in the repository. Their checkpoint distance now follows the game's, except in `calgary-checkpoint`, whose crossings lie on the old 25 km marks. They are skipped and prove nothing;
- the checks on GitHub draw in software, in one browser: no WebGPU, Safari or real graphics card;
- the first 9 km, left as they are: an apartment building stands into the slope above km 3.4, and grass comes up to the overpass wall near km 0.9.

## REVIEW-1225 — Last review awaiting a real device

Now: none of the four picture faults below is left. The two about water and ground came from the drawing tool, which never painted the land near the road; drawn right, the water is one colour and there is no zigzag. The speckles on snowy trees are gone (`tests/snowy-boughs.test.ts`). The heaps past the finish are to be looked at again once the highway's new line is in.

To check by hand: the grass from Medium up while driving past it (frame rate, and that blades neither pop up nor flicker); a chase with police cars coming into view, for a dark sheet across the sky.

Seen in software pictures and still open:

- bridges at km 399.6 and 655.6, High and Medium: the water by the bridge is greener than the lake, with a jagged edge between them, clear from above and faint from the car;
- km 804.5 left at High and km 900 right at Minimum: two kinds of ground meet in a zigzag of triangles;
- km 943.87, past the finish, right: heaps of earth stand against the overpass wall;
- snowy trees look speckled near km 640, 690 and 723, and far mountains are rounder than real ones.

## WEAK-1224 — Speed pass awaiting a real weak computer

Measured in Node on a slowed processor, without the graphics card's part (STATUS.md, 24 December). To check by hand:

- an old laptop and a phone: frame rate at Minimum and Low, and whether Automatic settles within a few seconds;
- a change of Automatic's level in the middle of a drive: no pause, and cars that look right a few seconds later;
- a long drive in a real browser with a new stretch of road loading ahead: no hitch, and lane paint there in time.

Known limits:

- on a processor about four times slower than a present-day one, autodrive through the towns of the Lower Mainland
  runs at 30 to 35 frames a second at Minimum. The traffic is what costs it most. Fewer cars would raise it and were not
  taken out: a fifth of the traffic gives about 50;
- after Automatic has changed its level in a drive, edges, shadows, materials and the cars' shapes keep the old level until the next stop
  (menu, checkpoint, new drive): changing them needs new shaders;
- on a computer too slow for the level it started with, Automatic stops the game for a few seconds, with a message, to set a lighter one up;
- a crash can still build one pipeline beside the drive (coolant on the ground); why it differs from the rehearsed one isn't known;
- on a graphics card nobody has yet confirmed that the big memory clean-ups are gone: record a drive on High with Record diagnostics and compare;
- on a 144 Hz screen Automatic gives a lighter picture for the chosen frame rate only where the graphics card holds it
  back, or where the processor misses it by less than a quarter; a level set by hand is never changed;
- `npm run test:browser` could not be run for this pass.

## LOOK-1223 — New light, land, trees, night and weather awaiting a real graphics card

Drawn only in software (STATUS.md, 23 December). To check by hand:

- a real graphics card, in WebGPU and WebGL 2: frame rate at Extreme by day, at night in the rain and in the canyon, and that nothing flickers;
- a weak computer or phone at Minimum and Low;
- how much memory the game takes in a real browser at High and Extreme with little free (a page can't see free memory, and only Chrome and Edge tell what its scripts hold): that Automatic then steps down once and stays there;
- the near trees while driving past them on High and up: that the change from picture to model at 60 to 200 m can't be seen;
- dusk and dawn on a real screen: whether the road is light enough between lamps.

Known limits:

- at Minimum and Low, and beyond the reach of the models, trees are pictures that turn to face the camera;
- the kinds of trees follow forest zones, height and slope, not a survey of each stand;
- lamps light surfaces but throw no shadows; only the sun and moon do;
- the fittings inside the tunnels are modelled after their kind, not measured;
- on Minimum, open land costs the graphics card about a quarter more a pixel than before (software drawing; the same in towns and woods);
- lakes do not freeze and cars carry no snow.

## LAND-1223 — Mapped land beside the highway awaiting a real device

Drawn in software only (STATUS.md, 23 December). To check by hand: frame rate at each graphics level, a long drive on Ultra (memory), WebGPU, and wires and fences in motion. Known limits:

- which side of the two-lane road the wooden poles follow is a guess, apart from four stretches (SURROUNDINGS.md);
- where two sections of the road meet, a street's line ends on both sides, with guys; three lines on pylons, 700 m and more from the road, miss the span over that border;
- the map is thinner in the mountains, so some farms and sheds are missing there;
- the crop of a field is a guess by region unless the map names it;
- trains and animals are pictures: a car passes through them, and trains do not stop at level crossings;
- at the lowest graphics level the painted ground costs about a tenth more drawing (STATUS.md); a weak card may show whether that matters;
- wire, chain-link and rail fences, hedges, crops, sagebrush and trees under 3 m give way to a car on purpose (SURROUNDINGS.md);
- after a change of scenery the ground turns to the new season square by square, over a few seconds.

## SCENES-1223 — Roadworks and crash scenes awaiting a real device

Tested and drawn without a browser (STATUS.md, 23 December). To check by hand: frame rate beside a large work zone on a phone and a mid-range card, the flashing lights at night (the skid marks and lit vehicles were only seen in a software renderer), and a pass at full speed through a zone with the player's own steering. Known limits:

- things in a scene move when they are hit, but a scene never clears up during a drive, and nobody is shown outside a vehicle;
- the lamps light the scene's own vehicles, machines and cones and colour the road, from Medium up, but not passing traffic or the player's car;
- the player may drive into the closed lane: only heavy things stop the car. It counts as an offence when somebody sees it.

## CARS-1223 — Redrawn cars awaiting a real browser and graphics card

Seen only in software rendering (STATUS.md, 23 December). To check by hand: frame rate in thick traffic, WebGPU, the dark glass
and the rotor disc against a bright sky, and the driver's seat of all ten cars. Known and left as it is:

- collision sizes are the old ones: SUVs, pickups, minivans and campers are drawn up to a few tens of centimetres higher or lower
  than the box that is hit, and semis are 12 m long with a short trailer, because the truck they drive as is 12 m;
- there are no civilian motorcycles: a vehicle that narrow would need its own place in traffic and its own collision size;
- a recording does not hold turn signals, so they stay dark in a replay;
- headlamps throw no light on the road here.

## UPKEEP-1223 — Paid fuel, wear and paid parts awaiting a player

Prices and wear rates are game balance from simulated drives (DAMAGE.md); nobody has played them yet. To check by hand:
the four gauges on the driving overlay on a desktop, phone and tablet, and whether the loss of grip and power is felt
early enough. Known limits:

- the paid repair works while driving, as it did for crash damage: no crew is drawn;
- rivals have no money and pay nothing for fuel or parts;
- worn tyres and brakes look like new ones.

## POLICE-1227 — Chases and crash scenes that need a person at the wheel

- **Hard or fair?** The numbers in [Status](STATUS.md) come from a scripted driver. How hard a block feels, and whether the
  way out is seen in time at 200 km/h and more, has to be tried by hand. The values are in `TACTICS` (`src/ai/police-tactics.ts`).
- **At 60 km/h** and one or two units nobody slows the car within a minute: units in front stand about 1 km off at first.
- **Dense traffic** costs 4.3 ms a step with 60 cars and 40 bodies on a cloud machine; the goal is 1.5 ms. Most of it is Rapier and the wheel rays.
- **Police off:** ambulance and tow truck still come to a crash, a patrol car does not, so there are no cones round the scene.
- A tow truck and a fire engine are the box truck with parts added, not shapes of their own.

## DRIVERS-1223 — Rivals, police, traffic and autodrive awaiting a real device

Everything was measured in Node or drawn by a software renderer. Still open:

- **Frame rate** with 17 to 30 cars in view on a real graphics card and on a phone, in WebGL and WebGPU. The number of cars follows the core count and the graphics level (Automatic's own steps included).
- **Sound** of the motorcycle, the helicopter and three sirens at once, by ear.
- **Feel** of the chase with a wheel, a controller or touch.
- **aurora-e, vector-h and kestrel-918 stay under 400 km/h** in autodrive. They lack the power for it, and autodrive adds none.
- **Autodrive outruns every rival**, because it alone has the extra grip.
- **A police motorcycle does not lean in the physics.** It stands on four contact points close together and the lean is drawn.
- **Traffic queues** do not form by themselves at rush hour: the level is scaled down to what the physics carries (31 vehicles besides the player's, 52 on processors with twelve cores or more).
- **Where a two-way road opens into a divided one**, oncoming vehicles drive across on one pavement and are solid (27 December, `tests/far-traffic.test.ts`). At a tunnel mouth without a bore of its own they still go without a body.
- **Rivals crash now and then in the busy traffic**: 7 contacts in eight races of about a minute near the player, one of them a wreck, when one ran into another that was braking for a slow car.

## SPEED-1223 — Picture, speed and bug pass awaiting a real device

The work of 23 December (STATUS.md, "Picture, speed and bugs") was drawn in software only (WebGL 2 and
WebGPU without a graphics card). To check by hand, on WebGL 2 and on WebGPU:

- frame rate on each graphics level, and where Automatic settles on a phone, a laptop and a strong card;
- a long drive on Ultra and Extreme: memory, and no hitch when a new stretch of road loads;
- the rear-view and side mirrors in motion, by day and at night;
- the cars: turning wheels, brake and police lamps, rivals' shadows, wet paint, crash damage, and the
  refuelling truck connecting while moving.

Known limits:

- Ultra and Extreme keep up to eight stretches of road (up to 320 MB). Computers that report less than 8 GB keep
  six, and phones four, so a long render distance set by hand may not be reached there.
- A browser does not tell a page how much graphics memory is free. Automatic goes by the time frames take.
- Minimum draws no far land, so mountains beyond 1.5 km fade into haze.
- The map edge is not drawn. The car is held 290 m from the road, 215 m near km 394 and 175 m near km 721, where
  the loaded ground is narrower. A shortcut across to another bend of the road can still leave the loaded ground;
  the car is then put back on the road.
- The browser may count a window that is fully covered by another as hidden, and then watch mode pauses.
- The refuelling truck is solid to the player's car only (`src/app/truck-body.ts`); it keeps clear of traffic by itself, and nobody else sees it.
- Rain and snow streaks look a little bolder from High on, where the picture is smoothed by multisampling.
- Two faces of the same look may still share a plane; only faces that differ are searched for (`tests/support/fighting-faces.ts`).

## MENUS-1223 — New menus and driving overlay awaiting a real browser

Laid out and tested without a browser (STATUS.md, 23 December). To check by hand:

- a real browser: every menu, the tabs, the choice buttons in New drive, and the overlay with a siren, a message and a chase at once;
- a phone and a tablet, both ways up, with the notch: nothing under a thumb or off the edge;
- a controller through every menu, the tabs and the choice buttons included;
- text size at 140%: on a screen 700 pixels high the main menu then scrolls;
- a screen reader, reduced motion, and the browser tests, whose selectors were kept but which were not run.



At the two lowest levels street lamps are neither drawn nor lit; headlamps light the road at every level.
Render distance is in Settings, Graphics, and says what Automatic draws now. Not checked on a real graphics card: what Automatic comes to there.

## CHRISTMAS-1223 — Christmas scenery awaiting a real device

Seen only in software rendering (STATUS.md, 23 December). To check by hand: frame rate on a phone and a mid-range card with
snow on (each snowy pixel works out two to four small noise lookups), WebGPU, glare at noon, and the lights at dusk. Known limits:

- cars carry no snow, and lakes do not freeze.

## MERGE-1223 — Merged work awaiting a real device

The work of 23 December (STATUS.md) was tested without graphics. To check by hand:

- phone and tablet: touch steering, both orientations, a call or a switch to another app in the middle of a drive;
- a mid-range graphics card: frame rate, the FSR picture, no hitch when a new stretch of road loads;
- the look of trees, building fronts, night windows, tunnel mouths and the wider ground;
- a controller in the menus and while driving, and a wheel plugged in beside it.

Still open: the run-out after the Banff line is 280 m,
so a car faster than about 210 km/h is slowed just before it (1.7 s lost at 400 km/h; rivals are not slowed).

## TERRAIN-1222 — Ground apron, frame pacing and Auto steps (awaiting hardware check)

The apron closes the holes in each tile's terrain and carries the ground out to 820 m. Still open:
151 slivers remain on the whole route, 200 to 800 m out, mostly where the road doubles back and a
cell lies nearer a stretch of road whose tile is not loaded. Past Hope the apron's outer heights
come from 500 m elevation grids, so canyon walls within 820 m are smoother than the real ones, and
the far land still rises steeply just beyond. Auto's feature steps rebuild the shadow generator, so
a step can cause one hitch; steps are at least 10 s apart and judged on 60 frames. None of this was
seen on a real GPU.
Now: a step in a drive leaves the shadow generator alone.

## PAUSE-1222 — The 250 ms safety pause is now 2 s (owner's request, awaiting hardware check)

The owner reported that drives kept stopping with "Simulation interrupted". Any gap over 250 ms
paused the drive; older entries in these documents say to keep that cutoff, and this one replaces
them. A gap of 250 ms to 2 s now drops the lost time, keeps at most 100 ms of it and carries on in
slow motion. Physics still advances only in its fixed steps, so no long step is ever taken. Gaps over
2 s, clocks that run backward and hidden tabs still pause. `clock.hitches` and `clock.droppedMs`
count what was dropped. Not checked: a real GPU or WebGPU, where the cause of the player's own
hitches has not been observed.

## START-1220 — Standing start and countdown (awaiting hardware check)

Now: a car gets a body only where it has road for the next four seconds, so it no longer loses it again at once. One whose road is unloaded under it far from the player can still vanish.

The grid, countdown and the rule that no car becomes physical in view are
described in STATUS.md (20 December). They were tested headless and in
Chromium with SwiftShader only. Check on hardware that the countdown is
readable, the tones are audible, and the field leaves the grid cleanly.

- A car can still vanish in view. In the streamed build, a rival more than
  250 m away loses its Rapier body if the road under its stopping distance
  has no collision installed yet. It may still be in view when that happens.
  It then becomes a car again only beyond 700 m.
- A car that is out of sight is not made physical inside 700 m. If its
  promotion between 900 and 700 m is blocked (no collision coverage, the
  actor budget, or a spawn overlap), the player can pass where it is without
  seeing or hitting it. It becomes a car again once it is out of view.
- Rivals launch at about 3.4 m/s² from a standstill. The front car covers
  about 16 m in the first 3 s. This comes from the shared route-following
  controller and was not changed. A sharper launch needs that controller tuned.
- The field stays packed for minutes after the start. Rivals run two abreast
  at similar speeds, so neither lane opens and a faster car cannot pass.
  The autopilot, started from the back of the grid on the packaged road,
  waited through the countdown and touched nobody in 150 s. It passed 7 of
  15 rivals, averaging 20 m/s; on its own it averages 36 m/s on that road
  (tests/start-grid-physics.test.ts). Rivals keeping right unless passing
  would let the field string out as in a real race. This needs the rivals'
  lane choice tuned.
- The grid is ordered by rival pace, and the player always starts at the
  back. There is no qualifying, and a stage does not start in the order the
  previous one finished.

## Mapped ramps, crossroads and far land (23 December 2026, see MAPPED-ROADS-AND-LAND.md)

- Not drawn, because the map or the drawn highway leaves no room: median-side (HOV) ramps, turn lanes at level
  crossings, the ramps and roads the build log lists as left out (about 20 of 600), rest areas and pull-outs.
- Where two ramps leave a sloping road side by side their pavements can differ by up to 0.45 m at the seam.
- 51 mapped links still tip over by 8 % of grade or more in one edge, close beside another road (the sharpest: c125 at km 533.33,
  c185 at km 550.76, r48 at km 24.95, r100 at km 91.59): a car at 50 km/h leaves the ground there for a moment. Steps of 0.5 m or more:
  r42 at km 11.11, McCallum Road at km 89.67, c206 at km 461.27. Lillooet Road (km 21.89) starts 2 m under the street it leaves.
- Mapped roads end a few hundred metres from the highway. Nobody drives on them yet, and there are no signals.
- The snow line, tree lines and forest rules are modelled by region; a single logged slope or burn is not there.
  Town and farmland away from the road are colours and trees, not buildings.
- Far trees are flat cards that turn to the camera. From a helicopter's height they would show it.
- Alberta's signs are modelled from the exit list; British Columbia's come from the Province's inventory. Its
  landmark list carries no licence statement (DATA-PROVENANCE.md): only facts were taken, for the owner to decide.
- Where the highway lies on the ground in the data but passes over a road in real life, that road dips under it more
  steeply than it does in real life (Salmon River Road at km 550.7, up to 28%). Nobody drives there.
- The grass bank beside a high ramp can have a toothed edge (km 21.35 on the far side, km 134.7 on the right).
- Mountains far away are smooth between their real heights, which are 97 m apart: cliffs and gullies are painted.
- The land shader's WebGPU version compiles from the same source as the WebGL one but was not seen on a real card.

## Highway structures (21 December, see HIGHWAY-STRUCTURES.md)

The Cassiar Tunnel, 96 overpasses from the BC MoTI structure inventory, the
Port Mann towers and stay cables and the Second Narrows deck truss are drawn
and collide. Checked with vitest, Rapier and the software rasteriser, not in a
GPU browser. Still open:

- The Cassiar portals have one arched opening per bore; the real south portal
  has four arches across both bores. The approach retaining walls are short.
- Overpass decks are flat and level, at 5.3 m over the highest pavement under
  them; real decks have a crown and follow the crossing road's grade. Their
  approaches fall at 5 % until they meet the ground, where real roads may run
  level on the ground of a highway cut.
- The Port Mann towers stand in a 1.1 m median, as the game's median is; the
  real towers stand in a wider gap between the two decks.
- Of the retaining walls (225 in the inventory near the route) only those beside mapped ramps and roads are drawn, where the heights need one.

## PLAYER-1220 — Bridge undersides and solid structures (fixes awaiting hardware check)

Now: signs, posts and trees fall when hit (`src/app/tree-landing.ts`), pumps, canopies and shops at the fuel stops are solid, and street lamps stand along the road.

A player could not see the deck from under a bridge and drove through the
piers. The fix is described in STATUS.md (20 December). Facing and collision
are checked in vitest and Rapier, not in a GPU browser. Look under a Hope
bridge (Port Mann, km 44.6 to 46.6) and an interchange overpass (km 65.3) on
hardware, and drive into a pier and an abutment. Still open:

- Median cable rail bands have open ends.
- The other carriageway has a parapet on bridges but no guardrail on high
  fills, where ours has one.
- Sign posts and pedestals are rigid. Nothing breaks away.
- Fuel-station forecourts and pump islands are not solid. You drive over
  them on the terrain.
- Buildings stand from Horseshoe Bay into the Fraser Canyon only (docs/OSM-ROADSIDE.md).
- The 7.9 km dev excerpt (legacy surfaces) has no bridge structure at all.
  The production build does not use it.

## ROAD-1223 — Ground standing on the road

Now: fixed on 23 December, when the ground became one surface. `tests/ground-surface.test.ts` holds the known places, and `tests/whole-route.test.ts` drives the route end to end.

Terrain covers the paved road, 0.2 to 3 m high, at about 36 places on the
race route, for example km 6.62, 21.95, 195.5, 548.6 and 833.1. About a
third of them appear only once the next stretch loads, because its terrain
reaches back over the road of the stretch before. A car at speed is wrecked
there, whoever drives it. The autopilot cannot see terrain, so it does not
avoid them.

Where that ground lies well above the road (km 720.5 and 832.0, 32 m up),
the game used to stand the car on top of it. A car whose wheels are on the
road now stays on the road (23 December). At km 832.28 the hillside comes
down through the road, and a car still gets a jolt there.

## BUGS-1222 — Bug hunt of 22 December (fixed headless, awaiting hardware check)

Fixed with tests in `tests/drive-fixes*.test.ts`, `tests/runtime-ui.test.ts` and
`tests/storage-connection.test.ts`. None was seen in a browser or on a GPU:

- The race could not be finished at Banff: 5.4 km below the frame's origin a
  stopped car kept a false fall of 0.2 m/s. The floating origin now follows the
  car's height too. The car is also no longer braked to 50 km/h before the
  line; it brakes on the 281 m of road after it, crossing at up to about 210.
- Race progress stopped for good after a moment on the shoulder in a bend, and
  a save made then could not be continued.
- Nine of 15 rivals ran out of fuel between km 630 and 801.
- A stopped car slid sideways down a slope; at 13 of 19 fuel stops it rolled
  off the pumps, and a fill that was cut short never started again.
- The fuel truck could park ahead of a stopped car for ever. It backs up now.
- Hybrids never recharged after 41 to 229 s of full throttle.
- Nitro did next to nothing on Meridian H and Vesper E: their one gear reached
  the rev limit at top speed. Both have a taller gear; Meridian takes about
  1.3 s longer to 300 km/h.
- A change of view or taking over from the autopilot dropped held keys; cruise
  +/- jumped to the limiter's number; the limiter and the autopilot undid each
  other; pausing during TOTALLED lost the way back and left its banner.
- A replay showed no road for most of a recording.
- A closed storage connection made every later save fail, and a newer game's
  save was overwritten.
- Past Hope, rivals queued behind a standing car. They now use the oncoming
  lane when nobody is coming.
- The autopilot never moved again when it stopped close behind a standing car.
  It stops 17 m short now, and backs up when it has less room than that.
- Traffic used the UTC hour, so it thinned out at 15:00 local time.

Open: a wrecked rival was once seen to have fallen through the road near km 7
(cause not found; 90 wrecks made there on purpose on 23 December all stayed on the road).

## WATCH-1220 — Autopilot watch mode (headless checks only)

The autopilot watch mode (STATUS.md, 20 December) was tested headless in
actual Rapier and in SwiftShader Chromium. Watch it on hardware over the
whole route to Hope, including a fuel or charging stop and the police.
Check that the orbit, pan and zoom camera feels right with a mouse,
trackpad, touch and a gamepad. Two road problems it found stay open. The
dips at km 2.3 and km 5.1 total a car driven through them at full speed.
The heaviest cars need a slower bend speed in the left lane at the km 9.5
bend. Both should be checked against the source profile and alignment.

## PLAYER-1217 — Phantom hits, hitch pauses, repair money, steering (fixes awaiting hardware check)

A player reported hits from no visible car, stutter and crashes, too little
money for repairs, and keyboard steering that stops at the safe angle. Fixes
are described in STATUS.md (17 December). Confirm on hardware that nearby
solid cars draw, that the game catches up through short hitches with its
active time intact, and that full-lock steering feels right to a driver.

## DRIVE-1213 follow-up — Route and hardware validation remains open

The 800×480 software-rendered production smoke at 7b5bafc passed after
the braking grip fix. Heading changed about 9.8 degrees during the first
stop near the median. Repeat on a clear straight and check sustained
frame pacing on hardware. An earlier 900×540 run under competing load
hit the frame pause guard. The Hope regression covers the reported budget
conflict, but genuine missing collision data can still pause driving.
Off-road travel depends on available terrain. The seam and tunnel tests
cover selected geometries only. Check adjoining terrain along the full route.

The 16 December build passed the seeded km 125 and Hope finish checks
on GTX 745 Chromium. Km 125's atomic installation took 187.4 ms after
slicing corridor grading and moving cable rail partitioning into its own
earlier task. Two earlier instrumented builds paused while installing
the same tile. The same final build passed the first live seam with all
15 rivals and zero stalls, reaching m 2300.892 from a fresh start. Repeat
the longer journey through the live checkpoint saves and the Hope finish.
[Exact hardware timing](../evidence/recovery-20261207/hope-streaming-slices.json).

The 17 December build moved the main-line road paint geometry ahead of
tile installation. The fresh campaign crossed nine seams and reached
m 20711.945. It paused on a 304.6 ms gap between simulation callbacks as
tile 10 installed. The marked install lasted 102.4 ms. The first live
autosave still needs verification. Trace clock scheduling and repeated
prefetch demand separately before attributing the whole gap to one task.
[First-checkpoint hardware evidence](../evidence/recovery-20261207/hope-live-25km.json).

The clean repeat paused at m 19270.409 on a 252.3 ms presentation-age
gap, with no tile installation marked within 16.925 s of that pause.
The preceding frame spent 61.4 ms drawing, and the interval then
accumulated 189 ms of simulation callback time. The new diagnostics
record individual callbacks and the tile ownership at peak residency.
The first live autosave and two-tile bound remain open.

An 18 December launch paused at m 7.213 after a 275.6 ms gap. The last
draw took 154.3 ms. A single timer then took 116.2 ms to advance 21
fixed steps. The latest tile installation was about two seconds earlier.

The combined sliced build passed the live km 25 autosave and reached
m 25300.356 with zero stalls on the low-load GTX 745. Under competing
host load it paused twice on simulation backlog, including at m 354.502.
The low-load test still failed peak residency. Its first three-tile
snapshot showed two occupied tiles while a third was published. Preserve
the occupied pins and bound optional installation. The full Hope drive
and release-candidate recovery checks remain open.

## DRIVE-1213 — Sustained frame pacing and live road transitions remain open

On 4e40fb7 the Chromium SwiftShader drive at 1440×900 paused for a simulation
interruption before the limiter assertion in game.spec.ts. At 800×450 with
Minimum graphics, 0.5 render scale and a 30 fps target, a separate free drive
using W and right arrow reached 42.16 m in 2.975 simulation seconds without
pausing. Steering moved from 0.02971 rad to 0.0000064 rad after release.
This short run did not cross a tile boundary. Repeat the full drive and
check slow tile delivery, missing tiles and frame timing on physical hardware.

## HWY1-1213 — Hope finish browser verification remains open

On 2709ef5, Chromium with SwiftShader paused for a simulation interruption
before the limiter assertion in hope-finish.spec.ts (hope-drive fixture).
The GPU retry also reported SwiftShader and failed the hardware check.
Repeat the finish drive on physical hardware and inspect the pause timing.
G03/G06/G16/G22 remain unverified for this drive.

The 15 December GTX 745 run on the combined timing build passed the
seeded Hope finish and persisted the result through reload. Km 150 also
passed save, reload and recovery. At km 125 the 331.1 ms mesh preparation
blocked presentation long enough for the 250 ms guard to pause the drive
at m 125006.953, before tile installation. The fresh 16-car race and grid
paused before the first streamed seam with presentation gaps of 271.5 and
296.3 ms. A separate traced launch with throttle only ran for 8.6 seconds
after activation without a stall and recorded two impacts. It did not
repeat the interruption. The complete browser run and release candidate
remain open.
[Hardware results and timing marks](../evidence/recovery-20261207/hope-presentation-boundary.json).

The independent review inspected the actual CI menu image and failed movement report from a514370, in addition to source. Live worktree repairs do not retroactively change that evidence. See [audit](AUDIT-2026-12-07.md) and the machine-readable [issue register](issues.json).

On `0e915cd`, the [new menu view](../evidence/recovery-20261207/0e9-01-menu.jpg)
shows the road ahead but crops the player car against the bottom and right of
the screen. Trees still appeared as nearly identical dark triangles (the
software snapshots drew cards as triangles; since December 2026 they draw the
painted card textures, and the Hope drive mixes eight species by stretch; a GPU
check is still outstanding). These are
visual failures even though all four browser scenarios passed. The actual race
start did correct the earlier [13/16 queue-ranking error](../evidence/recovery-20261207/a64-grid-before.log):
the same HUD now starts at 1/16 before any opponent is released.

TCR-021 reproduced on `8451d11` but not on the two subsequent hardware builds
`8d00fa5` and `a64ea4f`. Both passed the three original scenarios with the fence
requirement intact. See [build and device evidence](../evidence/recovery-20261207/after-a64ea4f.json).
The corrected lane paint is visible in the driving capture. The cut end of the
road in the menu, coarse terrain and repetitive tree silhouettes still limit the
visual result. This development retest is not a release-candidate closure.

## Damage, money and crash effects (round 6)

- Not yet seen on a GPU: smoke puffs are single semi-transparent spheres that grow and do not
  fade (instances share one material), so up close they can read as grey balls. The software
  pictures draw them opaque.
- Crumple and dents are a stylised vertex warp of the authored body; interior parts near the
  ends warp with it, and glass, mirrors and the wheels do not. Only the racing cars
  tear a bumper; traffic and police cars crumple without one.
- Money rates and repair prices are first-guess game balance; no playtest has tuned them.
- Abstract (non-physical) traffic still stops at damage 1. AI cars left upside down are still
  not righted; they now limp only if they land on their wheels.
- A totalled car with no saved checkpoint pauses with a message instead of resetting.
## Solid trees and impact readings (round 6)

Trees in the streamed drives are now solid (see ROADSIDE-VEGETATION.md). Found while
testing them, and fixed in `PhysicsWorld.readImpacts`: impact sides were reversed (a front
crash was recorded as rear, damaging the wrong wheels) because Rapier's contact force is
the force on the second collider; and delta-v came straight from the solver's force,
which spikes far above the real velocity change (43 m/s against a post and over 500 m/s
against a trunk at 60 km/h, writing the car off). Delta-v is now bounded by the chassis
velocity change over the step. Still open: the legacy whole-route forest has no
colliders; hit trees do not move.

## One stage from Horseshoe Bay to Banff (22 December 2026)

G02/G08/G19 · The race is one stage over seven joined packages (RACE-ROUTE.md).
- Joined chainage is national chainage to Kamloops and drifts up to about 20 m from it beyond.
- The first 240 m after each join is bent sideways by up to 8.2 m (Kamloops); seen only in
  headless drives and tests, not in a browser.
- The shared frame reaches 294 km from its origin. Gravity, the car's grade, the cameras, sky,
  clouds and sun follow the true vertical at the car; kinematic traffic far from the car uses
  the frame's grade for its pace (up to about 4% off at the far ends), and the watch and photo
  cameras' height offsets still use the frame's y.
- Saves of the old separate stages (Hope to Cache Creek, Cache Creek to Kamloops) are not
  moved to the one stage; replays recorded on the old routes do not import.
- A race of 944 km takes several hours; there is no story chapter past the Fraser Canyon.
- The live race (rivals, traffic, police) was not run across the new joins; only the opt-in
  through-drive (`TCR_RACE_DRIVE`) and unit tests checked them. Not checked in a GPU browser.

## Stage 2, Hope to Cache Creek, in the race (round 5, superseded by the one stage)

- The leg's world starts at the Hope scoring line: looking back from the stage-2
  grid shows the end of the world (sky below the road edge) about 15 m behind the
  car. The Hope town and the stage-1 road are not drawn behind it.
- A stage is a new page load; the carry-over lives in this browser's local storage.
  Rivals still racing when the player finishes get an estimated time from their
  average pace (the result screen says how many). Stage 2 opened on its own from the
  menu starts a fresh race with no earlier times.
- Fuel stops at Lytton and Spences Bridge are modelled at the survey's community
  position (Lytton's station after the 2021 fire was not checked); Boston Bar's
  community is checked, its stop position is modelled. No stop at Hope (start) or
  Cache Creek (finish).
- The stage's traffic, rivals and police were checked in the headless live run only,
  over the first 1.8 km, around Yale and the last 1.5 km, not over the whole canyon.
  The test driver holds close to the centre line through some bends.
- Not checked in a GPU browser.

## Kamloops to Banff development sections (21 December 2026)

G19 · Four sections (495.6 km) extend the mapped road from Valleyview to Banff Avenue.
Since 22 December 2026 they are part of the one race stage (RACE-ROUTE.md), with
checkpoints and fuel stops; still no story chapter. Ramps and crossroads are the mapped ones (MAPPED-ROADS-AND-LAND.md). Buildings and mapped land use
come from OpenStreetMap (docs/OSM-ROADSIDE.md); coverage is thin past Salmon Arm (811 buildings to Banff), and about half of the OpenStreetMap buildings use a default height. The NRN edition predates recent
four-laning at Chase, around Revelstoke and in Kicking Horse Canyon. The Golden eastbound correction below km 822.733 replaces the Phase 4 line.
The eight snow sheds of Rogers Pass are open on the valley side. Which side is open was seen on one
of them only; the other seven follow the slope of the terrain. Tree line, snow line, river widths and lake levels are modelled; lakes beside nearly
level road (much of the Shuswap shore) have no water surface. The five new tree cards were
not seen in a browser (no WebGL or canvas in the cloud session); only the headless drives
and unit tests checked these sections. Far terrain makes each tile about 35% larger
(66 MB of tiles for the four sections).

## Cache Creek to Kamloops development stage (round 5)

G19 · Kamloops Lake and the Thompson River have no water surface: the lake is
flat MRDEM ground beside the road at Savona (water crossings exist only on the
Hope drive). On a few tight curves (inside of the Savona bridge curve at 35.3 km,
right side near Columbia Street at 79.3 km) the shortened terrain leaves a gap
where sky shows below the horizon. On 1.6 km of the divided
section the opposite carriageway is still mirrored, because the map is broken up there. The near ground is still the shared green
material, not dry-belt grass.
Speed limits, lane widths and the no-passing paint are modelled as on stage 1.

G03 · Round 5 merge: the median work had dropped the left-hand bridge parapets and
high-fill guardrails on the two-way legs (both stages beyond Hope); they are back
(left edge of undivided chainages, same rule as the right). Only software renders and
the headless drives checked it.

G04/G24/G28 · Fuel stops at Savona and Kamloops since 22 December 2026 (the corridor survey's
communities, stations not checked). The Kamloops line (Columbia Street, exit 369) is
close to the terrain gap at 79.3 km. The stage was checked by the unit tests and the
end-to-end drive only: no live race run with rivals, traffic and police, no GPU check.
The story chapter is not set for it.

## Hope to Cache Creek development leg (round 4)

G19 · The leg's road heights are modelled: the refined ottawa-v2 candidates are
ground reconstructions, so the builder fits a grade-limited line (at most 8.5%)
that bypasses wrong stretches (59 of 16,089 fit stations differ by more than
6 m; the worst is the north portal of the China Bar tunnel, where the source
section ends ~400 m early and the candidate follows the hillside 90 m up).
Tunnel cross-sections, portals, shoulder widths and the no-passing paint are
modelled; NRN lane counts over spans longer than 3.5 km are not used (they
would make 13 km four-lane stretches in the canyon). The leg is joined to the
race as stage 2 (see above); its ground, rock cuts and rivers came in round 5 (below).

G19/G24 · Round 5 gave the leg ground cover by zone, slope and road cut, interior
pine and sagebrush cards and the Fraser and Thompson beside the road. All of it is
modelled (zones from BC biogeoclimatic descriptions, water levels from the 30 m
terrain), checked only in software renders, not on a GPU. Known gaps: the water
level can sit a few metres off where the 30 m terrain smooths the gorge (Hell's
Gate); the Thompson past about km 164.5 is outside the terrain and not drawn; at
tight bends a few river triangles fold; the pine cards still read as rounded
crowns at a distance; rock faces look pale through the haze; the Thompson uses the
existing clear-water tone rather than its own green.

## Hope road paint (round 4)

G03/G22 · The solid-line gaps are fixed in the geometry and covered by a
whole-route test, but only software renders were checked; the polygon
depth offset that keeps distant paint above the pavement on a GPU was not
seen on real hardware. The lane-line pattern (3 m paint, 9 m gap) and the
15 cm line width are modelled: no BC Ministry of Transportation marking
specification could be retrieved to confirm them. Where a lane ends its
dashed line simply stops; real lane-drop markings (wider dotted lines,
arrows) are not drawn. Gore chevrons and dotted lane-drop lines are drawn at the
nine modelled interchanges only.

## Specification checklist audit, 12 December

The [specification checklist](SPEC-CHECKLIST.md) found 9 of 76 mandatory
requirements done in code and none release-verified. TCR-024 and TCR-025
were described here but missing from the issue register; both are now in
`issues.json`. Smaller findings not yet tracked as issues at the time: the HUD clock was
always labelled PT (since fixed with route time zones), stationary service
points exist only at km 0 to 6 (since replaced by stops at real Highway 1
exits), responding police units cannot keep pace with the player (since fixed:
see TCR-005), and right Shift did not trigger nitro (since fixed). Each is listed with its owning area
in the checklist.

## Continuous Hope reconstruction

G02/G03/G09/G10/G16/G19 · The new divided road uses approximate widths,
barrier placement and lane transitions. Its two civilian traffic lanes
do not model every lane on wider sections. The headless drive and short
browser scenarios leave a full 16-car endurance run, section-by-section
visual review and sustained frame pacing unverified.

G01/G16 · On `5c7a700`, the km 150 browser scenario paused after Continue
journey. Two isolated retries recorded 296.5 and 270.1 ms presentation
gaps. Preparing adjacent tiles before resuming passed this scenario
on `5d4fe81`. Sustained timing through every crossing remains open.

G01/G16 · On the clean rebuild of `ae88a34`, two Chromium runs of
`hope-finish.spec.ts` showed the simulation interruption pause before the
limiter assertion. A third run of the same build crossed Douglas Street
with zero stalls, errors or impacts. The cause remains unconfirmed.
The [opening race samples](../evidence/recovery-20261207/hope-recovery-ae88a34.json)
cover only 148 m on a GTX 745. Repeat the finish and measure sustained
frame times across the full trip on target hardware before acceptance.

- G03/G22/G23 · Corridor shape on the Hope drive is partly modelled.
  Fraser Valley grass medians (`medianSections`) take their width from the
  map; their ends are modelled. Whether a cable barrier stands on Sumas Prairie and east of Bridal
  Falls was not confirmed (none drawn), and the Aldergrove median is drawn
  as it was before the 2023-on widening (no berms, no construction). The
  93 m NRN bridge at km 120 (Young Road) keeps its concrete parapets but
  nothing is drawn under it, so it reads as a walled deck on the grass.
  Cable posts shimmer as a dotted line far ahead in software renders. Lane
  counts outside Burnaby, the Port Mann Bridge and Surrey to Langley
  keep the NRN width; the Abbotsford widening has not been checked.
  Sound walls are not drawn, and the Burnaby section is shown as
  forest. Oncoming civilian traffic drives the modelled other carriageway
  (not in tunnels, where it is not drawn).
  Water is drawn under five bridges (Capilano, Second Narrows, Brunette,
  Port Mann, Vedder Canal) with modelled levels; smaller creeks are not.
  Bridges have a deck, piers and concrete parapets but no towers or
  cables (Port Mann), trusses (Second Narrows) or see-through railings;
  pier positions are modelled, not surveyed.
- G15/G21 · The December 2026 checks of shoulders, curves, the
  opposite carriageway and trees used software renders of the game's
  scene (`tests/corridor-snapshots.test.ts`) because no WebGL browser
  could run in that environment. They check geometry only, not GPU
  image quality, textures, shadows or frame rate. Repeat them in
  Chromium on hardware.
- TCR-001 and TCR-003 remain open. The optional 171.275 km drive has
  estimated decks and open cuts at covered roads. Ground cuts reach
  39.72 m. No bridge underside, portal, clearance, scenery or
  highway direction acceptance follows from a successful physical
  drive. Keep the measured 15.403 km opening available separately.
- TCR-016 and TCR-024 remain open. In early Chromium tests renderer
  creation took about 40 s on the GTX 745. The 30 s readiness check
  timed out. The continuous Rapier run excludes browser presentation,
  traffic and live rivals. Full race, weather and save recovery over
  the whole trip still require testing.
- [b97ebcf results](../evidence/recovery-20261207/hope-drive-b97ebcf.json)
  show successful headless GTX 745 grid persistence and a 283.4 ms
  SwiftShader grid pause. A separate GPU profile reached renderer
  creation in 2.29 s but hit the 100 s diagnostic timeout waiting for
  readiness. The precise stall cause remains open. The launch capture
  also shows sparse scenery, apparent floating foliage on the hillside
  and very few landmarks. The km 150 landscape is bare.
- [GitHub Actions on b97ebcf](https://github.com/Sighton-GH/transcanada-race/actions/runs/48930742386)
  passed verification but failed two default-build browser scenarios.
  Free Drive paused at 0.783 s and the race start hid the position
  indicator. The local Hope dashboard retest also had a 266 ms
  presentation delay on the GTX 745 before an isolated finish passed.
  Preserve the 250 ms pause guard while investigating frame timing.
- G07/G08 · Keyboard controls, nitro and reverse (round 4) are checked
  only by DOM unit tests (happy-dom) and the headless Rapier chassis, not
  in a real browser. Not yet observed in a browser: key handling with
  non-US layouts, the Windows Sticky Keys prompt after five Shift taps
  (it takes focus, so the drive pauses and keys are cleared), and how
  the new key-hint line and nitro gauge look at each window size. Where
  the tyres, not the engine, limit acceleration, nitro adds little:
  below about 200 km/h on the Boreal Absolut and below about 120 km/h on
  the Northstar RS and Longbow GT. Once a car is power-limited, nitro
  adds 40 to 90 % more acceleration (headless Rapier, flat road).
  Nitro is kept as extra power, not extra grip (vehicle specs keep their
  tyre grip), so instead of retuning it the gauge reads
  BOOST · GRIP LIMIT while the tyres cap the gain.
- G29 · Sampling the opening terrain for the entire drive left bare
  stretches and misplaced trees. The follow-up uses resident terrain
  and passes the midpoint height check. Regional land cover, visual
  transitions and structures still need review. During concurrent
  verification a development run with trees paused after 299.9 ms
  at the seeded checkpoint approach and 288 ms near the race start.

## Earlier Hope preview at 9856240

- TCR-001 and TCR-003 remain open. The development road ends at km
  15.403. Nine interpolated deck knots block the next independent fit.
  No verified production collision stream, continuous checkpoint drive
  or Hope scoring result exists. The route index tests use synthetic
  descriptors. They cannot certify geographic coverage or physical contact.
- TCR-016 and TCR-024 remain open. On GTX 745 Chromium, the first seeded
  end-of-opening run paused on a 287 ms presentation gap. The unchanged
  retry passed. Earlier software runs at the isolated finish paused and
  an earlier hardware run timed out. The 250 ms guard remains enabled.
  At 1440 × 900 on the default build, Chromium SwiftShader paused in
  free drive at 252.9 ms and on the race grid at 250.8 ms. The GTX 745
  passed the grid. Its free drive paused at a 300 ms frame interval
  while the software run was still active. A solo hardware drive then
  passed on the same build. Hosted Chromium paused at 12.68 m in free
  drive and timed out waiting for the race position display on the grid.
  Profile the first frames
  after warmup before revisiting the launch timing.
- The [pause warning](../evidence/recovery-20261207/hope-9856240-pause.png)
  now leaves the reason visible at 800 × 500. The
  [finish capture](../evidence/recovery-20261207/hope-9856240-hope-stop.jpg)
  shows the corrected Hope label alongside sparse trees, flat ground,
  missing town detail and instruments overlapping the vehicle. These
  remain visual blockers. See [build and test records](../evidence/recovery-20261207/hope-preview-9856240.json).

## Before the hardware repair

TCR-021 is newly open in [the issue register](issues.json) with [before evidence](../evidence/recovery-20261207/before.json). Exact `origin/main` `60276d9e94c20171887eed03acaee4bd05c6d84e` passed 506 implementation tests and three Chromium SwiftShader cases in [GitHub CI run 47970559291](https://github.com/Sighton-GH/transcanada-race/actions/runs/47970559291), but that software-rendered main result does not close the separate physical-device failure. On clean `8451d116b494670380fac331b9bc42816340a442`, build `56c904d446f119caa49c874b7aaaca36bc188cef65886f60336408679d1419f5`, all three standard cases timed out before readiness on headed, sandboxed GTX 745 Chromium 143. A separate instrumented reproduction measured 159 draw calls and then observed a 10 s unsignaled warmup fence. One separate instrumented run reached the menu, where visual review found a visibly false interior white divider at the two-lane 9.2 m spawn. No final cause is certified.

The national recovery branch `dev/national-recovery-2026-12-07` restored excluded source at `52b9049` while preserving historical failing evidence. Its scoped `fc8ec04` result was 67 integration tests in 8 files across geodesy, loader/provenance, wiper and whole-source-walk coverage; it is not national promotion. Playable coverage remains 7,913.866 m, zero release gates are certified, and all 448 atomic obligations remain open. The entries and follow-ups below are historical exact-candidate records unless expressly tied to the current checkpoint; partial repairs do not close them.

| ID | Severity | State | Finding | Requirements |
|---|---|---|---|---|
| TCR-001 | P1 | OPEN | Full continuous production world is unavailable | D02, D27, G02, G03, G04, G22 |
| TCR-002 | P1 | OPEN | Town inventory and complete drivable public networks are missing | D28, G24 |
| TCR-003 | P1 | OPEN | Geographic lane, elevation and structure acceptance remains unresolved | G02, G03, G22, G24 |
| TCR-004 | P1 | OPEN | Civilian actor acceptance on verified road and town networks is incomplete | D07, G10 |
| TCR-005 | P1 | OPEN | Fictional pursuit actor acceptance on the release route is incomplete | D10, D31, G11, G26 |
| TCR-006 | P1 | OPEN | Fictional controlled aircraft finale is unavailable | D11, D41, G04, G14 |
| TCR-007 | P1 | OPEN | Actual Chromium frame shows terrain occluding the car and scene | D01, D24, D27, D35, G15, G23 |
| TCR-008 | P1 | BLOCKED | Representative GPU performance and two-hour soak are unverified | D18, G16 |
| TCR-009 | P1 | OPEN | Ten complete road-legality and production-reference dossiers are not verified | D15, D21, G05, G19 |
| TCR-010 | P1 | OPEN | All-car comparable physical calibration and damage-art acceptance are incomplete | D05, D08, D15, D24, G05, G06 |
| TCR-011 | P1 | OPEN | Complete dynamic spatial audio and actual audio acceptance are missing | D36, D38, D44, G17, G32 |
| TCR-012 | P1 | OPEN | Required living landscape content is absent | D37, G29 |
| TCR-013 | P1 | OPEN | Animated energy-service encounter lacks complete production acceptance | D16, D33, D40, G07, G28 |
| TCR-014 | P1 | OPEN | Replay does not reconstruct the complete recorded scene | D43, G31 |
| TCR-015 | P1 | OPEN | Regional story and director are not integrated over the full production route | D30, D34, D41, D42, G25 |
| TCR-016 | P1 | OPEN | Actual production Chromium driving test fails before movement | G01, G08, G16, G17 |
| TCR-017 | P2 | OPEN | Evidence validator and atomic traceability repair need candidate verification | D26, G20, G21 |
| TCR-018 | P1 | BLOCKED | Both free-host preview behaviors are not yet demonstrated | D14, G18 |
| TCR-019 | P1 | OPEN | Cockpit mirrors and wipers are not complete | G15, G17, G23 |
| TCR-020 | P1 | OPEN | Renderer frame lifecycle and timing measurements require corrected-build verification | D18, G01, G15, G16 |
| TCR-021 | P1 | OPEN | Physical NVIDIA Chromium fails to complete production warmup | D01, G01, G16 |
| TCR-022 | P1 | OPEN | Live replay recording stops the Cypress opening drive | G01, G06, G10, G12, G31 |
| TCR-023 | P1 | OPEN | Traffic queue blocks the Cypress opening stop | G01, G10, G12, G22 |
| TCR-024 | P1 | OPEN | Eastbound Cypress tile handoff hits the browser safety pause | G03, G06, G09, G12, G16, G22 |
| TCR-025 | P1 | OPEN | The estimated grade at km 25 lies above the source surface | G02, G03, G06, G19, G22, G24 |

The [BC and Alberta structure scan](../evidence/recovery-20261207/calgary-provincial-crossings.json)
adds 51 survey leads for TCR-003. It does not establish which surface is
higher, the height of either surface, or whether a turn is allowed. The
[reconstruction generator](../tools/geodata/README.md#build-and-test-the-cypress-reconstruction-preview)
can test an estimated lower road without promoting it into the default
game. The Cypress upper deck is still missing from that preview.

## TCR-001: Full continuous production world is unavailable

Now: the race runs 943.9 km from Horseshoe Bay to Banff in one stage (`docs/RACE-ROUTE.md`). The road on to PEI is not built.

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect public/world/route-manifest.json and initialize TransCanadaGame.

Expected: The first public build must drive from Horseshoe Bay to Hope at real scale and complete at a verified finish. Calgary boarding and PEI remain later milestones.

Actual: The live manifest declares fullRouteComplete=false and a 7,913.866 m excerpt; national source candidates are not the playable national world.

Required next action: Finish audited source topology, heights, terrain, structures, collision packages and runtime streamed traversal. No geographic compression.

The current default development build drives the full 171.275 km to
Water Avenue in headless Free Drive. The 78-tile reconstruction uses an
estimated profile. The continuous browser drive with the live field,
source-checked structures and release acceptance remain open.
[Exact development drive and scope](../evidence/recovery-20261207/hope-divided-drive.json).

The fresh wide-viewport race exposed a progress freeze in the first
right-lane bend. The renderer's continuous strip removed the measured
discontinuity for a physical rival under the existing per-tick check.
The browser endurance test keeps the active field and normal inputs.
Repeat it through the first tile seam and the six scheduled checkpoints.
[Fresh race and exact rival reproduction](../evidence/recovery-20261207/hope-live-race-opening.json).

The [opening boundary checks](../evidence/recovery-20261207/cypress-opening-boundaries.json)
passed the old cutoff, underpass and east bridge drives on both Chromium
renderers. The first GTX underpass attempt still timed out at startup
before passing on the unchanged build. These checks do not cover an
uninterrupted browser drive or close TCR-016, TCR-020 or TCR-021.
On the [fresh GTX departure](../evidence/recovery-20261207/cypress-opening-continuous.json),
warmup passed, but the game paused after a 257.5 ms presentation gap at
0 m. This was a driving pause, not a startup timeout.
The [SwiftShader continuous drive](../evidence/recovery-20261207/cypress-opening-continuous-swift.json)
failed separately at km 1.814 with a replay-recording exception and no
clock stall (TCR-022).
The separate [local preview](../evidence/recovery-20261207/cypress-opening-root-preview.json)
passes the short departure and reload on both renderers. It does not
resolve the interrupted drive or add coverage to the standard build.

The [exposed-road batch](../evidence/recovery-20261207/calgary-exposed-batch.json)
now includes 81 independent road and terrain windows. It only checks the
seam inside each window, not across windows. A separate
[adjacent-pair rebuild](../evidence/recovery-20261207/calgary-exposed-join.json)
connects two windows in the mesh from km 100.000 to 103.846.
The [isolated loader test](../evidence/recovery-20261207/calgary-exposed-pilot.json)
crossed the seam in Rapier. Neither browser reached the seam in its
departure test, and the isolated scene still shows the Horseshoe Bay
chapter label. The vehicle odometer reads 3.2 to 3.6 m less than
the body's measured horizontal travel over 3.826 km in Rapier; the
cause is unverified. Bridges, tunnels and larger cuts need separate
reconstruction. Playable distance in the default build is unchanged.
The [structure-aware batch](../evidence/recovery-20261207/calgary-structure-guard.json)
no longer emits ordinary road in any of the 178 structure-bearing
windows. It preserves their mapped limits and crossing contacts for
separate reconstruction. It does not model those structures.
The [subwindow screen](../evidence/recovery-20261207/calgary-structure-gaps.json)
finds possible exposed road inside those windows. The trial at km
17.699–19.069 passes the terrain-cut check but shows a 2.618 m gap
beneath the pavement. Check support and both exterior joins before
packaging it. Do not count the 294.814 km as playable.
The [retaining-fill trial](../evidence/recovery-20261207/calgary-retaining-fill.json)
models a vertical-sided roadbed and checks that its base reaches
the repaired ground. It is not surveyed support, is not yet installed
in a scene, and does not resolve either exterior join.
The [three-window handoff](../evidence/recovery-20261207/calgary-exposed-handoff.json)
proves bounded collision switching on km 482.692 to 488.462 in a
headless drive. The short [browser handoff checks](../tools/geodata/README.md#drive-a-live-tile-handoff-in-chromium)
use isolated free-drive saves without traffic. They do not verify
support for a road estimated up to 1.474 m above native ground or a
continuous browser drive with campaign actors.

The [km 75 fixture](../evidence/recovery-20261207/calgary-interval-checkpoint.json)
tests one interval checkpoint and its restore on SwiftShader with
both tiles resident. The GTX 745 stalled in startup, and the other
42 scheduled checkpoints still lack browser recovery evidence.

The later Calgary route ends at a fictional boarding area. Its
[offline source candidate](../evidence/recovery-20261207/calgary-source-0ac638d.json)
has no verified new road surfaces or playable distance. The longer Ottawa-v2
candidate is preserved. The fixed-coverage loader still installs both
tiles before driving. Only the opt-in three-window build requests
collision based on live vehicle progress. It shifts the local physics
and render origin without rebasing the geographic frame.

## TCR-002: Town inventory and complete drivable public networks are missing

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect town inventory, packaged manifest and route loader.

Expected: Every included town needs a source-backed polygon, full public-road graph, collisions and a drivable connection to the highway.

Actual: A West Vancouver source extract exists, but the runtime loads one highway line and no full town navigation network.

The [junction binding](../evidence/recovery-20261207/town-junctions-west-vancouver.json)
matches 1,658 of 1,875 distinct road-end positions exactly to the official
NRN BC edition 14 junction table. It also preserves one blocked passage of
unknown type linked by road ID, not nearest distance. Of the matched positions,
1,167 are intersections, 488 dead ends and three ferry nodes. The other 217
positions remain unmatched. None of these records establish permitted turns or
current public access; no streets have been added to the runtime by this step.

The [Calgary repeat build](../evidence/recovery-20261207/calgary-town-junctions.json)
links official junctions at 39,150 exact road-end positions and records
601 blocked passages. Another 4,209 positions remain unmatched. The records
do not verify access or turns; Calgary streets are still offline.

The [route-join audit](../evidence/recovery-20261207/calgary-route-link-audit.json)
checks the specific route transitions, rather than counting the town's
records. The highway-to-approach join has an exact NRN junction match
and four of the 29 approach joins have no junction record. Keep all
turns unverified until independent direction, grade and access evidence
supports them.

First-release work focuses on the required highway to Hope.
Keep the full town-network issue open for the later campaign, with its
source data and existing evidence intact.

## TCR-003: Geographic lane, elevation and structure acceptance remains unresolved

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Read route manifest knownLimitations, national audits and generated surfaces.

Expected: Direction, vertical datum, bridge/tunnel/ramp geometry and segment lengths must be independently validated.

Actual: The packaged excerpt declares unknown authoritative direction and provisional vertical treatment; national structure and seam evidence is incomplete.

Required next action: Resolve source topology/vertical confidence and traverse actual generated collision surfaces per segment, structure and seam.
The [first-release audit](../tools/geodata/README.md#find-the-next-road-and-structure-blockers)
puts the nearest blockers for any chainage window in one report. It does not
replace a survey or close a geometry gate.

The [offline Calgary grade candidate](../tools/geodata/README.md#generate-estimated-grades-to-calgary)
identifies 38 windows for review. Near 817.489 km the grade limiter moves
the estimate by 43.132 m. Treat this as a mesh and structure review lead,
not a valid pavement height. No continuous collision coverage to Calgary
is verified. Check the Cypress preview in the browser and validate cuts,
clearances and continuity before expanding runtime coverage.

The road-window mesh comparison finds native terrain 48.263 m above the
estimate near 817,496 m on `NRN_BC_14_0_ROADSEG:7c2f2443a9b94a1da83a5a376fb5c15c:168166:0`.
It also reports a reversed triangle in the 0.291 m between the artificial
window start at 24,750 m and its first original station. Rebuild older
meshes with the joined-edge compiler before using them. Neither window
provides collision or deck clearance evidence. The [follow-up canyon check](../evidence/recovery-20261207/next-bridge-and-canyon-sources.json)
found the height disagreement before the ellipsoid transformation and
no covering point cloud in the two checked indexes. The BC road inventory
provides a nearby divided Highway 1 alignment, not a grade or confirmed
carriageway match.

The [batch mesh audit](../tools/geodata/README.md#audit-all-calgary-mesh-windows)
adds route-wide findings. The largest terrain difference is 134.469 m
above the estimated road at 195,954.786 m, within a mapped tunnel span.
That comparison does not establish the tunnel floor. Review the approach
and portals with separate structure geometry. The
[rebuild with joined edges](../evidence/recovery-20261207/calgary-joined-road-edges.json)
reports no folded triangles across the 561 batch windows. Road edges
still join within 2 mm, but the rebuild does not resolve terrain or
structure blockers.

The [terrain repair worklist](../evidence/recovery-20261207/calgary-road-repair-worklist.json)
keeps the km 196 tunnel out of the shallow-cut queue. The next exposed
road passes a [headless check to 10,948 m](../evidence/recovery-20261207/calgary-cypress-bridge-east-terrain.json).
The longer fixture requires a cut deeper than 1.5 m near 10,986 m
and is blocked. The second mapped bridge and browser drives remain
unverified.

The [exposed-road refit](../evidence/recovery-20261207/cypress-second-bridge-approach.json)
passes the bounded cut check on a separate window, but some of the
fitted verge has native terrain more than 4 m below it. It needs an
embankment and opening join check. At the second bridge, the centre-band
LiDAR median is 1.142 m above the estimated deck in the first interior
bin; the compiler rejects the fit at its unchanged 0.5 m comparison
limit. The difference does not identify which estimate represents the
complete deck. Nothing was added to the game.

An [independent surface comparison](../evidence/recovery-20261207/cypress-second-hrdem-deck.json)
now matches the class 1 return layer within 0.045 m over all 16 deck
bins. This resolves the disagreement with the smoothed profile, not
the deck clearance. The [full-width ground audit](../evidence/recovery-20261207/cypress-second-hrdem-ground.json)
finds pavement clearance below 0.05 m at the east end and a verge
intersection at the west end. The west approach verge still sits
up to 3.770 m above bare earth near the abutment. Do not treat the
crossfall fit as embankment or underside evidence.

The [second-bridge fixture](../evidence/recovery-20261207/cypress-second-bridge-fixture.json)
resolves those surface intersections for the isolated geometry. The
reconstructed west verge still sits up to 3.511 m above the ground
near the abutment. Neither the estimated verge nor successful wheel
contact proves structural support. SwiftShader paused before the seam
and the GTX 745 timed out before scene readiness. Browser save/reload
and a continuous opening extension remain unverified.

The [second-bridge cap audit](../evidence/recovery-20261207/cypress-second-bridge-cap.json)
finds 0.205 m gaps at the pavement and shoulder edges at km 11.300.
A bounded transition closes those edge gaps, but fails clearance on
the unchanged terrain. The worst shortfalls against the 0.05 m
margin are 0.125 m at pavement and 0.315 m at the shoulder.
The audit did not package that trial.

The [separate east-cap rebuild](../evidence/recovery-20261207/cypress-second-bridge-east-rebuild.json)
clears that overlap, but the west approach verge still sits up to
3.511 m above the rebuilt ground. The first package failed to load
because its route manifest named the earlier fixture (CAP-001, P1).
The compiler now takes the ID from the exported route, and both
headless drives passed. Browser driving remains blocked: SwiftShader
paused 3.27 m after departure, and the GTX 745 timed out after its
first draw. Neither browser reached the cap or tested save/reload.

The [section audit east of the bridge](../evidence/recovery-20261207/cypress-east-section-ground-audit.json)
checks 11,300–12,820 m against the 30 m native ground mesh. It finds a
1.802 m cut at the verge near km 11.91 and a 2.657 m gap beneath the
pavement near km 12.82. The pavement alone exceeds the cut limit
near km 11.91 after adding the required margin, so a verge-only
change will not clear this window. The
[1 m ground comparison](../evidence/recovery-20261207/cypress-east-1m-ground-comparison.json)
finds a larger cut in the first 60 m test window and a much smaller
pavement gap in the second. Check road-height observations before
shaping grade and support, and do not apply these local findings to
the rest of the window.

The [centreline height comparison](../evidence/recovery-20261207/cypress-east-centreline-heights.json)
confirms a large disagreement with the old grade in the western
window, but does not identify pavement. The DSM is 0.751 m higher than
the LiDAR median at 11,910 m. The existing fit rejects the western
correction. A bounded fit in the eastern window passes the full-width
cut check against 1 m ground; support, adjacent seams, and driving
remain unverified. No runtime road changed.

The [orthophoto and second flight](../evidence/recovery-20261207/cypress-east-lateral-heights.json)
reduce uncertainty about the sampled carriageway and its grade near
km 11.9. They do not explain the visible-surface spike or show why the
bare-earth raster sits metres below the outer paved edge. Model and
test the road's lateral support rather than filling that gap from a
centreline median. The fit remains blocked.

The [three-tile handoff](../evidence/recovery-20261207/calgary-cypress-tile-handoff.json)
proves headless tile turnover on the same road, not a new stretch of
coverage. Live campaign demand must also keep collision under physical
rivals and traffic. The coordinator accepts explicit occupied intervals,
but the game does not calculate them from moving actors yet. The browser
pilot still uses fixed coverage.

The [Cypress-to-bridge pavement comparison](../evidence/recovery-20261207/cypress-to-bridge-road-edges.json)
still fails the 2 mm edge check after a diagnostic height-datum
conversion. Rebuild the join instead of attaching the two packages.
The longer bridge fixture crosses 10,240 m on one rebuilt surface,
but there is still no connection to the earlier preview.
The [westward extension](../evidence/recovery-20261207/cypress-west-approach.json)
crosses both the old endpoint and the bridge split in Rapier. Another
400 m west would encounter a 1.637 m verge cut near 9,670 m, which the
compiler rejects. Neither fixture adds coverage to the default game.
The loader now checks that both caps of each pilot pavement and verge
strip are attached to mesh triangles. Matching coordinate metadata alone
is not sufficient. This does not check the terrain boundary or establish
that the surface spans its declared route interval. The loader also
binds the pilot manifest to the route checksum as well as the terrain
checksum and coverage length.
On [clean `1290600`](../evidence/recovery-20261207/cypress-bridge-approach-browser.json),
both browser runs blocked a missing adjacent tile. SwiftShader paused
at 3.53 m of local progress after a 255.2 ms gap. The GTX 745 installed
both tiles and submitted its first draw, then timed out before reporting
scene readiness. Neither reached the seam or saved and reloaded.
The [later GTX pass](../evidence/recovery-20261207/cypress-actor-pins.json)
does not resolve the intermittent startup failure. The capture still
shows provisional double-yellow markings on the eastbound roadway and
simplified roadside terrain; it is not visual acceptance.
The [loader-integrity retest](../evidence/recovery-20261207/cypress-pilot-integrity-browser.json)
reproduced both failures on the same 760 m approach fixture.
The [native terrain join](../tools/geodata/README.md#rebuild-and-drive-the-native-terrain-join)
is an opt-in rebuild, not a join to the default opening. It uses the
legacy reconstructed terrain at its west end; replacing the existing
opening terrain wholesale with native MRDEM would put terrain above
parts of the road. Keep that reconstruction until the full opening can
be rebuilt and tested.
On the [native join candidate](../evidence/recovery-20261207/cypress-native-terrain-join.json),
the GTX 745 passed the seam and save/reload checks, but SwiftShader
paused at 2.90 m after a 265.8 ms presentation gap. The hardware capture
still shows the provisional markings and the opening chapter label on
the isolated drive. No browser, geographic or visual gate is closed.
On the [full opening build](../evidence/recovery-20261207/cypress-native-opening.json),
SwiftShader completed departure and reached the reload check without a
stall, but the compared saved and loaded positions differed by 2.674 m
against a less-than-2 m limit. The GTX 745 passed the same check. Measure
the restored pose before resumed driving to distinguish restore drift
from movement between the restore and assertion. The
[trace review and retest](../evidence/recovery-20261207/cypress-opening-restore-boundary.json)
show that the old assertion ran after 65 live ticks and 2.649 m of
odometer travel. The player car and nearest rival took matching damage,
consistent with contact after resume. The trace cannot verify the
initial pose or the identity of the other collider. With those readings
now instrumented, the GTX restored exactly; SwiftShader paused on a
255.9 ms presentation gap at 17.11 m and never reached reload.

The [pinned save replay](../evidence/recovery-20261207/cypress-saved-impact.json)
measured zero position change before physics on both renderers.
Both then recorded the same impact with Mara Vale three ticks after
resume. A separate 284.8 ms SwiftShader stall stopped one replay.
This explains the old position comparison; it does not establish
whether resuming without reloading produces the same collision.

The same evidence records source-aligned returns at the next bridge
east of Cypress, from 10,301.751 m to 10,339.371 m. The observed layer
agrees with the estimated exposed deck. The [headless bridge drive](../evidence/recovery-20261207/calgary-cypress-bridge-drive.json)
reproduces wheel contact loss near the west abutment and repairs it with
a LiDAR-guided grade. An [isolated fixture](../evidence/recovery-20261207/calgary-cypress-bridge-fixture.json)
cuts terrain at the exposed approaches only and checks the full road
and verge for overlap. The browser loads both tiles, but neither renderer
completes the drive. Clearance and abutment geometry remain unverified.

The [version-2 structure scan](../evidence/recovery-20261207/calgary-structure-overlaps.json)
also flags exact coincident spans and leaves separate road records in the
worklist even if they share an NRN identifier. It found no spans in this
pinned build. The [first Calgary contact sample](../evidence/recovery-20261207/calgary-connector-structure-returns.json)
found no ground-class returns in its 2 m bin and did not establish the
cloud's vertical datum. Obtain independent pavement and clearance
measurements before using this window for road or collision geometry.

The [CanElevation acquisition plan](../evidence/recovery-20261207/can-elevation-acquisition.json)
leaves 671.269 km of the Calgary candidate outside its selected footprints.
Other catalogues may cover part of that distance. At Cypress Bowl, an
indexed footprint spans the crossing, but the points still do not show
the pavement beneath the deck.

The [survey worklist](../evidence/recovery-20261207/calgary-structure-survey-plan.json)
identifies the cloud footprints and gaps for each group of structure contacts.
Start with the blocked Cypress span and seek a ground-level pavement survey.
Another overhead image can help with visible lane edges, not under-deck height.

The [provincial index scan](../evidence/recovery-20261207/lidarbc-gap-scan.json)
identifies a second, older Cypress footprint. Its source metadata has a
different reuse notice from the portal's open-data notice. Leave this cloud
out of the compiler until GeoBC confirms its reuse terms. The 2025 cloud
remains the only provincial Cypress observation used here.

The [2022 Metro Vancouver scan](../evidence/recovery-20261207/cypress-metro-vancouver-2022.json)
adds an independent check. It contains three ground-class returns in the
centre band between 8,264 and 8,272 m, but none between 8,266 and 8,270 m.
This does not establish continuous lower pavement. The next source must
provide under-deck pavement elevations tied to a known datum.

The municipal crossing check found a separate NRN bridge at Cypress Bowl
Road near Ottawa-v2 chainage 8,267.8 m. The new LiDAR window has DSM returns
up to 8.57 m above DTM along the highway centreline there. The lower road
height and deck clearance remain unverified. Reconcile the two alignments
and heights independently before extending collision past the current end.
See the [sample and source IDs](../evidence/recovery-20261207/opening-seam-elevation.json).
The [BC inventory and district notice](../evidence/recovery-20261207/cypress-bowl-bmis-02558.json)
confirm which road is above the other. Neither supplies the pavement height
or clearance. Do not use the high return as the highway elevation.
The newer [point cloud](../assets/geodata/cypress-bowl-lidar-2025.json)
finds a 0.97 m discrepancy at the existing route end and no ground-class
returns in the six-metre centreline band from 8,264 to 8,272 m. These are
separate compiler blockers. Reconcile the excerpt against the visible
approach before generating the next tile; resolve the covered span and
carriageway heights before extending through the bridge.
The [older federal cloud](../evidence/recovery-20261207/cypress-nrcan-64049.json)
also has no ground-class returns from 8,264 to 8,270 m. Its unknown
vertical datum prevents an absolute comparison with the 2025 cloud.
The covered floor and clearance still need independently located
pavement and structure measurements.

The [provincial inventory check](../evidence/recovery-20261207/cypress-lane-surface-inventory.json)
finds two eastbound lanes and hot-mix asphalt at the sampled stations.
This records lane count and historical material, not the current pavement
width, surface heights or clearance. The bridge and excerpt-join height
blockers remain open.

The [join audit](../evidence/recovery-20261207/cypress-join-audit.json)
finds that the old profile deviates from the original ground samples
near its endpoint, not from a change in the newer survey returns. Use the
measured overlap to test a versioned transition west of that divergence.
Keep both shoulder edges separate from the centre fit: the right-side
returns near 8,077 m do not follow that plane. The wider scan still
lacks ground returns across the expected carriageway at the centre
of the covered span. Do not fit or fill the gap with a raster.

## TCR-004: Civilian actor acceptance on verified road and town networks is incomplete

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Follow campaign.traffic.agents from stepTraffic to renderer and PhysicsWorld.

Expected: Traffic must be visible, correctly directed, collidable and causally integrated with the player.

Original finding: Traffic scalar state advanced without civilian rigid bodies.

Current state: `WorldActorManager` now integrates nearby civilians with physics
and rendering. The release still needs verified lane directions and junctions,
plus browser tests of traffic, collision and save recovery on the expanded route.

## TCR-005: Fictional pursuit actor acceptance on the release route is incomplete

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Trace requestedGroundUnits/helicopterRequested and runtime nearbyPursuers.

Expected: Fictional ground units/helicopter must exist, animate and cause fair capture/reset/finish transitions.

Original finding: Runtime supplied neither scene actors nor physical capture
presence.

Current state: The excerpt integrates fictional ground units and an animated
helicopter. Encounter fairness, capture, reset and finish still need browser
evidence on the complete first-release route.

Round 4 (headless only, no browser): the opt-in `tests/live-actors.test.ts` run on
the streamed Hope route has a patrol see the player pass at 170 km/h near km 64.8,
respond, close from behind and hold 39 to 103 m back for 45 s at 168 km/h, then
stop behind the player on the shoulder; the run ends as caught with no contact.
A responding unit follows about 0.8 s back and never faster than it could stop
if the player braked hard; a unit ahead blocks the lane only when another unit
is on the player's tail; driving on with a unit close behind keeps raising heat.
Being caught still ends the run with a checkpoint restore (no ticket-and-continue
outcome). A supercar faster than the units' 230 to 245 km/h still outruns them.

## TCR-006: Fictional controlled aircraft finale is unavailable

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect runtime RouteMetadata and finale trigger/render callers.

Expected: In the later Calgary campaign, enter the fictional boarding bay, then see the aircraft sequence and results. Failure, skip, and reload must work in the game.

Actual: The stricter campaign gate and a fictional aircraft model pass isolated tests. No runtime world supplies a verified Calgary bay, and the browser stops at the development coverage limit.

The [development checkpoint](../evidence/recovery-20261207/stream-surfaces-1b71830.json)
also tests that the car must be stationary in the bay for 0.5 simulation
seconds, with all wheels grounded. Pause, loss of contact and reload reset
that interval. This is a synthetic test, not an in-game boarding result.

The [excerpt buffer fix](../evidence/recovery-20261207/excerpt-stop-296fa19.json)
keeps the safety stop for incomplete routes without applying it to a complete
route. This removes one blocker in the runtime. It does not add a verified
Calgary bay or exercise the boarding sequence in the browser.

Required next action: Bind a fictional driveable approach, boarding bay and aircraft to the verified Calgary package. Connect physics telemetry, the cinematic and results to the browser lifecycle and test it after continuous traversal.

## TCR-007: Chromium frame shows terrain occluding the car and scene

Now: fixed. The ground is one surface that ends at the pavement (`tests/ground-surface.test.ts`).

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Open actual CI menu frame 01-menu.jpg from a514370 and compare spawn road/collision/terrain.

Expected: Player car and road must be visibly coherent with terrain; no geometry occlusion, intersection or unfinished scenery.

Actual: Independent audit inspection of the 1440x900 Low/WebGL2 screenshot shows green terrain occupying the scene and car body hidden below it; no complete drivable scene is visible.

Required next action: Repair terrain/road/car/camera geometry and inspect new actual frames and motion from the corrected exact build. Other art criteria remain open.

2026-12-07 follow-up on clean `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`: independent inspection of the actual Low-menu capture shows the car opaque and above the road. Finished visuals still fail: blocky body/glazing, strongly banded or grooved asphalt, parallel bands across hills and a large bright gray shoulder. The driving capture shows the safety-pause dialog. This scoped historical inspection closes no issue or criterion. Evidence: `evidence/ci-67ff426/inspection-or-audit.json`.

## TCR-008: Representative GPU performance and two-hour soak are unverified

**P1 / BLOCKED** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Review available hardware evidence and production benchmark reports.

Expected: Declared desktop hardware must meet measured targets with stable pacing, bounded memory and at least two hours of soak.

Actual: Available microbenchmarks are synthetic Node physics; CI uses software SwiftShader. No declared representative GPU or two-hour browser soak evidence exists.

Required next action: Run opt-in benchmarks and two-hour soak on declared supported physical hardware; preserve raw timings, settings, environment and exact build.

## TCR-009: Ten complete road-legality and production-reference dossiers are not verified

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Read source reference fields in src/vehicles/definitions.ts and VEHICLE-CALIBRATION.md.

Expected: Each of at least ten references must identify commercially offered road trim, jurisdiction/date/configuration/limiter and evidence.

Actual: Ten fictional archetypes and manufacturer links exist; several legality research fields explicitly remain unverified.

Required next action: Complete primary-source legality/availability/configuration dossiers without converting claims into measured records.

## TCR-010: All-car comparable physical calibration and damage-art acceptance are incomplete

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Compare calibration artifact, physical fixtures and vehicle art requirements.

Expected: Per-car force/handling calibration must use comparable targets; finished art and real damage effects need inspected footage.

Actual: Synthetic longitudinal tests and actual Rapier fixtures cover subsets. Full per-car 3D calibration, production collisions and damage-art inspections remain absent.

Fresh recovery observation (2026-12-08): 116 scoped checks pass for the recovered rolling/work and tangent-basis repairs, but a complete wheel-reaction check remains wrong: chassis-up suspension support adds ground-tangent force, reaching 1.61667 times the actual surface-normal friction limit in one compound-tilt fixture. The tyre-only guarantee is not complete contact acceptance. Four lost reference-integrity tests are excluded. See [the independent recovery audit](../evidence/VEHICLE-INDEPENDENT-RECOVERY-AUDIT.md). No status or release criterion is closed.

Follow-up scoped repair (2026-12-08): the complete wheel reaction now uses a physically consistent normal projection and passes 130 unique checks, including the ten previously failing contact/work cases. All ten actual Rapier acceleration and packaged-road runs remain stable. No definition/tolerance retune was made. See [the complete wheel-reaction audit](../evidence/VEHICLE-TOTAL-REACTION-AUDIT.md). TCR-010 and every mandatory release gate remain open.

Keyboard steering (2026-12-13, round 6): held-key steering at speed, the stability assist and slide recovery were measured headless and changed ([STEERING-FEEL.md](STEERING-FEEL.md)). Still open: no person has driven it in a real browser; the stability assist applies a modelled yaw moment and does not also slow the car as single-wheel braking would; only dry grip was measured; at 280 km/h the harness's simple keyboard player overshoots a lane change by about 1 m. 21 Dec 2026: held-key and gamepad steering replaced by grip-share steering with caster self-steer ([STEERING-FEEL.md](STEERING-FEEL.md)); measured headless only, not yet driven by a person.

Required next action: Calibrate declared stock configurations and inspect all ten cars, cockpit, wheels and damage on actual production scenes.

## TCR-011: Complete dynamic spatial audio and recorded audio acceptance are missing

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect GameAudio node graph and available media evidence.

Expected: Distinct vehicle sound, nearby spatial sources, cabin/tunnel/weather/impact acoustics and optional original music must be audible and lifecycle-safe.

Actual: Original procedural synthesis exists, but voices mix centrally without nearby traffic/opponent spatialization; no actual audio audition/long-session evidence is recorded.

Required next action: Complete missing sound sources/acoustics and record/listen to exact-build audio across propulsion, weather, pursuit, pause/reload and music-off flows.

## TCR-012: Required living landscape content is absent

Now: trains, animals, rivers, lakes, farms, towns and seasons are in (`docs/SURROUNDINGS.md`).

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect buildWorld returned scene content and animation update.

Expected: Moving trains, plausible wildlife, flowing rivers, regional vegetation/architecture and seasonal variants must exist across all regions.

Actual: Coastal water and vegetation are present; train, wildlife, river systems and regional buildings are absent from production scene.

Required next action: Author source-supported or documented reconstructed content with habitat/rail/water alignment, animation, deterministic budgets and inspection.

## TCR-013: Animated energy-service encounter lacks complete production acceptance

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect service partner presence and support renderer update, then exercise mobile and stationary EV/petrol flows.

Expected: A finished support vehicle must animate a coherent fictional encounter with actual compatible resource transfer, cancellation and recovery.

Actual: Resource state machines exist; support is a primitive visual follower and partner presence is assumed for mobile mode rather than verified from a simulated actor.

Required next action: Integrate finished support actor and encounter contact checks; test visible interaction, full/empty/cancel and restore for both powertrain types.

21 December 2026 update: the mobile encounter now uses a simulated truck actor (`src/vehicles/service.ts`, `src/app/support-truck.ts`) whose distance and relative speed decide the link, drawn as a finished tanker or charging truck with a boom, hose and transfer glow (`src/render/support-truck.ts`); full, cancel, lost link, timeout and save validation are tested for fuel and electric (`tests/support-truck.test.ts`, opt-in `tests/live-service.test.ts`). Still open: GPU browser footage of the mobile and stationary encounters and a browser save/reload during an active transfer.

## TCR-014: Replay does not reconstruct the complete recorded scene

Now: replays hold rivals, traffic, police, the truck, weather and roadside scenes, and can be saved and opened as files. `tests/chase-matrix.test.ts` plays back a chase with twelve police cars.

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect ReplayFrame schema and TransCanadaGame recorder/renderReplay.

Expected: Replay must reconstruct vehicles, weather/time and sufficient scene events without modifying live race; photo output must be verified.

Actual: Player/rivals and weather are recorded, but traffic/pursuit/service state is not; playback reuses live service/campaign data, and replay import is not exposed through UI.

Required next action: Record complete bounded versioned scene state, provide playback/version handling, verify exported replay/photo and prove authoritative state invariance.

## TCR-015: Regional story and director are not integrated over the full production route

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Trace routeMetadata.chapters and regional selectors from app initialization.

Expected: All twelve source-anchored chapters and varied fair regional events must play during continuous uncompressed travel.

Actual: Original chapter dialogue and deterministic director tests exist; runtime metadata uses one coastal region and no national chapter boundaries.

Required next action: Bind audited national chapters to route, complete cinematic presentation and play/skip/reload each chapter and finale on actual production geometry.

## TCR-016: Production Chromium driving test can pause before movement

On [clean `67fdc4c`](../evidence/recovery-20261207/cypress-handoff-clean-browser.json),
SwiftShader passed startup and the paused render diagnostic. Free drive
paused at 22.76 m after a 259.0 ms presentation-age gap, and the race paused
at 4.09 m after a 266.6 ms animation-frame gap. Neither case completed
its save/reload checks. The moving handoff was not active in either test.

On the [Cypress texture-predecode trial](../evidence/recovery-20261207/cypress-brdf-trial-e078bbc.json),
SwiftShader reached readiness and drove 0.24 m with four grounded wheels.
The safety pause fired after a 253 ms presentation gap, before the seam.
The renderer trial did not fix this defect.

On [clean `4d5bffc`](../evidence/recovery-20261207/cypress-inventory-4d5bffc.json),
the SwiftShader race passed. Free drive stopped at 5.89 m after a 253.3 ms
presentation gap. The game had advanced 1.608 s; this was not a startup
failure. The 250 ms safety cutoff is unchanged.

On the [complete-route length build](../evidence/recovery-20261207/calgary-complete-length.json),
SwiftShader paused in free drive at 0.36 m and in the race at 22.83 m, after
261.3 ms and 256.6 ms without a presentation frame. Neither case reached
its save and reload checks. The 250 ms cutoff is unchanged.

On [clean `296fa19`](../evidence/recovery-20261207/excerpt-stop-296fa19.json),
the local SwiftShader race moved 8.04 m before the safety pause. The animation
frame interval was 266.7 ms; the recorded simulation callbacks account for
32.2 ms of wall time, not the whole gap. Free drive passed. Keep the race
failure open and distinguish it from the earlier before-movement failures.

On [clean `e8f68e3`](../evidence/recovery-20261207/startup-readiness-e8f68e3.json)
the SwiftShader race paused after four fixed steps. This time the
simulation clock reported a 251.9 ms gap; this is not a measured physics
or GPU duration. The 250 ms cutoff is unchanged.

The [two-core retest of `1b71830`](../evidence/recovery-20261207/swiftshader-constrained-1b71830.json)
reproduced this in free drive and campaign. The presentation-age gaps
were 334.0 ms and 330.1 ms, both after four fixed steps. The associated
callback wall times do not distinguish simulation work from scheduling.

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Run tests/browser/game.spec.ts second test on clean a514370 via CI run 47913811541.

Expected: Keyboard input must advance physical distance and active clock in actual production preview.

Actual: Reported vehicle distance delta is 0 rather than >1 m. Error context shows safety pause after rendering interruption; later save/replay/photo checks in that test were not reached.

Required next action: Repair rendering/startup pacing and production drive flow, then rerun unchanged observable movement and lifecycle assertions. Do not remove safety pause or manufacture movement.

2026-12-07 follow-up on clean `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`, GitHub run `47921605396`/job `146985819595`: 24 implementation-test files and 256 tests passed, as did browser bootstrap. The driving test again fails its greater-than-1-metre assertion: distance 0 m, physical steps 0, elapsed time 0 s, one safety pause. Later pause/photo/replay/save/reload assertions were not reached. The immediate interruption precedes physics; WebGL completion, browser scheduling/compositor and unmeasured update/UI work are not yet separated. Evidence: `evidence/ci-67ff426/inspection-or-audit.json`.

## TCR-017: Evidence validator and atomic traceability repair need candidate verification

**P2 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Review original validator requiring tracked lastVerifiedSha===HEAD; attempt false partial PASS and boolean waiver fixtures.

Expected: Evidence must be committable while bound to exact code/build; every atomic clause and defect closure must be verified.

Actual: Original register had 76 empty compound rows and no issues. This audit adds atomic rows, fail-closed bindings and adversarial checks; exact clean-candidate closure is still pending.

Required next action: Commit the repaired validator/register, run its adversarial fixtures on the clean candidate and bind those outputs before closing this issue.

## TCR-018: Both free-host preview behaviors are not yet demonstrated

**P1 / BLOCKED** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Review wrangler.jsonc, public headers, budget checker and local/authorized host logs.

Expected: Static Pages/Workers configurations must honor bytes/count/integrity, MIME, cache, security headers and missing-asset errors without billed services.

Actual: Static-only configuration exists; budget success alone does not establish Pages/Workers request behavior. No external deployment is authorized by this audit.

On clean `6bf17a2`, both isolated local previews served the exact build
manifest and returned a 404 for a missing tile. The Pages preview initially
served the older Workers artifact until Wrangler itself ran outside the
repository. Both emulators used a fallback compatibility date. Live
verification still depends on an authorized frozen candidate.
[Verification evidence](../evidence/recovery-20261207/codex-handoff-verification.json).

## TCR-019: Cockpit mirrors and wipers are not complete

Now: the mirrors are drawn (`docs/STATUS.md`).

**P1 / OPEN** · Observed against a514370daf2ce23ef1f1be1e55f1c60f03129a51 plus uncommitted reviewed source.

Reproduce: Inspect src/render/car.ts and GameRenderer camera/material logic against cockpit checklist.

Expected: Cockpit instruments, windshield/wipers and mirrors must function on all supported settings with real camera perspective.

Actual: `7ec16fe` renders live rear views with reflected frustum culling.
A Minimum-quality cockpit drive on the GTX 745 crossed 20.67 m without a stall,
and switched back to chase. This does not validate every mirror, preset,
cockpit, or weather-responsive wiper behavior.

Required next action: Inspect both mirrors and wipers across cars, presets,
day/night and weather, including reduced-motion controls.

## TCR-020: Renderer frame lifecycle and timing measurements require corrected-build verification

**P1 / OPEN** · Original candidate a514370daf2ce23ef1f1be1e55f1c60f03129a51; later actual-browser runs retain open timing and driving defects.

Reproduce: At a514370, inspect GameRenderer.render and the CI runtime-diagnostics render.fps field; compare the absence of engine.beginFrame/endFrame around manual Scene.render.

Expected: Manual rendering must execute the engine frame lifecycle; frame statistics must measure actual rendered intervals and WebGPU commands must submit correctly.

Actual: The old renderer omitted beginFrame/endFrame. Its CI fps=60 field is an untrusted engine default, not an observed performance measurement. Root has added a wrapped drawFrame, paused-clock warmup and rendered-interval metrics; actual corrected-build browser/device verification is pending.

Required next action: Rerun production Chromium and available WebGPU after committing the repair; verify actual movement, frame lifecycle and truthful frame statistics without disabling the stall safety pause.

The [clean `3f6e302` startup traces](../evidence/recovery-20261207/webgl-attribution-3f6e302.json)
identify `rgbdDecode` as the first pending effect in two GTX 745 timeouts.
Neither reached the GPU fence. Both SwiftShader drives started and later
hit separate presentation gaps of 252.8 ms and 251.7 ms. Test moving the
texture decode offline without changing readiness, and diagnose the
active-drive stalls independently.

2026-12-07 follow-up on clean `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`: normal engine frame lifecycle is present, but actual driving still fails. Its 950 ms rendered-interval sample includes paused warmup because the ordinary-render timestamp is not reset on resume. The reported 5,096/3,884 draw counts are cumulative; pinned Babylon resets this counter through `SceneInstrumentation`, which the tested app did not instantiate. Draw submission timing does not measure asynchronous WebGL completion. Per-draw counter/timing repair, independent completion profiling and a new exact-build browser run are required. Evidence: `evidence/ci-67ff426/inspection-or-audit.json`. Status remains OPEN.

On `7ec16fe`, SwiftShader still paused the free drive at 4.28 m and the race
before the test observed a live driving state. The stall gaps were 262.1 ms
and 266.6 ms on a separate software run. The four headed GTX 745 scenarios
passed; these are not interchangeable results. Raw reports, failed traces and
screenshots are in `artifacts/temp/recovery/renderer-7ec16fe/`.

Earlier runs of the two-tile pilot reproduced a separate post-save interruption.
Both GTX 745 and SwiftShader crossed the 32 m seam and translated the origin
with four grounded wheels. Both resumed on the second tile but hit the
unchanged 250 ms safety limit. On GTX 745 a CPU profile of the failing frame
sampled about 75 ms and 67 ms building and batching vehicles in two blocks of
the live visual update. Paused preparation alone did not cure the failure.
SwiftShader also failed before the seam on a later run, before any rival
released. These are different observations, not a single diagnosed cause.
See the [pilot builds and traces](../evidence/recovery-20261207/world-pilot-retest.json).

The bounded restore fix preserves prepared vehicle rigs until physics
promotes the corresponding actors. Both renderers then passed the
two-tile save/reload test. Clean `89df3ec` passed the four production
cases and the Minimum cockpit drive on both renderers. Keep TCR-020 open:
the WebGPU, frame statistics and representative performance matrix have
not been verified. SwiftShader's cockpit capture also shows the instrument
speed lagging the HUD at the sampled frame.

[Hosted CI](https://github.com/Sighton-GH/transcanada-race/actions/runs/48027852442)
on clean `89df3ec` recorded safety gaps of 262.3 ms in free drive and
251.5 ms in the race grid before any rivals were released. Neither error
occurred on reload. The race test reports a hidden HUD after the pause,
not a separate standings defect. The report does not identify the cause
of either gap. See [build and diagnostic hashes](../evidence/recovery-20261207/world-pilot-retest.json).

A [two-core local SwiftShader run](../evidence/recovery-20261207/swiftshader-two-core.json)
reproduced both pauses on the original build. A separately instrumented
race paused after a 441.4 ms gap, with a 417.6 ms simulation callback
sampling mostly in Rapier's step. That wall-clock trace includes scheduling
and does not establish the cause on GitHub. Neither cheaper Minimum
rendering nor a disposable Rapier priming pass fixed both driving cases.
Both trials were removed. Keep the thresholds and readiness unchanged;
measure the remaining physics/collision and compositor costs separately.

The [new pause diagnostics](../evidence/recovery-20261207/chainage-and-stall-context.json)
record which check fired, the preceding frame and simulation callback
timings, and the WebGL submission queue before the pause. The normal
local instrumented runs did not stall. The [two-core reproduction](../evidence/recovery-20261207/stall-context-two-core.json)
now identifies the rAF wall-clock freshness check as the trigger. The
preceding simulation callback accounts for most of the measured time.
Separate the first physics step from agent logic and thread scheduling
before changing runtime behavior. Fence-completion samples include
browser scheduling; they are not GPU execution times.

## TCR-021: Physical NVIDIA Chromium can fail to complete production warmup

The [first Calgary live handoff run](../evidence/recovery-20261207/calgary-live-handoff-first.json)
timed out before the eastbound drive on the GTX 745. It installed the
first tile and returned from the first draw but did not reach scene or
fence readiness. The failing check saw `rgbdDecode` first, then the
sky effect. These observations do not establish which part of startup
caused the timeout.

The [startup-only probe](../evidence/recovery-20261207/cypress-shader-startup-pair.json)
reproduced the first-draw-to-readiness timeout on the unchanged second
bridge build. Babylon's engine check stops at the first unready
effect: `rgbdDecode` was first at 3.26 s after navigation and the sky
was first at 9.86 s. Two launches with the parallel shader extension
hidden reached the menu, as did the second native launch. This
comparison does not rule out shader cache or launch order, identify a
single faulty shader, or justify changing normal WebGL startup.

The [Cypress texture-predecode trial](../evidence/recovery-20261207/cypress-brdf-trial-e078bbc.json)
removed the BRDF shader pass from the supported WebGL 2 path. The GTX 745
reached readiness and passed the seam, origin shift and save/reload test
on that build. One pass does not establish the cause of the timeout or
reliable startup. The patch is not integrated.

On [clean `4d5bffc`](../evidence/recovery-20261207/cypress-inventory-4d5bffc.json),
the diagnostic test timed out even though all three other standard GTX
cases passed. The first pending effect was a postprocess without a mesh
owner. Later checks found pending effects for water, service props and
the player car. The wait never reached the GPU fence. The sequence does
not establish one cause for the timeout.

The [complete-route length build](../evidence/recovery-20261207/calgary-complete-length.json)
passed both GTX driving cases but missed readiness in the two other cases.
The last pending effect was the sky in one run and asphalt in the other.
Both had zero pending data items. Code and traces do not establish a single
cause for the long wait.

On [clean `296fa19`](../evidence/recovery-20261207/excerpt-stop-296fa19.json),
two of four default GTX cases timed out before the ready flag. Both
driving cases passed. The loading label on the failed build does not
distinguish physics startup from renderer warmup.

The next [diagnostic build](../evidence/recovery-20261207/startup-readiness-e8f68e3.json)
passed all four default GTX cases. It did not reproduce the timeout in
those cases, so there is still no failing-resource diagnosis.

In the opt-in tile-frame build on `1c362c2`, the GTX 745 received both tiles
but did not reach ready diagnostics within 30 seconds. The same artifact
passed a separate retry, and all four default cases passed locally. The
[new evidence](../evidence/recovery-20261207/tile-frames-1c362c2.json)
does not isolate the time spent waiting or establish that this was the
original GPU fence failure. Keep both results and TCR-021 open.

The [instrumented `3494cbc` pilot](../evidence/recovery-20261207/pilot-startup-3494cbc.json)
reproduced the startup symptom on GTX 745. Both tiles installed by
6.78 s after navigation; the first draw returned at 6.86 s.
`scene.whenReadyAsync(true)` did not resolve before the readiness check
expired. The GPU fence and actor preparation had not started. This
isolates the phase, not which Babylon resource was pending.

The [flush trial](../evidence/recovery-20261207/pilot-flush-69a906f.json)
passed once on GTX 745, but the reload still waited 15.12 s for scene
readiness after the first draw. SwiftShader reached the menu and then hit
the TCR-016 safety pause before the car moved. The flush was not retained.
On [clean `5d7c782`](../evidence/recovery-20261207/groundwork-5d7c782.json),
the opt-in GTX run completed scene readiness 15.06 s after its first draw.
It crossed the seam but did not travel far enough for the save/reload check.
The default GTX drive and reload passed. Neither run certifies reliable startup.

Clean `27f5b5c` again stopped after the first draw and before scene
readiness. The [instrumented follow-up](../evidence/recovery-20261207/chainage-and-stall-context.json)
passed, but still spent 14.09 s between first draw and scene readiness
on the GTX 745. No readiness code changed and the pending resource
remains unidentified.

**P1 / OPEN** · Observed against clean `8451d116b494670380fac331b9bc42816340a442`, build `56c904d446f119caa49c874b7aaaca36bc188cef65886f60336408679d1419f5`.

Reproduce: On the GTX 745 host, build the exact source and run `DISPLAY=:0 TCR_CHROMIUM_GPU=1 TCR_PREVIEW_PORT=4187 npx playwright test --project=chromium` with headed sandboxed Chromium 143. Full host and browser details are in [before evidence](../evidence/recovery-20261207/before.json).

Expected: The actual menu becomes ready and the driving, photo, replay and save cases run without an error.

Actual: All three standard cases timed out while waiting for diagnostics before menu readiness. A separate physical-GPU instrumented reproduction measured 159 draw calls, then polled an unsignaled warmup fence until the 10 s error. A different instrumented run did reach the menu, but that single result does not establish reliable readiness; visual review of that menu found a visibly false interior white divider at the two-lane 9.2 m spawn. Headed GTX acceleration was real, but neither the acceleration context nor the one menu-reaching run is performance acceptance. No final cause is certified.

Required next action: Repair and verify paused warmup on the physical device without accepting an unsignaled fence or weakening driving assertions. Repeat all standard cases, including cold boot, on the exact candidate before considering closure.

Clean `89df3ec` reached the menu and passed all four headed GTX 745
production checks, including paused GPU completion. The older failure
remains on record. Cold boot and soak tests on a frozen release candidate
are still pending. Evidence: [issue register](issues.json),
[before](../evidence/recovery-20261207/before.json) and
[retest](../evidence/recovery-20261207/world-pilot-retest.json). Status remains OPEN.

## TCR-022: Live replay recording stops the Cypress opening drive

Reproduce: Start the isolated 10.960 km build in SwiftShader Chromium
and run the continuous free-drive test from Horseshoe Bay. Use the
[recorded build and campaign seed](../evidence/recovery-20261207/cypress-opening-continuous-swift.json)
to diagnose the runtime error.

Expected: The keyboard drive continues unless the simulation reaches a
legitimate recovery or end condition. Replay captures the actual scene.

Actual: The game stopped at km 1.814 with `Invalid replay velocity`
and an unrelated road-unavailable message. All four player wheels were
grounded; the clock recorded no stall. A repeat with the same traffic
seed stopped at km 1.544. Its snapshot shows a destroyed estate car
falling at a world speed of 350.732 m/s, past the 350 m/s replay limit.
It was more than 7 km below the world origin. This identifies the
repeated replay error, not the cause of the car's original crash.

Required next action: Retire actors that fall below all installed
collision, without removing disabled vehicles still in the world.
Keep replay-file validation unchanged and verify the continuous drive
and near-end restore.

The [seeded retest](../evidence/recovery-20261207/cypress-opening-traffic-fix.json)
observed two lost-traffic retirements during the 10.960 km opening.
Live recording continued through all four checked crossings and up
to km 10.928 without the replay exception. TCR-023 stopped the run
before the required save and reload.

## TCR-023: Traffic queue blocks the Cypress opening stop

The [seeded Cypress retest](../evidence/recovery-20261207/cypress-opening-traffic-fix.json)
uses normal keyboard input on the isolated opening and campaign seed
`22135026`. At the 25-minute driving deadline the car was grounded
with the clock running, but had reached only 10,927.590 m against the
10,933 m requirement. A stopped sedan was 4.394 m ahead by chainage.
The snapshot also contains a queue near the end of the installed
road and a disabled truck. The evidence shows where the queue blocked
the keyboard drive. It does not establish which vehicle formed it or
whether the other lane was clear throughout the run.

The separate three-tile Cypress handoff drives through this area in
Rapier with no traffic. The original keyboard scenario remains open.

Use the attached snapshot to reproduce the stopped queue and compare
agent behavior approaching the endpoint. Verify the original drive
and near-end reload after addressing the cause. Keep the road's
cutoff, collision checks and save-point assertion.

## TCR-024: Eastbound Cypress tile handoff hits the browser safety pause

Run the [joined Cypress Chromium verifier](../tools/geodata/README.md#drive-the-joined-cypress-opening).
The clean `ca3f05d` SwiftShader build installed the east tile, then the
250 ms safety guard paused the drive at km 10.903 after a 412.3 ms
presentation gap. A prior run paused at the same station after a 393.7 ms
gap. Both westbound and missing-tile tests passed. The eastbound
save/reload assertion still needs a successful crossing.
[Both browser runs](../evidence/recovery-20261207/cypress-opening-handoff-hope-recovery.json).

Two local scheduling trials also paused before the adjacent tile request.
Their renderer changes remain in the local comparison archive. Profile
the first simulation callbacks after resume alongside frame presentation
and keep the 250 ms guard intact.

A detached Rapier warmup trial reduced the first live solver callback
from 173–181 ms to 52–54 ms and passed four ordinary Chromium cases.
A separate profiled campaign run still paused during a later GPU raster
stall. The clean `3861172` default run passed three cases, including
free-drive reload. A 252.4 ms presentation gap paused the 16-car grid
at 1.058 simulated seconds. A local grid-only retry paused at 0.642 s
after a 257.9 ms gap. The default suite passed all four browser cases
on hosted `2bef7a7`. Local grid reliability and the Cypress eastbound
handoff with save/reload remain open.
[Solver startup evidence](../evidence/recovery-20261207/hope-measured-anchor-rapier.json).

Exact `4ccb6ff` passed five default Chromium cases locally. The hosted
run paused free drive after a 254.8 ms presentation gap and the race grid
after a 253.8 ms gap. The clean local `8b8e357` run also failed those
two cases, with gaps of 414.5 ms and 263.6 ms. Hosted `8b8e357` passed
free drive and paused the grid after a 253.1 ms gap. The compact menu
test passed in both environments.
[Exact build and browser evidence](../evidence/recovery-20261207/hope-tile-local-coordinates.json).

Seeded Hope embankment tests passed the km 11.574 stop on exact
`6fb864f` and the km 11.890 stop on exact `7dae189`. The second run
drove from km 11.871 with four wheels grounded, zero impacts and zero
presentation stalls. It exercised the final installed tile. The
eastbound Cypress crossing and the continuous browser drive remain open.
[Exact seeded build and drive](../evidence/recovery-20261207/hope-breakline-continuation.json).

The isolated km 12.977 bridge handoff passed both directions in Rapier.
On clean `b630a88`, Chromium passed the missing-tile stop and opt-in
guard. The directional attempts paused near the start after 316.6 ms
and 253.1 ms presentation gaps. Both directions passed on a clean
retry of the same build. The same source passed the isolated km 75
and 100 checkpoint saves and restores. Its default suite had
three passes and two failures in free drive and the race grid. Keep
the full-route browser and safety-pause issues open.
[Exact builds and browser runs](../evidence/recovery-20261207/hope-parallel-corridor.json).

The km 12.826 build initially stopped before startup because the renderer
generated an unused wide shoulder at km 12.097. Commit `844a0e9` uses
the installed shoulder directly in streamed mode. The clean Chromium
run then reached the km 12.818 development stop with no stalls or
impacts. The default Chromium suite had 3 passes and 2 failures.
[Folded strip reproduction and exact retest](../evidence/recovery-20261207/hope-bridge-west-approach.json).

The default Hope build showed a 254.1 ms simulation callback gap
just beyond km 125. Tile 57 mesh preparation took 110.4 ms, with about
108 ms of installation work immediately after it. The isolated retry
passed. The follow-up build yields between those phases and passes all
six seeded checkpoint crossings, saves and restores on GTX 745 Chromium.
Check repeated handoffs during a real-time drive with the live race field.
[Exact timing and checkpoint results](../evidence/recovery-20261207/hope-six-checkpoint-browser.json).

Fresh race checks on the Hope build observed two compact-viewport
launch pauses after 300.0 ms and 267.8 ms gaps, before traffic or tile
handoff. A desktop attempt with revised test steering then paused after
266.7 ms at m 359.656 with zero impacts. Profile the launch transition
and the active-field frame gap as distinct reproductions.
The rival fix build still paused in two fresh desktop runs. Its broader
Chromium suite passed 10 cases and paused in three. At km 125 the tile
mesh took 159.1 ms and installation took 121.1 ms, with a 3.1 ms task
gap between phases. The driving clock observed a 325.5 ms gap. Test a
presentation boundary between mesh preparation and installation while
the current footprint remains pinned. The km 150 restore paused before
keyboard input and the seeded finish paused after a 251.8 ms gap.
The finish passed on the same-build repeat with 28.10 m of paved
reserve. Km 125 and km 150 still paused on that repeat. The km 150
repeat measured a 299.9 ms gap before the test limiter engaged.
The instrumented launches at 800 and 801 px ran at the starting
station without pausing. They recorded long work around activation but
did not isolate the viewport breakpoint.
[Exact fresh-race observations](../evidence/recovery-20261207/hope-live-race-opening.json).

The next timing build applies the driving layout during paused warmup
and waits for a foreground render iteration before graded tile install.
The focused runtime tests cover cancellation and retention of occupied
collision. The initial Chromium retest still paused in all four cases.
Km 125 paused during initial resume at m 124942.010 with a 392.1 ms gap,
before preparing the approaching tile. Km 150 and the finish paused
with gaps of 262.7 and 250.1 ms. The race grid paused at the start with a
416.6 ms gap. Keep launch performance and the long active handoff open.
[Build, activation marks and browser results](../evidence/recovery-20261207/hope-presentation-boundary.json).

## TCR-025: The estimated grade at km 25 lies above the source surface

The paired 1 m ground and visible-surface rasters give 26.764 m and
26.851 m respectively at the km 25 centreline in CGVD2013. The legacy
grade is 31.855 m there. Verify the roadway with pinned LiDAR, replace
the unsupported grade and check the full-width terrain and both joins
before counting the checkpoint as covered. The pinned orthophoto and
LiDAR support a corrected two-lane alignment through km 25. Its isolated
fixture drives both directions in Rapier. A compact Chromium run passed
the crossing, autosave, manual reload and checkpoint restore. Three
clean runs paused before the crossing after presentation gaps of 250.9,
252.8 and 302.3 ms. Connect the missing approaches and verify the
continuous browser drive.
[Measured checkpoint fixture](../evidence/recovery-20261207/hope-measured-anchor-rapier.json).

