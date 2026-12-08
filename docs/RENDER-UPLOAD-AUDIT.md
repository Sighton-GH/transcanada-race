# Cosmetic upload scheduling and browser recovery

G01, G12, G15, G16, G19, G23 and G31 remain open. This checkpoint repairs further implementation defects; it is not release approval.

## Completed browser observation

[Run 47962569102](https://github.com/Sighton-GH/transcanada-race/actions/runs/47962569102), source `aae1ab9cfa5f370d54f012dcbb2277f5fa5dc407`, passed 325 unit tests and two complete browser scenarios. The third scenario passed movement, active elapsed time, pause, photo-mode entry and full live-state equality through replay scrubbing. It then failed because Save drive remained disabled. Its unsteered W/S path had left the road: the actual screenshot shows the car on the shoulder. Four wheels were grounded, no damage was recorded, and the road-position safeguard correctly rejected the manual save.

Observed state: 64.47695608802066 m travelled, 41.055637448288316 m projected route progress, 623 fixed steps, 5.191666666666714 s elapsed, zero page errors and zero safety pauses. The software-rendered frame median was still 550 ms, p95/p99 800 ms. This establishes a successful scheduling repair, not acceptable frame rate. All raw log payloads, including the driving/photo/replay screenshots and profiles, are retained in `evidence/ci-run-47962569102-job-147128402107.log` with the adjacent structured summary. Save/reload did not execute in that run.

Actual screenshots remain visibly unfinished: sparse vegetation, artificial terrain transitions, low-detail car body and aliasing. The replay controls require scrolling because of the current compact dialog height. These observations are not cleared by geometry/unit tests; separate car and UI repairs continue. The historical images predate the detailed car checkpoint `449430f`.

## Further defect and repair

Independent review showed that limiting draws alone still allowed water/precipitation vertex buffers, dashboard textures, damaged body vertices and actor creation to submit work on every animation update. In warmup, those updates could occur after the completion fence. The renderer now updates only CPU player pose and camera before admission, keeping the spatial-audio listener current. It stages the newest visual state and uploads it only immediately before an admitted draw. Intermediate cosmetic states are discarded; authoritative physics, time, resources, input and audio remain unchanged.

Paused warmup applies staged updates before its preparation draws, then permits no trailing uploads during its final fence. Profiling settles the staged view before taking its exclusive layer snapshot. A cancellable preparation promise rejects on disposal/context loss even if Babylon scene readiness never resolves. Synchronous first-draw failure releases warmup ownership so retry can proceed. Deferred photo requests survive until a draw is admitted.

The independent orchestration suite executes real GameRenderer methods and actual Babylon cameras with explicit upload mocks and a mock command stream. It first reproduced the unresolved readiness/disposal failure, then passed all eight cases after repair; the full queue/fence/profile scope passed31 tests. It does not measure a real GPU.

## Next browser scenario

The smoke driver now reads the same production road geometry and steers through real keyboard events while retaining the original2200 ms throttle/1600 ms brake phases and >1 m/>1 s acceptance assertions. It does not set game position, speed, progress or clock. Safe-save restrictions are unchanged. Keyboard telemetry is attached for diagnosis.

Photo verification now clicks Save photo, saves the actual downloaded PNG, decodes it in the browser, verifies dimensions and nonuniform pixels, and asserts the live snapshot remains frozen. This catches empty capture buffers after removing unnecessary drawing-buffer retention. Pixel statistics do not establish aesthetic quality.

An isolated worktree based on `449430f` passed typecheck, lint,386 tests across40 files, production build, static budget and register integrity. Exact source hashes/build and raw output are in `evidence/render-upload-*`. Actual browser re-execution on the resulting commit is still required. All76 parent requirements and448 atomic criteria remain open.
