# Release evidence

**PRE-RELEASE. No mandatory release gate is certified.**

## Calgary route groundwork

The [longer Cypress approach](../evidence/recovery-20261207/cypress-bridge-approach.json)
passes the headless loader drive on a rebuilt 760 m fixture. It leaves
ground beneath the mapped bridge deck intact and preserves the earlier
two-tile runtime files. This is not a continuous drive from Horseshoe
Bay or release evidence for G03 and G22.
The [clean `1290600` build](../evidence/recovery-20261207/cypress-bridge-approach-browser.json)
passed 688 implementation and 133 geodata tests. Both Chromium runs
passed the missing-tile check and failed the drive. No gate was closed.

On [clean `71da3a3`](../evidence/recovery-20261207/cypress-actor-pins.json),
690 implementation tests passed, including the parked rival. The GTX 745
passed the isolated approach drive and missing-tile case; SwiftShader
passed three standard default-game cases. These are different test
sets, and neither result establishes reliable Chromium driving.

The [9,984 m approach](../evidence/recovery-20261207/cypress-west-approach.json)
rebuilt the same runtime assets and passed the isolated Rapier drive.
The fixture is not connected to Horseshoe Bay and was not tested in
Chromium.

The [clean pilot-integrity build](../evidence/recovery-20261207/cypress-pilot-integrity-browser.json)
passed 693 implementation tests. The km 10.200 fixture again blocked a
missing tile on both renderers. SwiftShader paused at 2.93 m and the GTX
745 timed out before scene readiness. Neither completed the seam drive.

The [native terrain join](../evidence/recovery-20261207/cypress-native-terrain-join.json)
passed 695 implementation tests, 136 geodata tests and three mesh
tests. Rapier crossed the blend, tile split and deck in both directions.
GTX Chromium crossed and reloaded; SwiftShader paused before the split.
Both passed the missing-tile test. This still adds no default coverage.

The [full development opening](../evidence/recovery-20261207/cypress-native-opening.json)
passed 696 implementation tests and 137 geodata tests. Rapier drove
from Horseshoe Bay to km 10.948. Chromium tested departure and
save/reload, not the full drive: the GTX passed, while SwiftShader
exceeded the reload position tolerance. Both blocked a missing tile.

The [restore-boundary build](../evidence/recovery-20261207/cypress-opening-restore-boundary.json)
passed 696 implementation tests and the build and budget checks.
GTX Chromium verified the exact restored position and advanced the
race clock after reload. SwiftShader paused during departure, before
save/reload. Both blocked a missing tile. No browser or release gate
is closed.

The [seeded restore check](../evidence/recovery-20261207/cypress-saved-impact.json)
reproduced the same post-resume rival contact on GTX and SwiftShader
with zero pre-resume pose drift. The source was a saved snapshot from
the old failed test, not a new departure drive. SwiftShader still
paused on one replay.

The [opening boundary checks](../evidence/recovery-20261207/cypress-opening-boundaries.json)
tested the old cutoff, Cypress Bowl underpass, tile seam and east
bridge on one 10.960 km build. The drives start from local test saves
and use keyboard input through the crossings. Both renderers saved,
reloaded and blocked a missing tile. The GTX startup timeout remains
open despite the passing recheck on identical bytes.

The [first uninterrupted driving attempt](../evidence/recovery-20261207/cypress-opening-continuous.json)
passed scene readiness and the WebGL fence on the GTX 745. The game
then recorded a 257.5 ms presentation gap after nine fixed steps and
paused at 0 m. The [later SwiftShader attempt](../evidence/recovery-20261207/cypress-opening-continuous-swift.json)
used the same build. It reached km 1.814 before the replay recorder
threw `Invalid replay velocity`; the clock recorded no stall. Neither
attempt reached the near-end save and reload.

The [retirement fix retest](../evidence/recovery-20261207/cypress-opening-traffic-fix.json)
used the same traffic seed on the corrected build. All four recorded
crossings had four wheels grounded, and the run showed two lost-traffic
retirements and zero clock stalls. Traffic held the player at km 10.928
when the 25-minute drive limit expired. The required progress assertion
failed before save and reload.

The [six-window evidence](../evidence/recovery-20261207/calgary-six-window.json)
ties the five Rapier crossings and km 350 SwiftShader checkpoint
checks to their build and report hashes. The first Chromium attempt
paused before the checkpoint after a 253.2 ms presentation gap. The
unchanged build passed serially with zero stalls and zero checkpoint
restore drift. Both exterior verge cuts remain over the 1.5 m limit.

The [root-mounted local preview](../evidence/recovery-20261207/cypress-opening-root-preview.json)
passed the static budget, and both renderers booted at the root URL,
drove about 59 m, saved and reloaded. Both refused to start when the
adjacent tile was missing. A focused retest confirmed that the preview
rejects the legacy world without opening a save database. The earlier
runs stopped at a test assertion that confused an inert menu with a
disabled button; those reports are preserved. This preview does not
change the standard build. `npm run release:check` still rejects release.

The [exposed-road batch](../evidence/recovery-20261207/calgary-exposed-batch.json)
reproduced all 244 offline files byte for byte. It built 81 two-tile
windows over 155.769 km without changing any checkpoint. The terrain
checks only cover seams *inside* each window. Joins between windows,
support, collision and browser driving are not verified.
The [adjacent-pair trial](../evidence/recovery-20261207/calgary-exposed-join.json)
rebuilds two consecutive windows on the same terrain lattice. Both
outputs matched byte for byte across a 31-edge join. It writes no
runtime package and does not exercise a checkpoint or a browser.

The [separate development packager](../evidence/recovery-20261207/calgary-exposed-pilot.json)
produces byte-identical runtime inputs for that join and preserves the
100 km checkpoint station. Fresh Rapier drives passed in both directions,
crossing at km 101.923 with four grounded wheels and no impacts.
The browser build passed departure and missing-tile checks on GTX 745
and SwiftShader, not a seam crossing or checkpoint recovery. The
odometer comparison failed on the first headless run; the passing
retest measures actual body displacement and keeps the original failure.
Typecheck, lint, 686 implementation tests and 161 geodata tests passed.
The build passes the static budget. The release check still fails.

The [structure-aware batch retest](../evidence/recovery-20261207/calgary-structure-guard.json)
passed 162 geodata tests. Both exports matched byte for byte. All 43
checkpoint positions and all 561 window boundaries are unchanged.
No ordinary mesh was written for the 178 blocked windows, and the
remaining 383 retained their geometry checksums. No runtime change.

The [structure subwindow screen](../evidence/recovery-20261207/calgary-structure-gaps.json)
finds 391 subwindows across 294.814 km within those blocked windows.
Two runs on the pinned batch and grade inputs match byte for byte.
The regression checks that a nearby crossing and repeated pieces of
the same structure cannot leak into the subwindows. A separate two-tile
trial at km 17.699–19.069 rebuilt both road and terrain byte for byte.
The full-width cut peaked at 1.373 m, within the 1.5 m limit; the pavement
also sits up to 2.618 m above native ground. No collision, exterior join,
support, browser or release gate passed.

The [retaining-fill batch](../evidence/recovery-20261207/calgary-retaining-fill.json)
passed its offline geometry check in all 81 already-built windows.
It skipped the 480 windows the source batch did not build. A separate
run on the km 17.699–19.069 trial used a 2.67 m extrusion and verified
at least 5 cm of base embedment in the repaired terrain. All 82
generated meshes retain the pavement and verge vertices. Repeats match
byte for byte and all 166 geodata tests passed. Rendering, collision,
exterior joins and browser driving were not run.

The [three-window handoff package](../evidence/recovery-20261207/calgary-exposed-handoff.json)
rebuilt byte for byte. It leaves the two-window package unchanged.
The three Calgary Rapier cases passed after correcting the fixture ID
in the test: two seam crossings, a missing third tile, and collision
retention for a parked rival. The first failed test run is retained.
No browser, checkpoint recovery, or complete-route test ran.

The [live browser handoff retest](../evidence/recovery-20261207/calgary-live-handoff.json)
passed four cases on each renderer: separate eastbound and westbound
drives, a missing east tile with retry, and refusal without opt-in.
The eastbound test also checks manual save and reload. The old tile
is kept if a live body still needs it; the coordinator regression
checks that a current, installed safe span lets the loader advance
after the last actor leaves. Earlier [GTX startup failure evidence](../evidence/recovery-20261207/calgary-live-handoff-first.json)
is preserved. There is no checkpoint or campaign traffic in the
browser excerpt.

The [clean default build after the handoff change](../evidence/recovery-20261207/calgary-live-default.json)
passed `npm run verify` with 689 tests, and all four default Chromium
cases passed on each renderer. The 164 geodata tests passed after
restoring two pinned dependencies; the missing-dependency failure
is recorded separately. The world files match `public/world` byte
for byte. `npm run release:check` still returns `FAIL`.

The [km 75 checkpoint fixture](../evidence/recovery-20261207/calgary-interval-checkpoint.json)
rebuild matches byte for byte, and the older km 100 package is
unchanged. The SwiftShader drive sampled four grounded wheels across
the seam and loaded two distinct saves: the autosave at the checkpoint
and the later manual save. The GTX 745 timed out before driving.
Both renderers rejected a missing east tile. These are fixed-coverage
tests on a development build, not continuous campaign acceptance.
The default build passed `npm run verify` (686 tests passed) and all
four applicable Chromium cases on each renderer. Its world files match
`public/world` byte for byte. The release gate still fails.

The [second Cypress east bridge approach audit](../evidence/recovery-20261207/cypress-second-bridge-approach.json)
passed 141 geodata tests and reproduced the fitted mesh and audit
byte for byte. The bounded cut check passes, but the audit also records
a vertical gap beneath the verge. The separate deck fit fails. No
browser or physics drive used these meshes.

The [second deck comparison](../evidence/recovery-20261207/cypress-second-hrdem-deck.json)
passed 143 geodata tests. The 16 LiDAR height bins agree with the 1 m
surface reference, and both offline builds returned the same mesh.
This is an elevation comparison, not a terrain or drive gate.

The [1 m ground comparison](../evidence/recovery-20261207/cypress-second-hrdem-ground.json)
reproduced the ground crop and audit byte for byte. All 145 geodata
tests and the default `npm run verify` passed. The second deck failed
the full-width clearance check with and without crossfall. This
comparison did not run the second deck through the loader or browser.

The [second-bridge fixture](../evidence/recovery-20261207/cypress-second-bridge-fixture.json)
reproduced the road and runtime packages byte for byte. The two
headless drives passed with four wheels grounded at the seam and deck.
Both Chromium runs passed missing-tile rejection but did not reach a
completed drive or reload. The source-validation regressions passed
as part of 151 geodata tests. These are development checks only.

The [section ground audit](../evidence/recovery-20261207/cypress-east-section-ground-audit.json)
passed 153 geodata tests; two runs produced identical meshes and
reports for the km 11.300–12.820 window. The terrain cut check failed
and support remains unverified. No collision package or browser
test used this window.

The [targeted 1 m comparison](../evidence/recovery-20261207/cypress-east-1m-ground-comparison.json)
reproduced both reports byte for byte and rejected a wrong checksum and
a correctly hashed crop that did not cover the road. The first cut
still fails, and the second window's cut passes without proving
support. No runtime geometry or browser acceptance changed.

The [LiDAR and 1 m centreline comparison](../evidence/recovery-20261207/cypress-east-centreline-heights.json)
reproduces both 15-bin reports and preserves the existing DTM-only
report byte for byte. The western grade trial produced no mesh; the
eastern 60 m trial cleared the 1.5 m terrain cut limit against both
ground models. It remains an offline estimate with no support,
collision or browser acceptance.

The [western lateral check](../evidence/recovery-20261207/cypress-east-lateral-heights.json)
reproduces the report with the earlier same-datum columns unchanged.
The two flights support the relative grade across the sampled 60 m.
The aerial and height observations add no mesh or runtime asset.

The [east-cap audit](../evidence/recovery-20261207/cypress-second-bridge-cap.json)
reproduces the report and trial strips byte for byte and leaves both
input meshes unchanged. It rejects a wrong fixture hash and a
correctly hashed crop that does not cover the trial. The pavement
and shoulder edge checks pass, but the overlap with the bridge
fixture's terrain fails. The trial did not reach loader, collision
or browser testing. On the unchanged runtime, 686 implementation
tests passed, including both existing headless bridge drives, and the
default-game Chromium menu smoke passed. No browser drive of the
transition was attempted.

The [east-cap rebuild](../evidence/recovery-20261207/cypress-second-bridge-east-rebuild.json)
reproduced byte for byte. Both headless drives passed after fixing
the nested route ID. Both isolated Chromium builds contained the
same six world files used by the headless test. Both blocked driving
when the adjacent tile was missing, but neither completed the drive
or save/reload. The failure screenshots show the simulation pause
in SwiftShader and the startup screen in headed Chromium, not a
view of the rebuilt join.

The [shader startup comparison](../evidence/recovery-20261207/cypress-shader-startup-pair.json)
used the same browser build and unchanged menu and fence requirements.
On GTX 745 one of two native launches and both extension-hidden
launches reached the menu. Both SwiftShader launches reached the
menu without the extension. These are startup outcomes only, not
browser seam, save/reload or performance acceptance.

The [complete-route length check](../evidence/recovery-20261207/calgary-complete-length.json)
passed 678 implementation tests and the isolated static budget check. The
browser smoke on the same build still exposed startup and pacing failures.
The length regressions exercise synthetic routes, not the Calgary finish.

The [fixed-step timing trial](../evidence/recovery-20261207/fixed-step-wall-diagnostics.json)
separates time inside fixed-step bodies from time elsewhere in the timer
callback. The headed run timed out twice during startup. SwiftShader
started, but both driving cases paused. The isolated build passed its
unit tests and static budget check; it does not pass browser or release
acceptance.

The [offline structure survey plan](../evidence/recovery-20261207/calgary-structure-survey-plan.json)
is byte-identical on repeat and passes all 103 geodata tests. It groups
contacts for data acquisition only. The game packages, coverage and
release verdict are unchanged.

The [route-join audit](../evidence/recovery-20261207/calgary-route-link-audit.json)
passed all 106 geodata tests. Repeat runs returned byte-identical endpoint
and junction records. These are offline horizontal source checks, not
collision or permitted-turn evidence.

The [Cypress lane and surface check](../evidence/recovery-20261207/cypress-lane-surface-inventory.json)
matches 136 stations to pinned eastbound inventory records and gives a
byte-identical report on repeat. It needs no live service. Lane count and
historical material are separate from missing road elevations and do not
add generated or verified collision geometry.

The [compiler worklist check](../evidence/recovery-20261207/cypress-inventory-worklist.json)
preserves those observations as a separate field in the first tile.
Two offline builds produced identical output, and the pilot matches the
previous build byte for byte. No additional road is ready for play.

The [clean `4d5bffc` checks](../evidence/recovery-20261207/cypress-inventory-4d5bffc.json)
use an isolated output directory containing a space, which the release
checker now inspects. The checker rejects the build because it is not a
frozen release candidate and still has open requirements and defects.
The GTX startup timeout and the SwiftShader free-drive pause are separate
failures; both first-attempt traces are retained.

The [clean `3f6e302` browser run](../evidence/recovery-20261207/webgl-attribution-3f6e302.json)
passed 678 implementation tests and the isolated build checks. Two GTX 745
cases timed out before the fence check. Both traces identified Babylon's
engine-owned `rgbdDecode` pass as the first pending effect. SwiftShader
passed startup but paused in both driving cases. The traces identify what
the readiness check observed, not how long the GPU spent compiling.

The [excerpt stop regression](../evidence/recovery-20261207/excerpt-stop-296fa19.json)
passed on clean `296fa19` without changing the coverage or boarding rules.
The standard browser suite still failed on both renderers: two GTX startup
timeouts and one SwiftShader race pause. The isolated build is not a
release candidate. The budget check inside this run audited the wrong
output directory; do not use it as evidence for the isolated build.

On [clean `e8f68e3`](../evidence/recovery-20261207/startup-readiness-e8f68e3.json),
the isolated build passed its own static budget check. Four standard
Chromium cases passed on the GTX 745, but the SwiftShader race paused
on the simulation clock check. Startup instrumentation did not modify
the scene-ready test, GPU fence requirement, or movement assertions.

The [clean `5d7c782` verification](../evidence/recovery-20261207/groundwork-5d7c782.json)
records 661 implementation tests, 59 Python tests and byte-identical
repeated world compiles. Default Chromium passed all three cases on the
GTX 745; on SwiftShader the driving case stopped at the safety pause.
Both opt-in pilot runs reached the menu, but neither passed the unchanged
drive-and-reload gate. The GTX crossed the seam but stopped 2.52 m short
of the minimum test distance. SwiftShader paused before the seam. The
release check remains closed; the checkpoint is on the development branch.

The [Calgary junction build](../evidence/recovery-20261207/calgary-town-junctions.json)
passed 94 geodata tests and produced identical offline outputs with and
without a warm cache. It adds source evidence, not drivable roads.

The [BC and Alberta crossing build](../evidence/recovery-20261207/calgary-provincial-crossings.json)
passed 97 geodata tests and produced byte-identical outputs on repeat. The
audit preserves the Cypress height blockers and identifies nine contacts on
the Calgary approach. The runtime assets are unchanged.

The [version-2 structure build](../evidence/recovery-20261207/calgary-structure-overlaps.json)
passed all 101 geodata tests and produced byte-identical cold and cached
builds. Only the scan and its manifest entry differ from version 1.
The [first Calgary contact sample](../evidence/recovery-20261207/calgary-connector-structure-returns.json)
read 9.43 MB of a 315.28 MB cloud. Its results are native return counts,
not evidence of surveyed road height or collision. No runtime assets or
playable distance changed.

## Two-tile streaming pilot

[Clean `1b71830`](../evidence/recovery-20261207/stream-surfaces-1b71830.json)
passed four default and two opt-in cases on each of GTX 745 and SwiftShader.
The missing-tile case verified the error and Retry before warmup. The
successful GTX case still took about 22 seconds from first draw to scene
readiness; the first pending effect belonged to the sky material. The
readiness and GPU fence checks remain intact. Earlier failures stay open.

The [same default build on two CPU cores](../evidence/recovery-20261207/swiftshader-constrained-1b71830.json)
failed both SwiftShader driving cases. The reports preserve startup and
stall diagnostics separately from the ordinary local passes.

[Startup diagnostics on `3494cbc`](../evidence/recovery-20261207/pilot-startup-3494cbc.json)
reproduced the opt-in GTX startup failure during Babylon scene readiness,
after successful tile installation and before the fence. SwiftShader
passed seam crossing and reload, and four default Chromium scenarios
passed locally on each renderer. This identifies a phase, not a fix.

[Flush experiment on `69a906f` plus local changes](../evidence/recovery-20261207/pilot-flush-69a906f.json):
the GTX 745 passed the seam and reload case; SwiftShader reached the menu
but failed at the start of driving when a 250.1 ms gap triggered the
existing safety pause. The flush change was not retained.

[Tile-frame verification on `1c362c2`](../evidence/recovery-20261207/tile-frames-1c362c2.json)
binds separate default and opt-in builds to clean source. Four default
Chromium cases passed on each local renderer. SwiftShader passed the
tile-frame seam and reload test; the GTX 745 hit a startup timeout and
passed on an unchanged retry. Neither the first failure nor any hosted
SwiftShader failure is cleared. The [inspected GTX frame](../evidence/recovery-20261207/tile-frames-1c362c2-seam-gtx.jpg)
shows the car past the seam; terrain and markings are still provisional.

The [development retest](../evidence/recovery-20261207/world-pilot-retest.json)
records both generated asset requests, a real keyboard drive across the
32 m seam, a shared origin translation and four wheels grounded on tile 2.
Earlier builds failed at reload or earlier. The bounded restore retest
passed on GTX 745 and SwiftShader. It does not verify the rest of the
7.914 km mesh, a national tangent-frame rotation or any release gate.

The clean `89df3ec` default build passed all four production Chromium
scenarios and a short live Minimum cockpit drive on both renderers. The
default and opt-in build hashes and failed traces are recorded separately.
The short runs do not establish performance or soak acceptance.
Hosted SwiftShader failed the two driving cases on that commit, before any
reload or rival release. Retain the [hosted and local evidence](../evidence/recovery-20261207/world-pilot-retest.json)
as separate results.

The [next highway window](../evidence/recovery-20261207/opening-seam-elevation.json)
is source evidence for G02, G03 and G22 only. The compiler now reports
crossings that a highway-only profile misses. No worklist, LiDAR return
or candidate elevation has been admitted to the game's road collision.

[Offline tooling verification](../evidence/recovery-20261207/structure-crossings-6655fc9.json)
identifies the clean checkpoint and the cache-hit byte comparison. Its
static and register audits pass; its release check fails as required.
[Two-core SwiftShader investigation](../evidence/recovery-20261207/swiftshader-two-core.json)
preserves both failed unchanged driving cases and two rejected experiments.
These separate runs are not performance certification of the new build.

## Physical GPU development retest

`0e915cd` passed the real race on hardware but failed it in
[GitHub Actions 47996808904](https://github.com/Sighton-GH/transcanada-race/actions/runs/47996808904)
on SwiftShader. The clock paused at 0.858 s, before any rival was released,
after a 316.7 ms presentation interval. A local software run on `e73fb68`
also stopped at 0.908 s after a 300 ms gap. On `a3e56dd`, switching to the
new cockpit mirrors on hardware produced a separate 1,016.6 ms interruption.
See the [failure records](../evidence/recovery-20261207/software-and-cockpit-interruptions.json).
The [new opening image](../evidence/recovery-20261207/a3e-coastal-menu.jpg)
shows the entire car, but the trees are still sparse and the shoulder visibly
angular. No photorealism or performance criterion is accepted here.

An additional [campaign browser run](../evidence/recovery-20261207/a64-campaign-browser.json)
used the same clean `a64ea4f` game build with an external worktree test. On the
GTX 745, the player drove 24.55 m, two rivals moved, all 15 rival IDs survived
pause/save/reload, and the run ID was preserved. The opening HUD nevertheless
ranked the player 13th while all opponents were queued. The
[start trace](../evidence/recovery-20261207/a64-grid-before.log) is a failure
of opening standings, not evidence that the whole campaign passed.

A separate [free-drive recording](../evidence/recovery-20261207/a64-drive-av.webm)
captures the actual game canvas and its post-compressor Web Audio output from
that build, at Minimum quality with music off. The keyboard drive reached
17.76 m/s before braking. FFmpeg decoded 864 x 540 VP8 video and 48 kHz stereo
Opus audio (299,520 channel samples; mean -28.9 dBFS, peak -18.4 dBFS).
The [sampled frames](../evidence/recovery-20261207/a64-drive-contact.jpg)
show the car moving past the service point and visibly repetitive vegetation.
The non-silent waveform does not establish timbre, mix quality or AV sync.

The [hardware retest](../evidence/recovery-20261207/after-a64ea4f.json) binds the
clean source tree, lockfile, built assets, raw browser report and exported files.
On `a64ea4f`, all three tests passed on the GTX 745, including the real drive,
replay transfer, photo export and reload. The static artifact audit also passed;
no deployment was performed. A 41-second browser suite is not a two-hour soak.
The [national overlay audit](../evidence/recovery-20261207/refined-overlay-audit.json)
is an offline comparison, not evidence of driving on national geometry.

## Before the hardware repair

This checkpoint is development investigation evidence only. It is not release evidence, not a full-suite result and not a driving, deployment or national-coverage success.

| Exact scope | Observed result | Limit |
|---|---|---|
| `origin/main` `60276d9e94c20171887eed03acaee4bd05c6d84e`; [GitHub CI run 47970559291](https://github.com/Sighton-GH/transcanada-race/actions/runs/47970559291) | 506 implementation tests and all three Chromium SwiftShader cases passed | Exact-main software-rendered CI evidence only; not representative hardware, national coverage or release acceptance |
| `dev/national-recovery-2026-12-07` at `52b9049`; scoped `fc8ec04` integration result | Excluded national source restored while preserving historical failing evidence; 67 tests in 8 files passed across geodesy, loader/provenance, wiper and whole-source-walk scope | No national promotion and no full-suite pass |
| Clean local source `8451d116b494670380fac331b9bc42816340a442`; build `56c904d446f119caa49c874b7aaaca36bc188cef65886f60336408679d1419f5` | All three standard cases timed out before readiness on headed, sandboxed GTX 745 Chromium 143 | Contrary to the software-rendered CI result; no driving success |
| Separate instrumented physical-GPU reproduction | 159 draw calls measured, then the warmup fence remained unsignaled for 10 s | Direct fence observation only; no final cause certified |
| Separate instrumented menu-reaching run | Visual review found a visibly false interior white divider at the two-lane 9.2 m spawn | One visual observation; no reliable readiness, art or performance acceptance |

The validated matching Node 24.22.3 runtime path was `/home/bryan/.npm/_npx/3d6123f67c8f9b45/node_modules/node-linux-x64/bin`, and `npm ci` preserved the lockfile. Headed GTX acceleration was real but does not constitute performance acceptance. Playable coverage remains 7,913.866 m; zero release gates are certified and all 448 atomic obligations remain open. TCR-021 is open in [the issue register](issues.json). Evidence: [before.json](../evidence/recovery-20261207/before.json), [browser-before.json](../evidence/recovery-20261207/browser-before.json), [fence-timeout.log](../evidence/recovery-20261207/fence-timeout.log), [build-8451d11.log](../evidence/recovery-20261207/build-8451d11.log) and [instrumented-menu.jpg](../evidence/recovery-20261207/instrumented-menu.jpg).

The older records below are historical exact-build evidence. Words such as “latest” in those records refer only to their original checkpoint and are not silently current status.

Historical note retained from the prior checkpoint: the then-latest independently inspected production run tested clean commit `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`. Its 256 implementation tests and browser bootstrap passed; actual driving failed at 0 m with zero physical ticks and a safety pause. The exact failed build, images and diagnostic limitations are recorded below. Later working-tree repairs are not covered by that run.

## Historical executed implementation checks

`evidence/local-integration-tests.json` contains raw Vitest results. `evidence/local-integration-context.json` records their scope, environment, base SHA, dirty-worktree status and build hash. `evidence/local-build.log` is the production build log. Passing type/lint/unit/build/budget checks is not proof of finished visuals, browser driveability or a complete national route.

Vehicle calibration and actual Rapier CPU measurements are recorded in `assets/vehicle-reference-data`. The benchmark is a synthetic Node fixture, not desktop browser/GPU performance or a long-session soak. Campaign and geographic modules have their scoped tests under `tests/`; the coverage documents explicitly identify unimplemented production content.

## Historical local browser limitation and actual CI execution

Historical local limitation record: Playwright's standard Chromium downloads returned 403/400 in the local execution environment. An official Chrome binary 158.0.8127.107 was acquired, but launch aborted before a page opened with `process_singleton_posix.cc: socket() failed: Operation not permitted`. Both connected and cloud browsers failed to reach the execution container's localhost preview. At that checkpoint, this local limitation persisted; actual production Chromium execution and rendered screenshots were later obtained on GitHub runners, with the failures preserved below. Successful driving and audio audition were not established by that record.

`.github/workflows/verify.yml` uses an ordinary standard GitHub runner on the existing public repository, exact locked dependencies, actual production-preview tests, and bounded screenshots/reports in workflow logs. It has no paid runner, cache or artifact-upload step, performs no deployment and uses read-only repository permissions. The run, exact source/build and observed result must accompany each browser claim. The existence of `tests/browser/game.spec.ts` alone establishes no result.

## Release binding

The frozen code candidate C and later evidence commit E have separate identities under `docs/AUDIT-EVIDENCE-PROTOCOL.md`. Historical CI records below identify their tested source SHA and build. They do not turn a partial test into a whole-gate PASS, certify later source/assets, or provide final release authorization. `npm run release:check` remains the mandatory fail-closed release decision.

## First actual production-browser run

GitHub run47913811541, job146958108005, executed on exact main commit `a514370daf2ce23ef1f1be1e55f1c60f03129a51`. Clean npm install and `npm run verify` passed. Chromium installed successfully. The production bootstrap/ten-car garage/quality/source-attribution/no-external-request test passed; the drive/pause/replay/save test failed because a frame interruption triggered the250ms safety pause before movement. Raw logs, JSON and SHA-verified rendered images are under `evidence/ci-a514370/`.

Independent visual inspection of `01-menu.jpg` found terrain obscuring the car up to its roof. This is a material visual and collision defect, not an accepted art style. The exact shared collision mesh substantiated it:3,155 road probes intersected terrain up to7.504m above the road. Subsequent locally refined terrain and source-backed16m start approach have zero violations in9,915 ray probes, and all ten cars can settle and launch from canonical chainage0. At that point, actual browser reinspection of the repair was pending.

The run used Chromium/ANGLE/SwiftShader software rendering. The old diagnostic `fps:60` value was an engine default because the manual rendering loop omitted normal beginFrame/endFrame calls; it is explicitly **not a benchmark**. The repair added that lifecycle, recorded actual presented-frame intervals and warmed the scene with the authoritative clock paused. Functional retesting used the real Minimum preset on this software renderer; the stall threshold and physics were unchanged. High-end hardware, all-region visuals and finished-art acceptance remain open.

The eventual candidate must be clean and immutable, and every PASS must identify that exact SHA and asset hashes. Any later shared-system or asset change invalidates affected acceptance evidence. `npm run release:check` fails closed while mandatory requirements or defects are open.

## Second actual production-browser run and subsequent repair

GitHub run `47916368213`, job `146967245031`, tested exact commit `9b2317e9668b10f8d95580afce3d55994506c699`. Install, all 171 implementation tests, production build and artifact checks passed. Chromium bootstrap/garage/quality/attribution passed again. The driving test still failed: one physical tick ran (0.008333 seconds), movement remained 0 m, a 1,066.7 ms rendered-frame interval was reported, and the unchanged 250 ms clock-safety rule paused the game. The renderer's interval was not an independent record of the precise clock interval that caused the pause. Its later pause/photo/replay/reload assertions were not reached. The raw reports, exact build manifest, logs and SHA-verified captures are preserved in `evidence/ci-9b2317e/`.

Root visually reviewed all four captures. The car is no longer buried under the ground, but the road/body rendering is defective and the car/terrain art does not meet finished visual acceptance. The ordinary vehicle bodies and pursuit visuals added afterward are not present in this historical run. The two UI captures retain readable menus and the ten-car garage; the driving/failure captures show the safety-pause dialog, not successful driving.

The engine reported approximately 2.12 FPS in the menu trace and 3.04 FPS after the driving failure on SwiftShader at 1080×675 and 864×540 internal resolutions. Those short, interaction-heavy traces are not a steady-state benchmark or representative GPU evidence. They prompted explicit per-draw CPU timing and active-mesh/draw-call diagnostics for the next run.

Follow-up geometry inspection found opposite winding conventions between source/collision geometry and Babylon's left-handed rendering. Road strips and car body panels needed visual reversal; native raster rows required coordinate-based upward orientation instead. Duplicated adaptive terrain vertices also had normal discontinuities up to 76.7258°. The independent actual-geometry suite preserved every triangle, fixed upward normals and reduced coincident normal differences to about 0.0000021° in that record. Vehicle batching preserved the 26 tested model variants and their rigs. See `evidence/RENDER-GEOMETRY-AUDIT.md`; this is geometry evidence, not GPU or visual acceptance.

The follow-up runtime also prevented ordinary render calls during asynchronous warmup and waited for submitted WebGL work before resuming the authoritative clock. The earlier browser script could send throttle after diagnostic mode changed but before warmup enabled controls. The revised script waited for the start dialog to close and campaign pause to clear; movement and elapsed-time assertions remained unchanged. Diagnostics exposed `resuming` and `readyToDrive` explicitly. No stall threshold, physics rate, geography or release requirement was weakened.

The combined local verification on the dirty checkout based on `85d918bf2a4e127efad13b91a7238802ba925d2d` passed 252 tests, type checking, lint, build, static budget and register-integrity checks. Its build hash was `c59704695a6f655912b1801f685cd72f70bdd601256f0d5449220cebb49fdf79`. At that checkpoint it remained development evidence; all 76 mandatory parents and 448 atomic obligations remained open, and the repaired runtime still required actual-browser execution.

Before freezing that runtime, a separate adversarial actor review found three defects missed by the initial flat-road tests: far simulation overestimated horizontal motion on slopes, far vehicles retained stale pitch and lost road clearance through changing grades, and aircraft terrain preview did not span their physical stopping distance. Those defects were repaired and 58 scoped regressions passed. The sloped tests retain intentional roll/clearance in both directions through real Rapier promotion; the aircraft stops before the verified terrain boundary with acceleration still bounded at 3.5 m/s². Original failing results and exact before/after measurements are in `evidence/WORLD-ACTOR-INDEPENDENT-AUDIT.md` and accompanying JSON. The full-project 252-test build above predated these final three repairs; at that point, a next clean CI run was required to verify the combined frozen version.

## Third actual production-browser run: independently inspected failure

[GitHub run 47921605396](https://github.com/Sighton-GH/transcanada-race/actions/runs/47921605396), [job 146985819595](https://github.com/Sighton-GH/transcanada-race/actions/runs/47921605396/job/146985819595), tested clean source commit `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`, build hash `e46a58b40d24240f1b50a63b00044ca080e3b7dd0dcc6a22fd6648df6f6b8166`. The job failed. The report records a 52.766-second Chromium test run beginning at 2026-12-07 21:22:03 UTC, with one passing and one failing test, no retries, skips or flaky results.

| Executed scope | Observed result | Limit |
| --- | --- | --- |
| Type checking, lint, production build, static budget and register integrity | Passed | These checks do not certify gameplay, art or national coverage. |
| Vitest implementation suite | 24 files, 256 tests passed | This includes the combined frozen actor repairs; it does not replace actual-browser inspection. |
| Production bootstrap, ten-car garage, quality controls, attribution and no external requests | Passed | The assertions cover the interactions and requests exercised by this test. |
| Production free driving on Minimum | Failed | Expected distance increase greater than 1 m; observed 0 m. Final elapsed time and physical-tick count are both zero; one safety stall is recorded. |
| Later manual pause, photo, replay, save and reload assertions in the driving test | Not reached | The first distance assertion stopped the test. Their presence in the source is not evidence of execution. |
| Firefox, WebKit, representative hardware GPU and long-session soak | Not run | Chromium uses ANGLE/SwiftShader software rendering on the standard runner. |

Raw workflow logs, build manifest, browser report and captures are under `evidence/ci-67ff426/`. `inspection-or-audit.json` records the independent source/visual inspection, file SHA-256 values, per-test attachment hashes and trace calculations. All eight bounded payloads in the workflow log were independently decoded and matched against their declared hashes, lengths and preserved local bytes. The raw report contains a distinct `final-observed-state` attachment for each test; selecting solely by attachment filename can overwrite one test's state with the other. This audit selects them by test title. The report references a runner-local `trace.zip`, but that ZIP was not retrieved or inspected.

### Visual findings

Independent inspection of the actual `01-menu.jpg` confirmed that the vehicle was opaque and above the road in that capture. Its body and glazing remain a blocky unfinished approximation. The asphalt shows strong directional bands and grooves; the hills have conspicuous parallel bands; the shoulder is a large bright gray strip. These visible defects keep finished-art acceptance open. The captured `03-driving.jpg` shows the safety-pause dialog over a blurred scene, not successful driving or a motion-quality inspection. Neither the readable UI nor a passing bootstrap test establishes G15/G23 acceptance.

### Timing findings and remaining uncertainty

The final driving state has `clockSteps: 0`, `simulationSeconds: 0`, `stalls: 1` and `campaign.paused: true`. The source clock rejects an excessive post-resume interval before it takes a physical step. This identifies scheduling/rendering interruption as the immediate reason the run never moves; traction and vehicle-energy calculations did not execute. The browser test already waits for the start dialog to close and the campaign to become unpaused before pressing the throttle.

Two diagnostic fields need careful interpretation. The single 950 ms `frameMs` sample spans the prior ordinary draw and paused warmup because `lastRender` is not reset on resume; warmup draws bypass that timestamp. It is not an independently captured value of the clock interval rejected by the safety rule. The reported `drawCalls` values, 5,096 in bootstrap and 3,884 after the driving failure, are cumulative counters. In the pinned Babylon 9.38.1 source, `SceneInstrumentation` resets that counter, while ordinary engine `beginFrame`/`endFrame` calls do not. The app did not instantiate that instrumentation in this tested commit.

For the last 20 chase-mode submissions, JavaScript draw time has a median of 2.85 ms and a range of 2–8.2 ms. The 19 spacings between their CPU-side completion timestamps have a median of 243.1 ms and a range of 103.6–408.2 ms. These traces include warmup and paused rendering. They show substantial time outside the measured draw body, but do not isolate WebGL completion from unmeasured update/UI work, browser scheduling or compositor presentation. The short engine FPS readings—approximately 1.684 for the Low menu and 4.146 after the Minimum driving failure—are descriptive diagnostics, not a steady-state or hardware-GPU benchmark.

Source review also finds that Minimum retains PBR terrain, road, water and car shaders, and that Auto ignores samples above 250 ms. The latter can prevent severe slow frames from contributing to downscaling, but this failed test explicitly selected Minimum. Neither observation alone identifies the expensive layer. Warmup can drain startup work; it cannot guarantee that subsequent rendering fits the unchanged stall interval.

### Follow-up prepared after the tested commit

`src/render/profile-rendering.ts` provides a paused, exclusive diagnostic: warmup, three measured draws with explicit WebGL completion per baseline and per disabled actual layer, then complete restoration of local node enable states. It records submission time, completion wait, per-draw counters, active meshes/indices and the exact renderer/quality scope. It has no simulation-clock access and is not a quality preset. Nine focused local tests passed, along with type checking and scoped lint, including restoration after warmup/draw/fence/pause-lock failures and nested disabled-parent states. They use NullEngine and a stub completion fence, so establish orchestration only. At that checkpoint, browser integration and actual completion measurements required the next frozen CI build.

The independent controller integration review subsequently reproduced two lock defects: a previously started key remap could reapply settings during a pending profile, and a profile could start while photo mode awaited audio suspension. Both were corrected. Fourteen new controller regressions cover those paths, unchanged snapshots, blocked actions/settings/ticks, interrupted and failed measurements, no automatic clock resume, and exact rejected-clock-interval reporting. The combined focused run passed 46 tests across the controller and helper files, followed by type checking, scoped lint and whitespace checks. `evidence/render-profile-integration-audit.json` preserves the original two failures, corrected results, reviewed source hashes and test limitations. These are local development checks with renderer/audio doubles, not an actual rendering or driving result.

The corrective sequence recorded at that time was to measure completion and remaining update/presentation costs, repair the demonstrated rendering/material cost, separate warmup from active-frame statistics, and rerun the unchanged movement/time and lifecycle assertions. The 120 Hz simulation, 250 ms safety pause, 1:1 geography, collision surfaces and mandatory acceptance criteria remain binding. New materials, audio and diagnostics in the then-current working tree required new exact-build evidence; this historical run certifies none of those changes and closes no issue or mandatory criterion.
