# Pack 1 handoff from 295e8ffd

Code and test cases only. No runtime checks, image processing, measurements or builds per pack instructions. Select once with `?try=grass:c,shadows:b`. See src/trials/pack-1.ts. Defaults are now except phone:b on touch hardware. Shared sign, cloud-period and facade fixes apply without a switch. Use tests/pack-1*.test.ts in the testing session. No existing tests edited.

| Job and code status | Trial and main files | First checks and limits |
| --- | --- | --- |
| 1 implemented with limits | garbage:a scratch, b packed transforms, c 15 Hz HUD. reuse:a camera, b poses, c both. recovery:a deadline, b two steps. game, timing, drive-presentation, renderer, lamp-pose | Check recovery, replay and crash timing. Rapier and other allocations remain. Saved and replay vehicles use their own state. |
| 2 implemented with limits | upload:a deadline and staged attributes, b transfers, c smaller collider pieces. world-streaming-pilot, tile-workshop, upload-pool, mesh-geometry, facades, land-ground | Check cancellation, seams and memory. Individual driver calls and scene publication can exceed 2 ms. |
| 3 implemented | record:a tile, b material, c frozen bounds. grouped-bundles, static-groups, draw-candidates, mirrors, pass-lists, sun-shadows | Verify bundleGroups counters in all views, fog, rebase, light changes and device recovery. Private Babylon 9.38 hooks require compatible consecutive draws. |
| 4 implemented | grass:a fade, b speed lead, c outer cards. shadows:a fade, b canopy, c both. forest-shaders, verge, land-shader, canopy, sun-shadows | Check low-sun transitions, sparse vertices, low tiers, shoulder coverage and distant shrubs. |
| 5 implemented with limits | sharp:a TAA, b custom reconstruction, c FSR tuning. post, road-history, history-weight, forest, water, actor-visual | Check WGSL, velocity direction, origin jumps, mirrors and transparent spray. Large wheel palettes retain texture skinning. Inspect memory and ghosting. |
| 6 implemented with limits | auto:a neighbouring model and shader queue, discarded adjacent tier frames. renderer, level-preparation, prepare-passes | Check memory, startup and subsequent switches. Later unloaded material variants and driver pipelines can still compile. |
| 7 implemented | light:a vertex openness, b shared tile grid, c contact on High+. openness, tile-render-buffers, world, post | Check tile seams, colour attributes and moving vehicles. Grid samples vertices, not continuous surfaces. |
| 8 fixes written | clouds:a lighting. cloud-noise, sky-dome, facades, road-sign-atlas, road-scenes, forest-shaders | Check cloud edges, sign alpha, conifers and black walls across all legs. Multiple failure modes are guarded. Exact cause at reported locations remains unconfirmed. |
| 9 controls implemented | phone:a strip, b inline, c tap. touch.css, page, touch-controls, interface, driving-touches, mouse-look | See PHONE.md. Verify prices, takeover, manual gears and gestures. Device readability and full parity unverified. |
| 10 skipped | User excluded sound | No changes to src/audio/ or docs/AUDIO.md. Preserve separate work. |
| 11 implemented with limits | textures:a anisotropy and KTX2 fallback. packed-texture, surface-materials, forest, public/art/ktx2 | Local encoder and decoder included. First use can add CPU time and cache storage. To pre-generate optional sidecars use ImageMagick and Basis Universal with `node src/trials/pack-art.mjs`. Check orientation, alpha, download delta and failed fetches. |
| 12 implemented candidates | low:a visibility, b mirror reuse, c map cadence and marker pool. draw-candidates, cockpit-mirrors, interface, map-markers | Compare Minimum and Low at km 17 and 443. Top three CPU costs unconfirmed. |

Coordinate two small Pack 2 overlaps in src/app/physics-world.ts (snapshot copies and rollover reads) and src/render/actor-visual.ts (wheel palette). No Pack 3 generator edits. Prioritize G08 touch and G16 presentation, then graphics trials individually.

## Changes since backup 29

1 update — garbage:b now carries independent actor transforms from presentation to the renderer. Reused aircraft membership and sun/light scratch.

2 update — upload:a refreshes both land arrays in 128 KiB strips using one spare slot. Pending shader checks yield and have a four-second fallback to normal engine readiness.

5 update — sharp:b includes contrast-checked residual motion estimation for particles and texture-skinned wheel pixels. Check GPU cost in rain.

6 update — auto:a now rehearses supported tiers in order of proximity including mirrors and synthetic ground, vegetation and glass. Memory pressure can skip richer tiers.

8 update — rebuilt missing wall normals from geometry and added albedo fallback for invalid samples. Grass trials now clear trees near the chase view without dot cutouts.

9 update — STOP is momentary, Hold brake remains latched, More can mark recordings and touch key lists use the same conflict rules as keyboard input. See PHONE.md.

11 update — textures:a now encodes missing sidecars on demand using a local Basis WASM worker and optional CacheStorage. No offline images generated.

1 and 6 update — reused road-scene bounds, weather uniforms, draw ranges and resolved quality profiles. Rehearsal now uses the matching resolution policy.

Pass 38 — reused post-solver rotation and velocity reads, removed interpolation closures, and fixed stale pose fallback. Shared Pack 2 edit in physics-world retains owned state snapshots.
2 update — upload:a now yields after each attached facade and terrain or road partition, with cancellation cleanup and batch publication. Fixed vertex colour loss in final mesh setup.
3 update — record:a/b bridge repeated groups across compatible intervening static draws while keeping the exact command order. Dynamic commands and pass changes are barriers.
5 update — added per-mesh previous bone textures for traffic and a separate velocity field for rain, snow, splash and spray. Sparse particle coverage is approximate. Shared car-palette edit installs the desktop WebGPU plugin.
6 update — added synthetic stream layouts for ground, wires, facades and hill forest when the starting road lacks those meshes. Both index widths are drawn during loading.
7 update — light:b now rasterizes triangle interiors and wall edges and tracks the three closest vehicle footprints on road and ground. Verify vertical clearance on bridges.
8 update — guard invalid facade UVs and negative or nonfinite light before the final engine clamp. Route checks now inspect layer ranges and source coordinates. The specific reported locations still need visual confirmation.
11 update — production builds generate compressed maps using the vendored WASM and pinned Sharp dependency. TCR_PACK_ART=off skips conversion. Originals remain available. This code-only handoff has no generated sidecars.
2 and 5 update — cap prepared worker partitions at 8192 vertices, preserve land coordinates and per-corner normals, and publish previous wheel matrices only after frame submission.
