# Development ownership

## First-release reconstruction priority

The owner selected Hope, BC as the first public endpoint. For
G02/G03/G06/G12/G19/G22/G24, use the
[Hope worklist and batch compiler](../tools/geodata/README.md#plan-and-batch-the-hope-corridor).
Build outward from Cypress while the compiler checks exposed subwindows
in parallel. Close the gaps at structures separately. Combine verified
runs through collision streaming with two resident tiles, preserve the
six 25 km checkpoints, and add a finish at the Water Avenue anchor
after verifying its approach. Use the Calgary fixtures below to test
the shared loader and checkpoint behavior across seams.

The [fitted opening extension](../tools/geodata/README.md#extend-the-opening-with-the-next-checked-road-package)
crosses the km 11.375 cap and reaches km 11.644. Replace the legacy grade
before joining road farther east. The pinned LiDAR and 1 m visible surface
agree around km 11.918, where the old grade is nearly 5 m too low. Check
the measured embankment edge and both end joins when packaging that fit.
Begin the west transition by km 11.506, where the LiDAR centreline and
the installed road differ by 2.8 mm. The observed crossfall still needs
to blend into the flat installed pavement. The retained-prefix and
measured join compilers package the original overlap through km 11.566.
The bounded embankment fit now extends the corrected package to km
11.582. Rapier drove through four seams and the modeled embankment to km
11.580, with four wheels grounded and at most two tiles installed.
The sources disagree by 2.162 m at the older km 11.644 cap. Use
the measured overlap for the next build.
The full km 11.506–12.508 measured strip clears the reconstructed terrain.
Guarded upper-layer returns improved coverage, and unresolved support
gaps remain on the pavement and verge through km 12.158. Raw LiDAR
transects confirm the right pavement edge lies on the upper layer and
the verge crosses the grade break near km 11.917. Reconstruct that break
from the measured returns, hold the existing pavement width and rerun
the full-width gap and clearance checks. The join compiler withholds
the full candidate while the gaps remain. Start at the earliest open
verge and pavement near km 11.570 and 11.574. A 32 m local trial
reduced the worst pavement gap from 3.63 m to 1.12 m. The overlapping
federal point cloud corroborates the upper edge from km 11.586 onward
using relative heights. The Metro Vancouver 2022 strip spans both tiles
and leaves the earlier crest and lower bank unresolved. The embankment
compiler raises only interior terrain beneath the measured pavement and
modeled verge. The fit selects vertices within 1 m of the strip and
raises terrain by up to 2.820 m. Changed triangles extend 2.173 m from
the strip, including a short transition past the development cap.
It passes both strip audits to km 11.582. The bounded trial to km 11.598
still leaves up to 0.628 m beneath pavement and 1.582 m beneath verge.
A separate constrained breakline trial packages through km 11.598 and
drove to km 11.596 in Rapier. Integrate that trial as a checksum-bound
compiler mode with containing-face height sampling, topology and
finiteness checks, and recorded source and estimate limits. Recheck
both strips and the east exterior before joining farther terrain.
[Embankment fit and Rapier evidence](../evidence/recovery-20261207/hope-first-embankment-fit.json).
A separate 56 m local terrain trial
reduced the pavement gap area over 0.5 m from 14.48 m² to 6.78 m². Fit the
upper breakline at km 11.910–11.914 and measure the upper edge and lower
bank at km 11.920–11.922 before extending the verge correction.
[Measured anchor, pavement edge and Rapier evidence](../evidence/recovery-20261207/hope-measured-anchor-rapier.json).
The five-tile km 11.880 legacy-grade trial passed the same headless drive.
Use that trial to reproduce streaming behavior while the grade is corrected.
The first isolated bridge at km 12.867–12.935 passed Rapier both ways.
Its west approach still needs support and the exterior terrain joins.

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

Before testing the full Hope drive, exercise installation on the
source-backed route beyond km 123.584, where the existing Horseshoe Bay
frame passes 100 km east. The Water Avenue ground sample is about
132.565 km east. Streamed meshes now use bounded tile-local coordinates.
Synthetic tests exercise the real render and physics installers across
the far seam. Repeat against source-backed east-end geometry once it is
available.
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
