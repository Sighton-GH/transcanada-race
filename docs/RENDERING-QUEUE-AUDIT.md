# Render submission and road culling recovery

Scope: G01, G04, G15, G16, G19, G22, G23 and G31 remain open. This is an implementation checkpoint, not release or visual acceptance.

## Observed failure

The exact `acb3a7a533a32ad528b49fdd56bc8a88889b0fcf` production build ran in [workflow 47946939164](https://github.com/Sighton-GH/transcanada-race/actions/runs/47946939164). All 318 unit tests passed. Two actual Chromium scenarios passed; driving failed. The camera audio startup exception is repaired: there were zero page errors and 66 actual fixed steps (0.55 seconds). A 383.4 ms interruption triggered the unchanged 250 ms safety pause. The requested >1 metre displacement did not occur. Later photo/replay/save/reload assertions were not reached.

Raw log and all nine base64 evidence payloads are retained in `evidence/ci-run-47946939164-job-147074759671.log`; the accompanying summary identifies exported paths and CI-provided hashes. Minimum-preset 864×540 completed-frame samples are roughly 180–260 ms in this software renderer, despite 2–3 ms submission calls. These are SwiftShader observations, not measured desktop hardware targets.

## Changes

The normal WebGL renderer permits one outstanding command-stream fence. Subsequent animation tasks check its status once with a zero timeout. While unsignaled, they skip submission of another obsolete visual frame; input, simulation, audio, and UI continue through their unchanged loop. The fence is deleted on completion, context loss, failure, timeout, disposal, or after paused warmup has separately drained the command stream. Timing and deferred-frame counters remain available in diagnostics. This bounds backlog; it does not make a GPU faster or claim presentation timing.

The WebGL drawing buffer is no longer retained after presentation. Photo capture still calls `toBlob` immediately after drawing, in the same task. Actual browser capture remains a required regression check.

Roads, shoulders and road markings now use the same 600-metre spatial partitioning as the terrain. Every original triangle and metre-scaled texture coordinate is retained. Whole-route bounds no longer force submission of every distant bend and marking. Source positions, geographic scale, collider buffers, simulation, essential markings and the safety-pause threshold are unchanged. The existing geometry suite verifies exact triangle/attribute preservation and coherent coincident normals. Layer profiling includes all partitioned road meshes.

The protocol follows [WebGL 2 sync-object semantics](https://registry.khronos.org/webgl/specs/latest/2.0/#3.7.14): the browser must regain its event loop before a new fence can become signaled; polling never waits synchronously. The paused diagnostic still uses an independently awaited fence rather than treating Chromium `finish()` as completion.

## Verification and limits

An isolated worktree based on `9ba3b53804befbb612e9f03bcc3d546afbd4acce` passed type checking, lint, 325 tests across 32 files, the production build, static distribution budget and requirement-register integrity. The exact dirty-worktree source hashes, build manifest, build hash and raw output are under `evidence/render-queue-*`. Seven new mock-stream tests verify bounded submission, nonblocking polling, cleanup, failures, timeout and bounded telemetry. They are not GPU benchmarks.

The new candidate must run the original production-browser movement, pause, replay, photo and reload assertions, retain actual screenshots and repeat the completed-render profiles. Do not weaken the assertions or the 250 ms simulation safeguard to obtain a pass. No release gate is certified by this checkpoint.
