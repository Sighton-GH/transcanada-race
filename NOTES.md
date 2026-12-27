# Pack 1 handoff from 295e8ffd

Code and test cases only. No runtime checks, image processing, measurements or builds per pack instructions. Select once with `?try=grass:c,shadows:b`. See src/trials/pack-1.ts. Defaults are now except phone:b on touch hardware. Shared sign, cloud-period and facade fixes apply without a switch. Use tests/pack-1*.test.ts in the testing session. No existing tests edited.

| Job and code status | Trial and main files | First checks and limits |
| --- | --- | --- |
| 1 implemented with limits | garbage:a scratch, b packed transforms, c 15 Hz HUD. reuse:a camera, b poses, c both. recovery:a deadline, b two steps. game, timing, drive-presentation, renderer, lamp-pose | Check recovery, replay and crash timing. Rapier and other allocations remain. Saved and replay vehicles use their own state. |
| 2 implemented with limits | upload:a deadline and staged attributes, b transfers, c smaller collider pieces. world-streaming-pilot, tile-workshop, upload-pool, mesh-geometry, facades, land-ground | Check cancellation, seams and memory. Individual driver calls and scene publication can exceed 2 ms. |
| 3 implemented | record:a tile, b material, c frozen bounds. grouped-bundles, static-groups, draw-candidates, mirrors, pass-lists, sun-shadows | Verify bundleGroups counters in all views, fog, rebase, light changes and device recovery. Babylon 9.38 hooks now bridge recurring groups within compatible static spans. Order is preserved. |
| 4 implemented | grass:a fade, b speed lead, c outer cards. shadows:a fade, b canopy, c both. forest-shaders, verge, land-shader, canopy, sun-shadows | Check low-sun transitions, sparse vertices, low tiers, shoulder coverage and distant shrubs. |
| 5 implemented with limits | sharp:a TAA, b custom reconstruction, c FSR tuning. post, road-history, history-weight, forest, water, actor-visual | Check WGSL, velocity direction, origin jumps, mirrors and transparent spray. Previous bone textures handle large rigs. Weather uses a sparse projected velocity grid. Inspect memory and ghosting. |
| 6 implemented with limits | auto:a neighbouring model and shader queue, discarded adjacent tier frames. renderer, level-preparation, prepare-passes | Check memory, startup and subsequent switches. Later unloaded material variants and driver pipelines can still compile. |
| 7 implemented | light:a vertex openness, b shared tile grid, c contact on High+. openness, tile-render-buffers, world, post | Check tile seams, colour attributes and moving vehicles. The worker rasterizes triangle interiors and vertical edges. Contact footprints cover the player and nearest vehicles on selected materials. |
| 8 fixes written | clouds:a lighting. cloud-noise, sky-dome, facades, road-sign-atlas, road-scenes, forest-shaders | Check cloud edges, sign alpha, conifers and black walls across all legs. Multiple failure modes are guarded. Exact cause at reported locations remains unconfirmed. |
| 9 controls implemented | phone:a strip, b inline, c tap. touch.css, page, touch-controls, interface, driving-touches, mouse-look | See PHONE.md. Verify prices, takeover, manual gears and gestures. Device readability and full parity unverified. |
| 10 skipped | User excluded sound | No changes to src/audio/ or docs/AUDIO.md. Preserve separate work. |
| 11 implemented with limits | textures:a anisotropy and KTX2 fallback. packed-texture, surface-materials, forest, public/art/ktx2 | Local encoder and decoder included. First use can add CPU time and cache storage. Production builds emit sidecars automatically with Sharp and Basis. TCR_PACK_ART=off disables that hook. Check orientation, alpha, download delta and failed fetches. |
| 12 implemented candidates | low:a visibility, b mirror reuse, c map cadence and marker pool. draw-candidates, cockpit-mirrors, interface, map-markers | Compare Minimum and Low at km 17 and 443. Top three CPU costs unconfirmed. |

## Integration notes

- Coordinate Pack 2 overlaps in src/app/physics-world.ts (post-solver reads), src/render/actor-visual.ts and car-palette.ts (velocity). No Pack 3 generator changes. The build hook adds Sharp as a direct dev dependency at its existing lockfile version.
- The source archive has no pre-generated KTX2 files. The Vite production hook emits colour maps and a matching manifest into the build. The textures:a worker can encode missing maps at runtime and cache them. Inspect first-load time, cache quota, flip direction and leaf transparency.
- upload:a splits worker geometry at 8192 vertices, yields between hidden mesh attachments and streams seasonal textures in 128 KiB strips. Individual GPU calls, ancillary tile objects and publication still have no hard timing guarantee. Shader polling falls back to engine readiness after four seconds.
- auto:a rehearses supported tiers with synthetic layouts for missing ground, building, wire and forest geometry. Memory pressure can skip richer tiers. Material variants outside those layouts can compile later.
- The facade repair reconstructs missing normals, bounds texture layers, repairs invalid UVs and guards negative lighting. The cause at the reported locations has not been confirmed. The expanded leg checks are unexecuted.
- Test G08 and G16 first, then exercise each graphics trial separately. Include origin changes, wet-weather motion, streaming cancellation, zero-speed holds, rear-view mirrors and context recovery. See PHONE.md for the touch inventory.

## Focused follow-up

1 · Reused weather frame, view, uniform and fall data. Stable bounded spray selection replaces filter, sort and slice.

- 2 · Added cancellation points between roadside parts, vegetation layers and individual paint partitions. Removed duplicate street lamp registration. Windscreen now uses the shared weather lighting tuple.
- 3 · Cache alternating visible draw lists by exact bundle sequence. Retain groups on additions, restore draw hooks on disposal and detect backend changes. Babylon private draw and list access remains necessary on 9.38.
- 5 · Track particle lifetime and position continuity, taper puff coverage, and reject mismatched history near moving silhouettes. The rejection is velocity and colour based.
- 6 · Added card, sign and marking layouts, check ready pass effects before compilation, retain same-size shadows at the same detail during Auto driving, and recover from synchronous preparation errors.

- 7 · Six moving contacts in light b. Smooth cell interpolation and a four-tile cache for adjoining intervals on the same worker. First-loaded tiles do not depend on future neighbours.
- 8 · Bounded opening indices, normal lengths, texture coordinates and composed wall lighting in both shader languages. Feathered vegetation clearance near the car and guarded zero-length LOD ramps.
- 11 · Coalesce and cancel encodes, limit queue and cache growth, validate KTX2 levels and retry the original on decoder failure. The persistent cache targets 48 entries and 64 MiB. The final no-emit check supersedes interim diagnostics.
