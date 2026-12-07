# Release evidence

**PRE-RELEASE. No mandatory release gate is certified.**

The latest independently inspected production run tested clean commit `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`. Its 256 implementation tests and browser bootstrap passed; actual driving failed at 0 m with zero physical ticks and a safety pause. The exact failed build, images and diagnostic limitations are recorded below. Later working-tree repairs are not covered by that run.

## Executed implementation checks

`evidence/local-integration-tests.json` contains raw Vitest results. `evidence/local-integration-context.json` records their scope, environment, base SHA, dirty-worktree status and build hash. `evidence/local-build.log` is the production build log. Passing type/lint/unit/build/budget checks is not proof of finished visuals, browser driveability or a complete national route.

Vehicle calibration and actual Rapier CPU measurements are recorded in `assets/vehicle-reference-data`. The benchmark is a synthetic Node fixture, not desktop browser/GPU performance or a long-session soak. Campaign and geographic modules have their scoped tests under `tests/`; the coverage documents explicitly identify unimplemented production content.

## Local browser limitation and actual CI execution

Playwright's standard Chromium downloads returned 403/400 in the local execution environment. An official Chrome binary 158.0.8127.107 was acquired, but launch aborts before a page opens with `process_singleton_posix.cc: socket() failed: Operation not permitted`. Both connected and cloud browsers failed to reach the execution container's localhost preview. This local limitation persists; actual production Chromium execution and rendered screenshots have since been obtained on GitHub runners, with the failures preserved below. Successful driving and audio audition have not been established.

`.github/workflows/verify.yml` uses an ordinary standard GitHub runner on the existing public repository, exact locked dependencies, actual production-preview tests, and bounded screenshots/reports in workflow logs. It has no paid runner, cache or artifact-upload step, performs no deployment and uses read-only repository permissions. The run, exact source/build and observed result must accompany each browser claim. The existence of `tests/browser/game.spec.ts` alone establishes no result.

## Release binding

The frozen code candidate C and later evidence commit E have separate identities under `docs/AUDIT-EVIDENCE-PROTOCOL.md`. Historical CI records below identify their tested source SHA and build. They do not turn a partial test into a whole-gate PASS, certify later source/assets, or provide final release authorization. `npm run release:check` remains the mandatory fail-closed release decision.

## First actual production-browser run

GitHub run47913811541, job146958108005, executed on exact main commit `a514370daf2ce23ef1f1be1e55f1c60f03129a51`. Clean npm install and `npm run verify` passed. Chromium installed successfully. The production bootstrap/ten-car garage/quality/source-attribution/no-external-request test passed; the drive/pause/replay/save test failed because a frame interruption triggered the250ms safety pause before movement. Raw logs, JSON and SHA-verified rendered images are under `evidence/ci-a514370/`.

Independent visual inspection of `01-menu.jpg` found terrain obscuring the car up to its roof. This is a material visual and collision defect, not an accepted art style. The exact shared collision mesh substantiated it:3,155 road probes intersected terrain up to7.504m above the road. Subsequent locally refined terrain and source-backed16m start approach have zero violations in9,915 ray probes, and all ten cars can settle and launch from canonical chainage0. Actual browser reinspection of the repair is pending.

The run used Chromium/ANGLE/SwiftShader software rendering. The old diagnostic `fps:60` value was an engine default because the manual rendering loop omitted normal beginFrame/endFrame calls; it is explicitly **not a benchmark**. The repair adds that lifecycle, records actual presented-frame intervals and warms the scene with the authoritative clock paused. Functional retesting uses the real Minimum preset on this software renderer; the stall threshold and physics are unchanged. High-end hardware, all-region visuals and finished-art acceptance remain open.

The eventual candidate must be clean and immutable, and every PASS must identify that exact SHA and asset hashes. Any later shared-system or asset change invalidates affected acceptance evidence. `npm run release:check` fails closed while mandatory requirements or defects are open.

## Second actual production-browser run and subsequent repair

GitHub run `47916368213`, job `146967245031`, tested exact commit `9b2317e9668b10f8d95580afce3d55994506c699`. Install, all 171 implementation tests, production build and artifact checks passed. Chromium bootstrap/garage/quality/attribution passed again. The driving test still failed: one physical tick ran (0.008333 seconds), movement remained 0 m, a 1,066.7 ms rendered-frame interval was reported, and the unchanged 250 ms clock-safety rule paused the game. The renderer's interval was not an independent record of the precise clock interval that caused the pause. Its later pause/photo/replay/reload assertions were not reached. The raw reports, exact build manifest, logs and SHA-verified captures are preserved in `evidence/ci-9b2317e/`.

Root visually reviewed all four captures. The car is no longer buried under the ground, but the road/body rendering is defective and the car/terrain art does not meet finished visual acceptance. The ordinary vehicle bodies and pursuit visuals added afterward are not present in this historical run. The two UI captures retain readable menus and the ten-car garage; the driving/failure captures show the safety-pause dialog, not successful driving.

The engine reported approximately 2.12 FPS in the menu trace and 3.04 FPS after the driving failure on SwiftShader at 1080×675 and 864×540 internal resolutions. Those short, interaction-heavy traces are not a steady-state benchmark or representative GPU evidence. They prompted explicit per-draw CPU timing and active-mesh/draw-call diagnostics for the next run.

Follow-up geometry inspection found opposite winding conventions between source/collision geometry and Babylon's left-handed rendering. Road strips and car body panels needed visual reversal; native raster rows required coordinate-based upward orientation instead. Duplicated adaptive terrain vertices also had normal discontinuities up to 76.7258°. The independent actual-geometry suite now preserves every triangle, fixes upward normals and reduces coincident normal differences to about 0.0000021°. Vehicle batching preserves the 26 tested model variants and their rigs. See `evidence/RENDER-GEOMETRY-AUDIT.md`; this is geometry evidence, not GPU or visual acceptance.

The next runtime also prevents ordinary render calls during asynchronous warmup and waits for submitted WebGL work before resuming the authoritative clock. The earlier browser script could send throttle after diagnostic mode changed but before warmup enabled controls. It now waits for the start dialog to close and campaign pause to clear; movement and elapsed-time assertions remain unchanged. Diagnostics expose `resuming` and `readyToDrive` explicitly. No stall threshold, physics rate, geography or release requirement was weakened.

The combined local verification on the dirty checkout based on `85d918bf2a4e127efad13b91a7238802ba925d2d` passed 252 tests, type checking, lint, build, static budget and register-integrity checks. Its build hash was `c59704695a6f655912b1801f685cd72f70bdd601256f0d5449220cebb49fdf79`. It remains development evidence; all 76 mandatory parents and 448 atomic obligations remain open, and the repaired runtime still requires actual-browser execution.

Before freezing that runtime, a separate adversarial actor review found three defects missed by the initial flat-road tests: far simulation overestimated horizontal motion on slopes, far vehicles retained stale pitch and lost road clearance through changing grades, and aircraft terrain preview did not span their physical stopping distance. Those defects were repaired and 58 scoped regressions passed. The sloped tests retain intentional roll/clearance in both directions through real Rapier promotion; the aircraft stops before the verified terrain boundary with acceleration still bounded at 3.5 m/s². Original failing results and exact before/after measurements are in `evidence/WORLD-ACTOR-INDEPENDENT-AUDIT.md` and accompanying JSON. The full-project 252-test build above predates these final three repairs; the next clean CI run must verify the combined frozen version.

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

Independent inspection of the actual `01-menu.jpg` confirms that the vehicle is now opaque and above the road. Its body and glazing remain a blocky unfinished approximation. The asphalt shows strong directional bands and grooves; the hills have conspicuous parallel bands; the shoulder is a large bright gray strip. These visible defects keep finished-art acceptance open. The captured `03-driving.jpg` shows the safety-pause dialog over a blurred scene, not successful driving or a motion-quality inspection. Neither the readable UI nor a passing bootstrap test establishes G15/G23 acceptance.

### Timing findings and remaining uncertainty

The final driving state has `clockSteps: 0`, `simulationSeconds: 0`, `stalls: 1` and `campaign.paused: true`. The source clock rejects an excessive post-resume interval before it takes a physical step. This identifies scheduling/rendering interruption as the immediate reason the run never moves; traction and vehicle-energy calculations did not execute. The browser test already waits for the start dialog to close and the campaign to become unpaused before pressing the throttle.

Two diagnostic fields need careful interpretation. The single 950 ms `frameMs` sample spans the prior ordinary draw and paused warmup because `lastRender` is not reset on resume; warmup draws bypass that timestamp. It is not an independently captured value of the clock interval rejected by the safety rule. The reported `drawCalls` values, 5,096 in bootstrap and 3,884 after the driving failure, are cumulative counters. In the pinned Babylon 9.38.1 source, `SceneInstrumentation` resets that counter, while ordinary engine `beginFrame`/`endFrame` calls do not. The app did not instantiate that instrumentation in this tested commit.

For the last 20 chase-mode submissions, JavaScript draw time has a median of 2.85 ms and a range of 2–8.2 ms. The 19 spacings between their CPU-side completion timestamps have a median of 243.1 ms and a range of 103.6–408.2 ms. These traces include warmup and paused rendering. They show substantial time outside the measured draw body, but do not isolate WebGL completion from unmeasured update/UI work, browser scheduling or compositor presentation. The short engine FPS readings—approximately 1.684 for the Low menu and 4.146 after the Minimum driving failure—are descriptive diagnostics, not a steady-state or hardware-GPU benchmark.

Source review also finds that Minimum retains PBR terrain, road, water and car shaders, and that Auto ignores samples above 250 ms. The latter can prevent severe slow frames from contributing to downscaling, but this failed test explicitly selected Minimum. Neither observation alone identifies the expensive layer. Warmup can drain startup work; it cannot guarantee that subsequent rendering fits the unchanged stall interval.

### Follow-up prepared after the tested commit

`src/render/profile-rendering.ts` provides a paused, exclusive diagnostic: warmup, three measured draws with explicit WebGL completion per baseline and per disabled actual layer, then complete restoration of local node enable states. It records submission time, completion wait, per-draw counters, active meshes/indices and the exact renderer/quality scope. It has no simulation-clock access and is not a quality preset. Nine focused local tests passed, along with type checking and scoped lint, including restoration after warmup/draw/fence/pause-lock failures and nested disabled-parent states. They use NullEngine and a stub completion fence, so establish orchestration only. Browser integration and actual completion measurements require the next frozen CI build.

The independent controller integration review subsequently reproduced two lock defects: a previously started key remap could reapply settings during a pending profile, and a profile could start while photo mode awaited audio suspension. Both were corrected. Fourteen new controller regressions cover those paths, unchanged snapshots, blocked actions/settings/ticks, interrupted and failed measurements, no automatic clock resume, and exact rejected-clock-interval reporting. The combined focused run passed 46 tests across the controller and helper files, followed by type checking, scoped lint and whitespace checks. `evidence/render-profile-integration-audit.json` preserves the original two failures, corrected results, reviewed source hashes and test limitations. These are local development checks with renderer/audio doubles, not an actual rendering or driving result.

The corrective sequence is to measure completion and remaining update/presentation costs, repair the demonstrated rendering/material cost, separate warmup from active-frame statistics, and rerun the unchanged movement/time and lifecycle assertions. The 120 Hz simulation, 250 ms safety pause, 1:1 geography, collision surfaces and mandatory acceptance criteria remain binding. New materials, audio and diagnostics in the current working tree require new exact-build evidence; this historical run certifies none of those changes and closes no issue or mandatory criterion.
