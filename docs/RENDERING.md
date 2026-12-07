# Rendering development evidence and diagnostics

**Pre-release. Finished visual quality and representative-hardware performance remain open.** The latest inspected browser images are bound to source `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`; they show outward car/road faces but conspicuous road/terrain banding, a bright untextured shoulder and unfinished original car art. That build's driving scenario stopped before its first physics tick. See `RELEASE-EVIDENCE.md` and the exact CI report for the negative result.

## Scanned surface increment

The subsequent surface implementation replaces generated random asphalt/terrain colour noise with unchanged CC0 diffuse, OpenGL normal and packed occlusion/roughness/metalness scans. Nine content-hashed local JPEG files total 7,213,677 bytes. `ASSET-LICENSES.md` records authors, primary asset pages, published physical widths and acquisition terms; `assets/art-source/material-register.json` binds every byte to its upstream and local hashes.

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
