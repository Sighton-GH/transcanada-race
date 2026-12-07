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
