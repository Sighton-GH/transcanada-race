# Release evidence

**PRE-RELEASE. No mandatory release gate is certified.**

## Executed implementation checks

`evidence/local-integration-tests.json` contains raw Vitest results. `evidence/local-integration-context.json` records their scope, environment, base SHA, dirty-worktree status and build hash. `evidence/local-build.log` is the production build log. Passing type/lint/unit/build/budget checks is not proof of finished visuals, browser driveability or a complete national route.

Vehicle calibration and actual Rapier CPU measurements are recorded in `assets/vehicle-reference-data`. The benchmark is a synthetic Node fixture, not desktop browser/GPU performance or a long-session soak. Campaign and geographic modules have their scoped tests under `tests/`; the coverage documents explicitly identify unimplemented production content.

## Actual-browser limitation and continuation

Playwright's standard Chromium downloads returned 403/400 in the execution environment. An official Chrome binary 158.0.8127.107 was acquired, but launch aborts before a page opens with `process_singleton_posix.cc: socket() failed: Operation not permitted`. Both connected and cloud browsers failed to reach the execution container's localhost preview. No rendered screenshot, actual browser drive or audio audition has been falsely recorded as successful.

`.github/workflows/verify.yml` provides a supported next execution route: an ordinary standard GitHub runner on the existing public repository, exact locked dependencies, actual production-preview tests, and bounded screenshots/reports in workflow logs. It uses no paid runner, cache or artifact storage, no deployment and read-only repository permissions. Its execution and findings must be recorded before claiming browser verification. The tests in `tests/browser/game.spec.ts` are executable checks, not evidence until they run.

## Release binding

## First actual production-browser run

GitHub run47913811541, job146958108005, executed on exact main commit `a514370daf2ce23ef1f1be1e55f1c60f03129a51`. Clean npm install and `npm run verify` passed. Chromium installed successfully. The production bootstrap/ten-car garage/quality/source-attribution/no-external-request test passed; the drive/pause/replay/save test failed because a frame interruption triggered the250ms safety pause before movement. Raw logs, JSON and SHA-verified rendered images are under `evidence/ci-a514370/`.

Independent visual inspection of `01-menu.jpg` found terrain obscuring the car up to its roof. This is a material visual and collision defect, not an accepted art style. The exact shared collision mesh substantiated it:3,155 road probes intersected terrain up to7.504m above the road. Subsequent locally refined terrain and source-backed16m start approach have zero violations in9,915 ray probes, and all ten cars can settle and launch from canonical chainage0. Actual browser reinspection of the repair is pending.

The run used Chromium/ANGLE/SwiftShader software rendering. The old diagnostic `fps:60` value was an engine default because the manual rendering loop omitted normal beginFrame/endFrame calls; it is explicitly **not a benchmark**. The repair adds that lifecycle, records actual presented-frame intervals and warms the scene with the authoritative clock paused. Functional retesting uses the real Minimum preset on this software renderer; the stall threshold and physics are unchanged. High-end hardware, all-region visuals and finished-art acceptance remain open.

The eventual candidate must be clean and immutable, and every PASS must identify that exact SHA and asset hashes. Any later shared-system or asset change invalidates affected acceptance evidence. `npm run release:check` fails closed while mandatory requirements or defects are open.

## Second actual production-browser run and subsequent repair

GitHub run `47916368213`, job `146967245031`, tested exact commit `9b2317e9668b10f8d95580afce3d55994506c699`. Install, all 171 implementation tests, production build and artifact checks passed. Chromium bootstrap/garage/quality/attribution passed again. The driving test still failed: one physical tick ran (0.008333 seconds), movement remained 0 m, and a 1,066.7 ms presented-frame interval triggered the unchanged 250 ms safety pause. Its later pause/photo/replay/reload assertions were not reached. The raw reports, exact build manifest, logs and SHA-verified captures are preserved in `evidence/ci-9b2317e/`.

Root visually reviewed all four captures. The car is no longer buried under the ground, but the road/body rendering is defective and the car/terrain art does not meet finished visual acceptance. The ordinary vehicle bodies and pursuit visuals added afterward are not present in this historical run. The two UI captures retain readable menus and the ten-car garage; the driving/failure captures show the safety-pause dialog, not successful driving.

The engine reported approximately 2.12 FPS in the menu trace and 3.04 FPS after the driving failure on SwiftShader at 1080×675 and 864×540 internal resolutions. Those short, interaction-heavy traces are not a steady-state benchmark or representative GPU evidence. They prompted explicit per-draw CPU timing and active-mesh/draw-call diagnostics for the next run.

Follow-up geometry inspection found opposite winding conventions between source/collision geometry and Babylon's left-handed rendering. Road strips and car body panels needed visual reversal; native raster rows required coordinate-based upward orientation instead. Duplicated adaptive terrain vertices also had normal discontinuities up to 76.7258°. The independent actual-geometry suite now preserves every triangle, fixes upward normals and reduces coincident normal differences to about 0.0000021°. Vehicle batching preserves the 26 tested model variants and their rigs. See `evidence/RENDER-GEOMETRY-AUDIT.md`; this is geometry evidence, not GPU or visual acceptance.

The next runtime also prevents ordinary render calls during asynchronous warmup and waits for submitted WebGL work before resuming the authoritative clock. The earlier browser script could send throttle after diagnostic mode changed but before warmup enabled controls. It now waits for the start dialog to close and campaign pause to clear; movement and elapsed-time assertions remain unchanged. Diagnostics expose `resuming` and `readyToDrive` explicitly. No stall threshold, physics rate, geography or release requirement was weakened.

The combined local verification on the dirty checkout based on `85d918bf2a4e127efad13b91a7238802ba925d2d` passed 252 tests, type checking, lint, build, static budget and register-integrity checks. Its build hash was `c59704695a6f655912b1801f685cd72f70bdd601256f0d5449220cebb49fdf79`. It remains development evidence; all 76 mandatory parents and 448 atomic obligations remain open, and the repaired runtime still requires actual-browser execution.

Before freezing that runtime, a separate adversarial actor review found three defects missed by the initial flat-road tests: far simulation overestimated horizontal motion on slopes, far vehicles retained stale pitch and lost road clearance through changing grades, and aircraft terrain preview did not span their physical stopping distance. Those defects were repaired and 58 scoped regressions passed. The sloped tests retain intentional roll/clearance in both directions through real Rapier promotion; the aircraft stops before the verified terrain boundary with acceleration still bounded at 3.5 m/s². Original failing results and exact before/after measurements are in `evidence/WORLD-ACTOR-INDEPENDENT-AUDIT.md` and accompanying JSON. The full-project 252-test build above predates these final three repairs; the next clean CI run must verify the combined frozen version.
