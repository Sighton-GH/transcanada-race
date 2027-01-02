# Rendering development evidence and diagnostics

## 7 December 2026 correction — real completion fences

The later clean source `0245976730c7755139833f3c8ab524a0f2a804f0` ran in [CI run 47926258473](https://github.com/Sighton-GH/transcanada-race/actions/runs/47926258473). All 307 implementation tests and two browser scenarios passed; driving failed before physics because the audio listener invoked Babylon's unregistered ray extension. Root inspected its four exported screenshots: surface scans load, while the car and surroundings remain visibly unfinished. Subsequent source reads actual camera world direction without the ray dependency.

**The version-1 probe's completion interpretation was wrong.** [Chromium's implementation](https://chromium.googlesource.com/chromium/src/+/9e818a5aefb3c9cffe78cd1877c32d2ac89584cf/third_party/blink/renderer/modules/webgl/webgl_rendering_context_base.cc) implements `finish()` as a flush. The old `finishWaitMs`/`completedMs` fields do not establish GPU completion; older descriptions below that imply otherwise are superseded by this correction. Raw historical results must remain unchanged and labelled accordingly.

Version 2 explicitly awaits a command-stream fence: `fenceSync`, `flush`, then zero-timeout `clientWaitSync` polling in later browser tasks. This follows the [WebGL 2 synchronization requirements](https://registry.khronos.org/webgl/specs/latest/2.0/). A new sync cannot signal until control returns to the browser event loop. Lost/failed/unknown/timed-out fences reject and always release the sync object. Paused warmup now uses this completion barrier before resuming the authoritative clock. The diagnostic separately records finish API-call time, fence wait/polls/status and total duration. Fence waiting includes event-loop and 4 ms polling costs and does not isolate GPU shader time or compositor presentation.

A bounded diagnostic trace also records clock/physics, visual update, audio, draw submission and HUD CPU durations separately from requestAnimationFrame intervals. Profile eligibility excludes fatal/unready scenes. The 120 Hz simulation, unchanged 250 ms safety rule, quality bounds and original greater-than-1-metre/1-second browser assertions are preserved. Unit tests prove camera-transform/protocol/lifecycle behavior only; new actual-browser and representative-device evidence is still required. The source was reconstructed and retested after the execution interruption described in `WORKSPACE-RECOVERY-2026-12-07.md`.

**Pre-release. Finished visual quality and representative-hardware performance remain open.** The latest inspected browser images are bound to source `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`; they show outward car/road faces but conspicuous road/terrain banding, a bright untextured shoulder and unfinished original car art. That build's driving scenario stopped before its first physics tick. See `RELEASE-EVIDENCE.md` and the exact CI report for the negative result.

## Scanned surface increment

The subsequent surface implementation replaces generated random asphalt/terrain colour noise with unchanged CC0 diffuse, OpenGL normal and packed occlusion/roughness/metalness scans. Nine content-hashed local files, re-encoded to WebP q90, total 3,246,799 bytes from 7,213,677 bytes of source JPEG. `ASSET-LICENSES.md` records authors, primary asset pages, published physical widths and acquisition terms; `assets/art-source/material-register.json` binds every byte to its upstream and local hashes.

Road UVs retain their existing three-metre unit and are converted to the scan's 2.1-metre width. Terrain's 600-metre UV unit converts to the two-metre forest-floor width. The shoulder uses world-projected metre coordinates with the three-metre aggregate scan, so bends and width changes do not stretch it arbitrarily. Vertex positions, road chainage, triangle coverage and collider arrays are unchanged. The generic material scans do not verify Canadian land-cover placement, surveyed shoulder widths or regional visual completeness.

Normal-map and anisotropy detail scale with the existing visual preset; the same diffuse surface and physical material width remain. Wetness changes the asphalt's colour and roughness factors. Deep coastal water is opaque and nonmetallic with water's refractive-index setting; this removes the former uniformly translucent metal-like water material. Complete shoreline, refraction, wave and weather art remain open. There is no visual pass until this exact new source is inspected in the real browser.

`tests/surface-materials.test.ts` verifies all distributed bytes, local hash paths, colour-space/channel assignments, physical scale, variable-width UVs, material quality transitions and disposal of owned resources. The material-object check uses Babylon NullEngine. It cannot validate shader output, pixels, texture appearance or frame time.

## Paused completion-cost diagnostic

The `?diagnostics` harness exposes `profileRendering()` only through the existing diagnostic object. It refuses an active race, unready renderer, in-progress transition, photo/replay mode or concurrent profile. The controller holds an exclusive lock across asynchronous work: normal rendering and scene updates, resume actions, settings changes and key-remapping effects are withheld. The renderer defers resize until the diagnostic completes. The helper never receives or changes the simulation clock.

The diagnostic captures a baseline and then hides one actual scene layer at a time: water, terrain, vegetation, player car, road/markings and sky. Each variant warms the existing material/view, drains submitted WebGL work, and records three requestAnimationFrame-separated draws. Every draw records CPU submission time, synchronous `gl.finish()` wait, their combined duration, active geometry and a reset draw-call counter. All original node enable states are restored in `finally`, including failure paths. Browser assertions compare the full authoritative snapshot before and after.

This is a bounded cost investigation, not a quality preset. Removing a layer changes occlusion and overdraw, so differences are not additive costs. `gl.finish()` includes driver synchronization and queued WebGL completion; it does not independently measure shader execution, compositor presentation or a normal interactive frame rate. The renderer/browser, resolution, preset, camera and raw samples accompany each result. The initial helper/controller tests verify orchestration and isolation only. Actual timing will come from the next clean production-browser run.

## Corrected measurement bookkeeping

The old engine draw counter accumulated across frames. It is now reset at each real submission and labelled `last-submitted-frame`. Warmup time is excluded from driving frame-interval statistics, and no invented initial interval is recorded. `FixedClock.lastStall` separately records the exact previous/current timestamps and elapsed milliseconds which triggered its unchanged 250 ms safety rule. Auto retains slow rendered-frame samples above 250 ms rather than excluding the devices most in need of cosmetic adaptation; the simulation safety rule remains independent.

Independent review reproduced and repaired two diagnostic-lock defects: a pending key remap could reapply quality during an await, and the photo transition could admit profiling while waiting for sound to pause. The controller and helper regression evidence records these failures and their fixes. No acceptance thresholds, geography, physics, race time or owner decisions were relaxed.

## 23 December 2026: how a surface gets its colour

1. `SceneLight` (`src/render/look/scene-light.ts`) attaches itself to every lit material made in the scene. It lights the pixel with the sun, the sky, the lamps in reach and the tunnel it is in, and lays the haze over it. Lamps, their beams and the tunnels are rows of one small float texture, so adding a lamp adds no light to Babylon and compiles nothing.
2. `lookLike(scene, kind, …materials)` (`surface-look.ts`) gives a material the look of a road, land, gravel, concrete, barrier or water. The looks in `LITE_LOOKS` are for `detail` 0 and 1.
3. `SnowCover` (`src/render/snow-cover.ts`) lays snow over it by height and slope.

Shader parts are written once, in the common language of `shader-dialect.ts`, and turned into GLSL and WGSL. `tests/scene-look.test.ts` checks that every part keeps to it. WebGPU allows 16 values from the vertex to the pixel stage and cascaded shadows take nine, so a part works its place out from the position and never adds a varying.

Setting `imageProcessingConfiguration.exposure` marks every material as changed. `setExposure` (`exposure.ts`) writes the value alone, which saves about 9 ms of script a frame.
