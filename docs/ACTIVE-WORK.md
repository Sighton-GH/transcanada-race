# Development ownership

## Continuous Hope drive · development only

Use `npm run build` and `npm run preview` on [port 4173](http://127.0.0.1:4173/).
The isolated preview remains available with `npm run preview:hope` on
[port 4179](http://127.0.0.1:4179/). Use `npm run build:horseshoe` for the older opening.
For G02/G03/G06/G12/G16/G22/G24 the 78-tile reconstruction reaches Water
Avenue in one continuous Free Drive. Reproduce via
`TCR_HOPE_THROUGH_DRIVE=assets/geodata/hope-drive/world npx vitest run tests/hope-through-drive.test.ts --silent=false`.
For the browser run `npm run build`, point `TCR_BROWSER_DIST` to `dist`
and use a separate preview port with `TCR_CYPRESS_FIXTURE=hope-drive`
for the calgary-checkpoint,
hope-finish and race-grid specs. Use `TCR_CHROMIUM_GPU=1`,
`TCR_CHROMIUM_HEADLESS=1` and the active `DISPLAY` for the local Chromium
hardware path.
`calgary-checkpoint.spec.ts` uses six separate seeded starts on the same
full route. Each test drives across one scheduled checkpoint and checks
the autosave, manual reload and checkpoint recovery. Use Playwright
`-g 'km 25 crossing'` to repeat an individual station. Verify the live
field, autosaves, recovery and frame timing on the entire trip. The
continuous reconstruction uses an estimated profile. Keep the measured
work below independent until its approaches, bridges and tunnel portals
can be joined at the original scale.

For G01/G03/G06/G09/G12/G16/G22/G24, use the fresh race verifier with the
same build and hardware setup.

```sh
TCR_HOPE_LIVE=1 TCR_CYPRESS_FIXTURE=hope-drive \
  npx playwright test hope-live-race.spec.ts --project=chromium --trace off
```

Set `TCR_HOPE_LIVE_TARGET_M=2300` to check the first streamed seam. The
default target is Douglas Street. The test starts from New Journey with
15 rivals, uses the game’s keyboard controls, and records progress and
real IndexedDB checkpoint saves in `hope-live-race.jsonl`. Preserve the
last physics and timing snapshot when diagnosing a stopped run.
To isolate rival scoring through the first bend with the real graded
opening, run the fixed-step regression.

```sh
TCR_HOPE_RIVAL_OPENING=assets/geodata/hope-drive/world \
  npx vitest run tests/hope-rival-opening.test.ts --silent=false
```

If the live race pauses near launch, compare the actual frame trace
with the paused renderer preparation, input and fixed-clock marks.
[Fresh-race and rival evidence](../evidence/recovery-20261207/hope-live-race-opening.json).
The 16 December GTX 745 build passed the km 125 crossing, autosave,
manual reload, checkpoint restore and the seeded Hope finish. Grading
yields between short batches. Rail render partitioning runs before the
atomic collider and visual install, which took 187.4 ms on that crossing.
The 15 December GTX 745 build already passed km 150 and the seeded
finish. The 16 December build also drove a fresh 16-car campaign through
the first streamed seam at m 2202.244 and reached m 2300.892 with four
grounded wheels and zero stalls or impacts. Extend the live verifier
through the first 25 km autosave, then through all six stations and the
Hope finish with the 250 ms guard enabled.
[Current build and A/B timing evidence](../evidence/recovery-20261207/hope-streaming-slices.json).

On 17 December the browser verifier switched to the production route
loader. At m 24710 the prepared centreline is 13.808 m from the raw
sample. Preparing road paint before atomic installation let the fresh
race reach m 20711.945 in 1003.442 simulation seconds. It paused after a
304.6 ms simulation-clock gap with all 15 rivals, four grounded wheels
and zero impacts. Tile 10's marked installation took 102.4 ms, including
21.8 ms for road visuals. Reproduce this timing near tile 10 with both
simulation timer and frame timestamps. The run observed three installed
tiles and 70 requests for tile 01. Trace optional demand changes and the
required collision for trailing actors against the release coverage limit.
[First-checkpoint race evidence](../evidence/recovery-20261207/hope-live-25km.json).

The clean-build repeat paused at m 19270.409 after a 252.3 ms
presentation-age gap. Tile 09's last install mark was 16.925 s earlier.
The last frame drew for 61.4 ms and the following interval accumulated
189 ms of simulation CPU. Tile 01 received 62 requests and peak tile
residency was three. The controller now lets an in-flight optional
prefetch finish when a ready subset is requested. A settled request can
still retire old tiles. Diagnostics capture individual timer callbacks
and the occupied, retained and requested tile IDs at peak residency.
Use the same seed and target m 25300 to check the request count,
callback timings, residency and the first live autosave.

The previous session's prefetch trace reached m 3368.284 and then
ended without a Playwright verdict. A completed 18 December smoke on
the same assets paused at m 7.213. A 154.3 ms draw was followed by one
timer callback that processed 21 fixed steps in 116.2 ms. Presentation
age reached 275.6 ms. The new 12 ms catch-up budget yields between
fixed steps, carries the remaining elapsed time and explicitly pauses
if queued simulation falls more than 250 ms behind. Under background
host load, the combined build twice reached that backlog limit, before
departure and at m 354.502. The same assets on the low-load GTX 745
drove from New Journey to m 25300.356 with all 15 rivals, zero stalls,
zero impacts and no page errors. The real IndexedDB autosave recorded
m 25000.052824 with four grounded wheels. Tile 01 received three requests.
The test failed the two-tile residency check. At the first three-tile
peak, vehicles occupied tiles 00 and 01 and the request included both
plus tile 02. Defer the optional third install while both old tiles
support vehicles. Count the union of installed and proposed tiles before
optional fetch. Use the ready stopping request to retire old unpinned
tiles and keep mandatory stopping collision available. Include the
restore warmup and prove the third optional tile is deferred until an
old pin clears. Repeat the first two seams, then the same fresh race to
m 25300 before extending to the next checkpoint.

On 21 December the three-tile peak was traced headless to far-ahead rivals pulling tiles into
the prefetch, far-behind bodies pinning old tiles indefinitely and the old tile retiring only
after the new commit; see STATUS.md. Rerun the fresh race to m 25300 on the GTX 745 with the
residency assertion, then extend to the next checkpoint.

The seeded km 25 test now uses the same prepared route for the saved
pose and its steering. It passed autosave, reload and recovery on the
17 December asset build. The 18 December live drive verified the
IndexedDB autosave from the original departure. The matching clean
build `cee838e` passed the seeded km 25 reload and recovery and the
seeded Water Avenue finish.

The parallel player fixes, tyre and rival pace changes arrived on main
via `5e7abc1`. The reconciliation replaces the `4872482` automatic
hitch resume because resetting the fixed clock discarded active driving
time. D12.01 and G13.01 require one simulated second per active-play
second. The revised clock yields between fixed steps, retains queued
active time across slices and reports an explicit pause after sustained
backlog or a presentation gap. Count collision-loading suspensions
when comparing wall time with simulated time in a continuous run.

For G29 run
`TCR_HOPE_TREE_CHECK=assets/geodata/hope-drive/world npx vitest run tests/world-streamed-render.test.ts --silent=false`.
This checks Minimum quality tree transforms at all 78 tile midpoints
using the Babylon null engine and a collision stub. Inspect the actual
driving view during streaming transitions separately.

## Detailed opening · resume east of km 15.403

Start at [the second bridge evidence](../evidence/recovery-20261207/hope-next-bridge.json)
and [9856240 driving and LiDAR results](../evidence/recovery-20261207/hope-preview-9856240.json).
Run the continuous opening check with
`TCR_HOPE_SECOND_BRIDGE_EXTENSION=assets/geodata/hope-opening npx vitest run tests/cypress-tile-handoff.test.ts --silent=false`.
The older km 14.161 handoff below is superseded.

For G02/G03/G06/G19/G22, the next mapped deck spans km 15.446–15.551.
Use the 227,503 returns already extracted to
`artifacts/temp/recovery/hope-local-9856240/returns`. All nine baseline
deck knots are interpolated from the approaches. The existing compiler
correctly rejects them as independent evidence. Three 4 m centre bins
disagree with the 1 m surface raster by more than 0.5 m. At all 29
archived stations at least one adjacent lateral pair is within 0.368 m
of the LiDAR median. The closest pair varies, so that observation is
diagnostic only. Establish independent deck support across the entire
width and re-anchor the east approach before fitting the next join.
The [fixed-lane screen](../evidence/recovery-20261207/hope-third-bridge-lateral.json)
found a stable LiDAR layer across the left side in all 29 transects.
The outer right band mixed layers in 25 transects. The best fixed DSM
pair agreed within 0.5 m at 27 of 29 transects after aligning the two
sources' offset directions. Check the DSM at km 15.461 and km 15.504
and establish the right pavement edge before fitting the full deck.
The [native transects](../evidence/recovery-20261207/hope-third-bridge-native-transects.json)
now corroborate the deck at two fixed left offsets at all 29 stations.
The projected 8.2 m asymmetric trial clears the pinned native terrain
by 0.068 m under the pavement and 0.057 m under the verge. It uses an
estimated 0.173 m deck rise and 0.010 m deck-side taper. The conservative
DSM difference is 0.498 m under the 0.500 m limit. The new orthophoto
places the canonical line near the eastbound right shoulder stripe.
Use the visible median and right paved edge to set asymmetric pavement
limits near 7.8 m left and 3.0 m right without relocating the canonical
line. Extend the independent
height checks to the median side and then test world-frame mesh clearance,
abutments and both seams with the full paved width.
The [widened clearance trial](../evidence/recovery-20261207/hope-third-bridge-widened-clearance.json)
uses the full 10.8 m pavement width. All 112 pavement and verge faces
clear native terrain in the installed Float32 frame. The west taper
matches the existing road and shoulder cap. Preserve the protected
native terrain under the deck when shaping the exposed approaches. The
offline cut now retains all 1,831 protected vertices and clears both
approaches with a maximum cut of 0.403 m. A 12 m wide transverse weld
shares 12 edges with zero installed seam gap and clears the tested road
and verge. Six metres east of the cap, this weld reduces the terrain
width from 425.060 m to 26.962 m. A separate planar insert fits both
sources from m 15403.290455 to m 15602 with a 0.817–4 m transition.
The 16 December conforming mesh preserves 4,257 of 4,321 old triangles
and all 1,363 protected deck vertices. In the common Float32 frame the
seam gap and footprint change are zero. All 220 tested pavement and verge
faces clear the ground by at least 0.050029 m. The extra cut is at most
0.003257 m. Keep the common edge coordinates when packaging. The widened
core extends beyond the previous terrain by km 15.610. Fit the east cap
as a separate join and verify abutment support before driving the insert.
Cloud 159903 is checksum-pinned. A ±12 m longitudinal window near
km 15.621 supplies 22 west and 19 east ground returns at the +7.3 m
outer band. Independent heights agree within 0.00485 m there. A separate
fit at the +7.8 m paved edge agrees within 0.00862 m. The offline fit
extends the pavement and verge from m 15602 to m 15662 with zero
Float32 gap at the cap and at least 0.050008 m of terrain clearance.
The terrain at m 15602 overlaps by 24.115 m across the 12.305 m full
verge. Heights differ by at most 0.00456 m at 23 paired probes. At
m 15606 the fitted east terrain rises as much as 3.285 m above the older crop.
The retained 1 m HRDEM pad expands the shared interval at the cap to
62.073 m. The offline weld has 313 shared edges with zero gap and
preserves all 1,363 protected deck vertices. The grade transition stays
in the off-verge collar. Its steepest new east terrain face rises 1.737 m
per horizontal metre. An estimated approach retaining fill clears the protected deck.
Source imagery or measured drawings are still needed for the bridge
substructure. The mapped Mackay Creek flowline intersects the highway at
m 15502.431 westbound and m 15510.648 eastbound. The two provincial
culvert 01946 event lines lie 28.719–30.605 m from the mapped flowline.
Tree cover hides the potential portals in the licensed orthophoto.
Find a dimensioned 01946 drawing or a licensed survey of both mouths
before authoring the structure. The isolated Rapier approach crossed the weld in both
directions at controller targets of 12 and 22 m/s on the same measured
carriageway. All four runs reproduced byte for byte. Reuse that fixture
when testing the streamed collision and the adjoining package.
The preceding lateral-pair prototype still needs a reproducible compiler
and structural acceptance. Do not promote the archived development tiles.

## First-release reconstruction priority

The owner selected Hope, BC as the first public endpoint. For
G02/G03/G06/G12/G19/G22/G24, build the opening, mapped bridges and
tunnels, off-route crossings, and Hope finish in parallel. Combine
independently verified packages at matching canonical seams, with at
most two resident tiles and all six 25 km checkpoints. The terrain
inventory gained 60.356 km from 58 crossing-adjacent candidates and 22
cut-recovery fragments. It still has 21.830 km without terrain-checked
candidates beyond the km 11.898 inventory baseline. Both the new
geometry and the older stock of isolated candidates need exterior joins
and driving checks. Use the residual intervals in the evidence register
to assign independent checks. At km 21.098 the paired 1 m ground and
visible-surface heights differ by 6.976 m. Fit the lower highway using
the adjacent ground evidence and verify the crossed deck's underside.
[Parallel corridor evidence](../evidence/recovery-20261207/hope-parallel-corridor.json).

The checksum-bound constrained breakline compiler extends the measured
development package from km 11.582 to km 11.898. It retains the original
opening through the km 11.506 anchor, tapers the crossfall over 24 m and
fits an estimated crest and toe from km 11.570. Rapier crossed four seams
and reached km 11.896 with at most two tiles installed and no impacts.
Seeded Chromium drove the final 19 m to the km 11.890 safety stop with
four grounded wheels and zero stalls. Continuous browser driving from
Horseshoe Bay and structural support review remain open.
[Exact compiler and driving evidence](../evidence/recovery-20261207/hope-breakline-continuation.json).

The offline variable-width bank prototype keeps the measured pavement
and fits the outside verge to repeated LiDAR returns. It passed both
strips and the installed Float32 mesh check through km 12.508. Rapier
reached km 12.506 with four grounded wheels across four seams and
9,922 checked ticks on the modeled bank. The bank shape remains an
estimate and this longer drive still needs Chromium verification.
The independent measured approach joins the opening at km 12.502 and
extends it to km 12.826. Rapier reached km 12.824 with four grounded
wheels across the five seams. Seeded Chromium reached the km 12.818
safety stop with four grounded wheels and no stalls. At the existing
bridge west cap, measured pavement sits 0.271 m above the installed
approach. The two-sided prototype matches the roadway and shoulder caps
and brings the exposed seam gaps below 0.5 m. The development fixture
joins through the bridge and the road east to km 14.161. A single
Rapier drive reached km 14.159 across eight seams with four grounded
wheels in the checked windows and no impacts. The bridge approach and
east seam have separate estimated retaining body evidence. Repeat the
bridge drive in Chromium and integrate the prototype's source-bound
approach fit into the offline compiler.
[Exact opening builds and next bridge geometry](../evidence/recovery-20261207/hope-bridge-west-approach.json).
[First bridge and east road driving evidence](../evidence/recovery-20261207/hope-first-bridge-continuity.json).

The isolated km 12.824–14.161 bridge and road passed Rapier in both
directions with four wheels through both seams. The next bridge at km
14.203–14.396 now binds both exact, contiguous NRN records to the 1 m
deck archive. Its pinned LiDAR fit stopped on mixed returns at km
14.270. The lower return band is near 18.3 m while upper returns are
near 45.16 m in CGVD2013. Two later unsmoothed DSM centre samples disagree
with the LiDAR upper band. A fixed band of lateral DSM cells corroborates
the native upper surface at all 55 stations under the same height bound.
The longer west approach passed full-width clearance with 0.659 m of
cut and every fixed deck-terrain vertex preserved. The remaining east
gap has an estimated 1.22 m retaining body with checked terrain
overlap. Bring the pinned lateral reference, measured approaches and
estimated support into the checked bridge package. Join the west cap at
km 14.120, then verify the exterior east seam and drive both ways.
[Exact pins and opening and bridge results](../evidence/recovery-20261207/hope-parallel-corridor.json).

The 1 m terrain check for km 24.929–25.078 passed with zero cut. The
30 m terrain needed a 2.180 m cut at the same checkpoint. The legacy
road grade at km 25 sits 5.004 m above the paired visible-surface raster.
LidarBC tile 158369 gives a centreline median of 26.740 m CGVD2013 there,
5.115 m below the old grade. Refit the approach and resolve the separate
lateral height bands from km 25.036 into the tunnel approach. The
orthophoto places the two painted through lanes to the right of the old
axis through the checkpoint. The isolated measured through lanes now
drive in both directions in Rapier and preserve the km 25 station.
A compact Chromium run crossed, autosaved, reloaded the manual save and
restored the checkpoint. The clean exact-build repeat paused before the
crossing. Use the pinned browser fixture for the next repeat. Verify the
whole drive to km 25 in a single development build,
including the missing merge lane and tunnel approach. Between the
current cap and that checkpoint are 11 mapped bridge groups. Use
`--recover-cuts` for the exposed road between them.

Verified isolated Chromium builds autosave at kms 75 and 100, manually
reload, and restore the checkpoint pose. Keep those seams when connecting
the route. Rapier also drove the isolated Water Avenue approach in both
directions. The native route continues past the scoring anchor at Douglas
Street. A development package keeps 90 m of paved run-out before Queen
Street. Three Rapier runs settled 61.9 m past the line with 28.1 m of
paved reserve. Connect the first-release finish trigger and repeat the
controlled stop through the real renderer. In parallel, add checksum-bound verified chapter
streaming and test its index, file and resident budgets. Keep the
development pilots isolated. Supply the actor height sampler and road
markings from installed source tiles. Verify that the east-end package
also installs in the original Horseshoe Bay coordinate frame, where the
ground sample lies about 132.565 km east.
[Tile coordinate and rebase evidence](../evidence/recovery-20261207/hope-tile-local-coordinates.json).
[Exact opening and checkpoint source pins](../evidence/recovery-20261207/hope-opening-lidar-extension.json).

The handoff loader now accepts more than six descriptors under the
64 KiB manifest limit. The seven-tile test advances through each seam
with at most two installed and checks that a missing last tile preserves
installed collision. The first package after km 25 also needs to bind
the national source tiles on both sides of that source boundary. The
Hope join now verifies both source hashes and deduplicates the shared
station. The measured lane correction still needs a source binding and
a checked transition at the merge and tunnel before it can join the
continuous route. Preserve the canonical km 25 crossing.

### Next two checks

1. For G01/G03/G10/G12/G16/G22/G31, reproduce the
   [opening traffic queue](KNOWN-ISSUES.md#tcr-023-traffic-queue-blocks-the-cypress-opening-stop)
   from the snapshot attached to the failed continuous run. Inspect the
   last queued bodies and the endpoint target before changing agent behavior.
   Then rerun the full 10.960 km keyboard drive using
   `TCR_CYPRESS_CONTINUOUS_SEED=22135026` and check the near-end reload.
   The [saved report](../evidence/recovery-20261207/cypress-opening-traffic-fix.json)
   shows two lost-traffic retirements and no replay exception through
   km 10.928. The traffic queue blocked the remaining assertion and reload.
   Keep the 250 ms safety cutoff and replay file validation.
2. For G02/G03/G06/G19/G22/G24, use the [Calgary development package](../evidence/recovery-20261207/calgary-exposed-pilot.json)
   as the two-tile baseline. Rapier crossed km 101.923 in both directions;
   the browser only drove from the west end. The [structure-aware batch](../evidence/recovery-20261207/calgary-structure-guard.json)
   keeps mapped and unrecognized structures out of ordinary-road
   meshes. Its `BLOCKED` windows still need a separate reconstruction.
   Use the [subwindow screen](../tools/geodata/README.md#find-exposed-road-inside-blocked-windows)
   to submit shorter ordinary-road spans to the full-width terrain check
   in parallel. The km 17.699–19.069 trial passes the cut check but shows
   a 2.618 m gap beneath the pavement. The [offline fill tool](../tools/geodata/README.md#generate-retaining-fill-beneath-exposed-road)
   now fits an estimated roadbed to that stretch and the 81 exposed
   batch windows. Test the visible side walls in a development
   package without adding a second collider over the pavement.
   Check both exterior joins before claiming connected road and
   reconstruct mapped structures separately.
   The [three-window package](../evidence/recovery-20261207/calgary-exposed-handoff.json)
   crosses both seams in Rapier with at most two tiles resident.
   The [browser handoff verifier](../tools/geodata/README.md#drive-a-live-tile-handoff-in-chromium)
   runs short drives from the middle tile in both directions. Before
   enabling moving coverage in the campaign, test physical traffic and
   a parked rival in Chromium, including a handoff after the rival
   leaves the old tile. Then exercise both seams in a single drive
   without reloading. Keep the 250 ms safety pause and all canonical
   stations fixed.
   The [six-window fixture](../evidence/recovery-20261207/calgary-six-window.json)
   passed all five seams in one Rapier drive and the km 350 crossing and
   restores in a serial Chromium retry. Both exterior joins still exceed
   the 1.5 m cut limit. The next terrain pass should inspect the verge at
   km 341.600–341.607 and 355.747–355.754 against the pinned native raster
   and source grade before attempting either exterior join again.
   Use the [km 75 checkpoint fixture](../tools/geodata/README.md#test-a-checkpoint-across-a-source-tile-boundary)
   as the fixed-coverage restore baseline. SwiftShader passed the
   keyboard crossing, autosave, manual reload and checkpoint restore;
   the GTX 745 did not finish startup.

The owner approved using documented geographic approximations to move the
first release forward; see [decisions](DECISIONS.md). Keep original highway
chainage and use measured approach anchors rather than the upper deck or
a terrain raster for the Cypress Bowl underpass. Reuse the existing
compiler and two-tile loader. Keep source-data blockers distinct from
rejection of a simulated surface at a seam.

Prioritize continuous highway coverage to Hope. Preserve the Calgary
Airport connector work for the later campaign.
Keep nearby towns visible from the route and preserve the source files.
Do not prioritize full local street networks over highway continuity,
checkpoint recovery or the fictional finish.

The [Cypress preview](../tools/geodata/README.md#build-and-test-the-cypress-reconstruction-preview)
and [Calgary grades](../tools/geodata/README.md#generate-estimated-grades-to-calgary)
are offline development outputs. The Cypress test window is
8,224–8,384 m, with its tile boundary at 8,272 m. The 8,384 m preview
also preserves the continuous route from the opening. Headless tests
using the actual installer passed after reducing its per-tile staging
reservation to half the existing two-tile budget. Preserve the earlier
allocation failure.

The clean `d464c06` fixture failed both browser drive tests. SwiftShader
paused at 0.27 m and the GTX 745 did not complete scene readiness. Both
renderers refused to start with the adjoining tile missing. The first
attempt had exited 75 before launching Chromium because another
workspace held the lock; keep that result separate from the drive failures.
After addressing startup and frame pacing, rerun
`bash tools/geodata/verify_cypress_preview.sh` with the generated output
on both renderers. Keep the serial lock, readiness fence, safety cutoff
and save/reload assertions unchanged.

The [road-window tool](../tools/geodata/README.md#check-estimated-road-meshes-against-the-terrain)
compares the estimated road and native terrain without cutting either
surface. In CGVD2013, the grade estimate was 1.114 m above the Cypress
endpoint at 8,384 m. The [east preview](../tools/geodata/README.md#extend-the-offline-preview-east-of-cypress)
reconciles the two grades in the legacy preview frame and ends at
10,240 m, before the next on-route bridge. The
[full preview drive](../evidence/recovery-20261207/cypress-east-join.json)
passed the headless seam and wheel-contact checks. On the separate
browser fixture, both drives failed before the seam. Both browsers
refused to drive with a missing tile. Use the documented `--east` option
for the next renderer retest.

The [bridge fixture](../tools/geodata/README.md#load-the-first-bridge-in-the-browser-pilot)
resolves the approach overlap without lowering ground beneath the
mapped deck. Both Chromium runs installed the tiles and blocked startup
when the second tile was missing. The GTX 745 timed out in scene readiness.
SwiftShader paused at 0.30 m after a 266 ms presentation gap. Rerun with
`--bridge` after a renderer fix; do not change the fence or safety cutoff.
The [bridge fixture report](../evidence/recovery-20261207/calgary-cypress-bridge-fixture.json)
records the exact build and trace paths.

The [Babylon BRDF trial](../evidence/recovery-20261207/cypress-brdf-trial-e078bbc.json)
passed the GTX 745 seam and reload test once. SwiftShader reached the
menu and paused before the seam after a 253 ms presentation gap. The
trial is isolated; it does not prove reliable GTX startup or fix active
frame pacing. Inspect the SwiftShader trace without changing the
readiness fence, safety cutoff or movement assertions.

The [startup-only shader probe](PERFORMANCE.md#compare-webgl-2-startup)
lets you compare both shader paths on one build without retrying the
drive. The two GTX launches with the extension hidden passed, but so
did the last native launch. To distinguish extension behavior from
cache or launch-order effects, alternate which variant runs first and
control the cache state before making a renderer change. Keep the
SwiftShader driving-pause investigation separate.

The [batch audit](../tools/geodata/README.md#audit-all-calgary-mesh-windows)
reports folds, grade corrections, terrain comparisons and structure
intervals across the full Calgary alignment. The
[joined edges](../evidence/recovery-20261207/calgary-joined-road-edges.json)
resolve the eight recorded folds without changing the profile or checkpoints.
Distinguish mapped tunnels from exposed roads when reviewing terrain
differences. Use the [terrain worklist](../tools/geodata/README.md#turn-the-batch-findings-into-a-repair-queue)
to find exposed sections after Cypress. The extended headless fixture
loads two terrain patches and reaches 10,948 m. The 11,130 m candidate
fails at a verge near 10,986 m; review the shoulder and grade without
increasing the cut limit. The next mapped bridge starts at 11,175.969 m.
The [three-tile handoff test](../tools/geodata/README.md#test-loading-a-third-tile-while-driving)
loads and releases real collision surfaces in Rapier within a two-tile
budget. The parked-rival case holds the old tile until the test removes
the Rapier body. Before enabling live eviction in the campaign, calculate
swept road intervals from live physics bodies and protect those intervals
through the fixed step. Test promotion, airborne and damaged actors,
reverse travel, and save/reload; the parked case does not cover these.

The [10,240 m edge comparison](../tools/geodata/README.md#compare-the-preview-end-with-the-bridge-approach)
finds a 0.123 m gap even after accounting for the legacy height datum.
The [earlier-start bridge fixture](../tools/geodata/README.md#drive-across-the-old-cypress-preview-endpoint)
rebuilds the overlap and passes the full-width check and Rapier drive.
The [surface overlap audit](../evidence/recovery-20261207/cypress-surface-overlap.json)
also finds a verge gap of up to 8.02 m and a terrain difference of up to
1.66 m at 10,240 m. The native fixture starting at 9,984 m passes the cut
check and drives to 10,948 m in Rapier. The 9,584 m start fails because
of a 1.637 m cut near 9,670 m. The
[terrain join generator](../tools/geodata/README.md#rebuild-and-drive-the-native-terrain-join)
rebuilds one pavement and verge across 9,584–10,960 m. It fades heights
from the legacy preview into a single native triangulation and partitions
that mesh at 10,240 m. The [exact join checks](../evidence/recovery-20261207/cypress-native-terrain-join.json)
passed in Rapier both ways and in GTX Chromium, but SwiftShader still
pauses during driving. The [full development opening](../evidence/recovery-20261207/cypress-native-opening.json)
uses the legacy heights in the west and native heights in the east
on a shared lattice. The full Rapier drive passed. The
[Chromium retest](../evidence/recovery-20261207/cypress-opening-restore-boundary.json)
separates the restored pose from subsequent movement. GTX matched the
saved pose; SwiftShader paused before reaching reload. Retain the
original failure. The [seeded save replay](../evidence/recovery-20261207/cypress-saved-impact.json)
restored the saved pose on both renderers and reproduced the same
rival contact within three ticks. Before treating that contact as a
restore-specific fault, compare with in-place resume at the same
vehicle states. Diagnose SwiftShader pacing separately. Keep the
default game, save namespaces and campaign eviction unchanged.

The [exposed approach tool](../tools/geodata/README.md#refit-and-audit-the-approach-to-the-second-cypress-east-bridge)
reuses the cached LiDAR and passes the 1.5 m cut check near 10,986 m
without changing source alignment. Before packaging, check the lateral
LiDAR bands for the embankment and join the raised approach to the full
opening in one grade and terrain model. The cut check does not address
the 4.016 m gap beneath part of the verge. Keep the road-only fit out of
the mapped deck interval. Use the [opt-in 1 m comparison](../tools/geodata/README.md#compare-the-second-deck-with-the-1-m-surface-raster)
for the deck itself. It preserves the 0.5 m height agreement check and
passes against the unsmoothed federal surface observations. The
[1 m ground audit](../evidence/recovery-20261207/cypress-second-hrdem-ground.json)
shows why the generic verge and unadjusted profile cannot be used.
The [second-bridge fixture](../evidence/recovery-20261207/cypress-second-bridge-fixture.json)
clears terrain without altering the protected ground and passes the
headless drive both ways. It leaves a gap under the west approach,
and neither browser crossed the deck. Keep the fixture offline.
Use `verify_cypress_preview.sh --second-bridge` with the generated
fixture directory as the first argument after addressing the existing
startup and presentation stalls. Before adding the road to the opening,
model the west approach and abutment support, then verify a single
approach transition from Horseshoe Bay rather than attaching the
two development packages at their caps.

The [east-cap audit](../evidence/recovery-20261207/cypress-second-bridge-cap.json)
matches the pavement and shoulder edges at 11,300 m in a 75.146 m
trial. The old terrain extends about 28 m beyond that cap and
overlaps the trial shoulder. The [separate rebuild](../evidence/recovery-20261207/cypress-second-bridge-east-rebuild.json)
clears that overlap on one 1 m terrain lattice. Both headless drives
passed and the earlier fixture is unchanged. Do not promote it:
support at the west abutment is unverified and neither Chromium run
reached the cap. Use the [isolated browser commands](../tools/geodata/README.md#rebuild-and-drive-the-east-cap-fixture)
to rerun both browsers after a fix. Beyond the rebuilt endpoint, use
the section worklist to keep grades and cuts separate from gaps
under the road.

The [section ground audit](../tools/geodata/README.md#locate-cuts-and-gaps-by-road-section)
checks the next 1.52 km after the second-bridge fixture. The
[1 m ground comparison](../tools/geodata/README.md#compare-30-m-ground-with-a-1-m-crop)
shifts the worst cut west to 11,890–11,898 m and raises the required cut
to 2.439 m. The [centreline comparison](../evidence/recovery-20261207/cypress-east-centreline-heights.json)
finds LiDAR ground-class heights up to 5.130 m above the baseline
at the sampled stations. The [orthophoto and separate LiDAR flight](../evidence/recovery-20261207/cypress-east-lateral-heights.json)
support the centreline selection and the relative grade, not the
absolute height in a second datum. The 11,910 m DSM spike does not
appear in the LiDAR medians beside it. Keep the existing fit limit.
Use the observed relative shape to guide a separate anchored estimate
only after checking the exposed-road joins and the outer support
geometry. The right-side LiDAR bands descend to the surrounding ground;
a generic flat verge is not a support model.

At km 12.760–12.820 the bounded fit passes and the 1 m ground mesh
needs a 0.266 m cut. Audit the lateral ground and the joins beyond
that 60 m crop before packaging an isolated drive. The centreline
comparison and cut do not establish support or playable coverage
anywhere in the 1.52 km window.

## Streamed surfaces and Cypress acquisition

- Clean `1b71830` passed the full implementation suite and all 12 local
  Chromium cases, including the adjacent-tile 404. The
  [report](../evidence/recovery-20261207/stream-surfaces-1b71830.json) records
  exact build hashes and local proof paths. The first pending GTX effect
  is `default` variant `809ee07f` on `atmospheric-sky`. Investigate the
  compilation delay before changing warmup. Keep prior failures.
- The [offline sample instructions](../tools/geodata/README.md#sample-the-metro-vancouver-archive-at-cypress-bowl)
  recreate the Metro Vancouver window for one LAS member. Its heights remain
  in CGVD28GVRD2018. Seek a licensed Highway 1 pavement survey for structure
  02558 before adding under-deck geometry. Work on exposed road and verified
  shoulders can continue independently.

## December 8 checkpoint

- The reusable [provincial LiDAR planner](https://github.com/Sighton-GH/transcanada-race/commit/36a2aae09fc8b663a881fedcca1e67076c40bf5a)
  is on `dev/lidarbc-acquisition`, independent of the unmerged browser work.
  Its scan found 101.950 km more indexed centreline, with no new road.
- On the recovery checkout, `e8f68e3` passes `npm run verify`, all four
  standard GTX cases and the opt-in GTX seam and reload case. SwiftShader
  still pauses in the race. See the [exact-build report](../evidence/recovery-20261207/startup-readiness-e8f68e3.json).
- Include `tcr-scene-readiness:*` marks in successful pilot startup
  captures: the last GTX run spent about 14 s in scene readiness without
  timing out. Keep main-thread and fence timelines separate when
  diagnosing SwiftShader. No readiness or safety checks were loosened.
- Before extending collision beyond 7.914 km, resolve the Cypress Bowl
  lower road profile and the west join. Additional index overlap and a
  passing two-tile run do not establish continuous pavement.

Integration branch: `dev/national-recovery-2026-12-07`. No release or external deployment is authorized by this work. Check process state on resumption; the table records assignments, not a promise that workers survive a session.

The owner authorized fast-forwarding reviewed increments to `main`, with at
most six free SWE-2.1 workers. `main` reached `0e915cd`. The subsequent
`chainage-search`, `drive-observer`, `coastal-foliage` and `cockpit-mirrors`
drafts have integration commits; `lease-ownership` is the replacement for the
rejected first `lifecycle-accessors` draft. Do not apply the older draft on top.
The `driver-input`, `terrain-contract`, `standings` and `world-transport`
worktrees were removed after preserving their patches under `artifacts/temp/recovery/`.
The pinned geodata virtual environment and the verified English BC GeoPackage
are in that same ignored directory. Do not commit the environment or database.

| Track | Work at the recovery checkpoint | Ownership boundary |
| --- | --- | --- |
| National streaming | Demand snapshots, collision installation, lifecycle and rollback in the recovered coordinator | `src/world/national-streaming.ts`, focused lifecycle tests |
| Coordinates | Reject invalid numerical transforms; retain ordinary metre-scale accuracy | `src/world/geodesy.ts`, national geodesy tests |
| Geography | Validate height columns, source-section coverage and package identity before collision preparation | `src/world/national-data.ts`, separate decoder contract tests |
| Production bootstrap | Bind route, terrain and save identity to one manifest snapshot | world route/terrain/bootstrap loaders and the initialization call |
| Vehicle presentation | Connect actual wet paint and windshield wiper geometry to live and recorded weather | renderer submission and its regression tests; mirrors remain separate |
| QA and integration | Independent review, test results, actual browser and resource inspection; checkpoint accepted changes | lead owns integration checkout, evidence, registers, main and remote writes |

Workers use the free SWE-2.1 model and disjoint sparse worktrees or read-only review contexts. Do not run nested workers. Do not copy `node_modules`, browser caches, `dist`, or source geography into specialist trees. Run verification from the integration checkout after reviewing the changes. Keep old failures and tests; record new findings against the exact code tested.

## Tile-frame checkpoint, December 8

The compiler, decoder and browser installer files from the three
`tile-frame-*` sparse worktrees are integrated in `1c362c2`. Their reviewed
patches and worker logs are in `artifacts/temp/recovery/`. The browser
sequence finished in the integration checkout. Its first GTX 745 result
is still a failure; the unchanged retry and the local SwiftShader test
passed. Keep the startup defect open. Do not use port 4198; an earlier
preview occupies it.

`21876c6` adds offline Cypress Bowl height blockers. The test-only worker
patch is integrated and archived locally as `height-evidence-tests-reviewed.py`.
Compiler gates finished. The [eastbound comparison](../evidence/recovery-20261207/cypress-approach.json)
identifies the next source section. Extend the LiDAR scan backwards before
reconciling the packaged height profile.

`3494cbc` adds opt-in startup measurements. Its finished GTX run stalled at
Babylon scene readiness, after installing all tile surfaces. The measurements
are archived in [the startup record](../evidence/recovery-20261207/pilot-startup-3494cbc.json).
`pilot-legacy-lease` owns the separate two-file experiment to remove
the superseded Babylon meshes. Keep that patch off the development branch
unless the original hardware failure and the software seam are retested.

## Opening seam and constrained browser checkpoint, December 8

`6655fc9` adds native elevation windows and municipal structure-contact
worklists. Neither experiment for the two-core SwiftShader stalls was
integrated. The patches from `minimum-water-candidate`, `depth-order-candidate`
and `rapier-cold-start` are preserved in the [failure archive](../evidence/recovery-20261207/swiftshader-two-core.json);
those three worktrees were removed after checking the patch bytes. No new
worker or browser test from this checkpoint is still running.

## Calgary source and browser checkpoint, December 8

`main` is at `89df3ec`. The GTX 745 and local SwiftShader browser checks passed;
hosted SwiftShader still fails at initial driving. The separate development
checkpoint `0ac638d` adds the Calgary source compiler. Neither increment
adds playable distance or certifies a release gate.

The two short CLI read-only follow-ups for restore review and road heights
timed out without a report. No specialist browser run is active. The
`pilot-topology` and `pilot-resume` worktrees still have draft files:
do not delete or apply them without checking the saved patches against the
integrated versions. The clean detached `gpu-run` checkout and the
`cockpit-89df3ec` build are the exact browser retest inputs.

## World compiler pilot assignments (historical)

These sparse worktrees started from `7ec16fe`. The `pilot-*-worker-isolated.log`
files preserve their CLI output under `artifacts/temp/recovery/`. Before
starting another copy, check whether the previous CLI process is still alive.

| Tree | Owned change | Worker |
| --- | --- | --- |
| `pilot-contract` | Pilot package validation, seam edges and coordinator opt-in | SWE-2.1 High |
| `pilot-runtime` | Game bootstrap, collision leases and diagnostic origin shift | SWE-2.1 High |
| `pilot-mesh` | Babylon mesh installation using coordinator payloads | SWE-2.1 High |
| `pilot-topology` | Whole-source town graph, authoritative junction references and blocked passages | SWE-2.1 Medium |
| `pilot-qa` | Read-only adversarial review of the compiler and test | SWE-2.1 Medium |

Compiler, provenance, browser assertions and all GitHub actions stay in the
integration checkout. Preserve worker changes before removing any worktree.

## Work dispatched on 7 December, 22:22 Mountain time

These assignments start from `a64ea4f`. Each named tree is under
`artifacts/temp/recovery/`. Check its Git status and the worker process before
resuming an edit. A completed tree can be removed after its patch is preserved.

| Tree | Owned work | Worker |
|---|---|---|
| `world-transport` | Bound streamed bytes in production world package loading | SWE-2.1 Medium |
| `terrain-contract` | Validate terrain grid and corridor samples before constructing the sampler | SWE-2.1 Medium |
| `driver-input` | Keep keyboard controls working if gamepad access is denied | SWE-2.1 Medium |
| `menu-camera` | Frame the actual start and road ahead; keep photo/replay controls independent | SWE-2.1 High |
| `race-hud` | Exercise the 16-racer campaign and saved roster through the browser UI | SWE-2.1 High |
| `cockpit-mirrors` | Build live rear-view surfaces; integration owns renderer wiring | SWE-2.1 High |
| Read-only | Review streaming publication and cleanup ownership for reachable failures | SWE-2.1 High |

Only the integration checkout owns the branch, evidence and remote writes.
Use `gpu-run` for serial tests on the physical GTX 745. The previously tested
build and the complete source-height overlay audit are preserved at `6a98c7b`.
