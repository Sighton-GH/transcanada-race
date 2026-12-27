# Pack 1 handoff from 295e8ffd

Code and test cases only. No runtime checks, image processing, measurements or builds per pack instructions. Select once with `?try=grass:c,shadows:b`. See src/trials/pack-1.ts. Defaults are now except phone:b on touch hardware. Shared sign, cloud-period and facade fixes apply without a switch. Use tests/pack-1*.test.ts in the testing session. No existing tests edited.

| Job and code status | Trial and main files | First checks and limits |
| --- | --- | --- |
| 1 partial | garbage:a scratch, b packed transforms, c 15 Hz HUD. reuse:a camera, b poses, c both. recovery:a deadline, b two steps. game, timing, drive-presentation, renderer, lamp-pose | Check recovery, replay and crash timing. Rapier and other allocations remain. Packed poses do not replace all transport. |
| 2 partial | upload:a deadline and staged attributes, b transfers, c smaller collider pieces. world-streaming-pilot, tile-workshop, upload-pool, mesh-geometry, facades, land-ground | Check cancellation, seams and memory. Single driver calls, publication and season refresh can exceed 2 ms. |
| 3 implemented | record:a tile, b material, c frozen bounds. grouped-bundles, static-groups, draw-candidates, mirrors, pass-lists, sun-shadows | Verify bundleGroups counters in all views, fog, rebase, light changes and device recovery. Private Babylon 9.38 hooks require compatible consecutive draws. |
| 4 implemented | grass:a fade, b speed lead, c outer cards. shadows:a fade, b canopy, c both. forest-shaders, verge, land-shader, canopy, sun-shadows | Check low-sun transitions, sparse vertices, low tiers, shoulder coverage and distant shrubs. |
| 5 implemented with limits | sharp:a TAA, b custom reconstruction, c FSR tuning. post, road-history, history-weight, forest, water, actor-visual | Check WGSL, velocity direction, origin jumps, mirrors and transparent spray. Large wheel palettes retain texture skinning. Inspect memory and ghosting. |
| 6 partial | auto:a neighbouring model and shader queue, discarded adjacent tier frames. renderer, level-preparation, prepare-passes | Check memory, startup and subsequent switches. Later unloaded material variants and driver pipelines can still compile. |
| 7 implemented | light:a vertex openness, b shared tile grid, c contact on High+. openness, tile-render-buffers, world, post | Check tile seams, colour attributes and moving vehicles. Grid samples vertices, not continuous surfaces. |
| 8 partial | clouds:a lighting. cloud-noise, sky-dome, facades, road-sign-atlas, road-scenes, forest-shaders | Check cloud edges, sign alpha, conifers and black walls across all legs. Black-wall cause and visual audit need confirmation. |
| 9 implemented with limits | phone:a strip, b inline, c tap. touch.css, page, touch-controls, interface, driving-touches, mouse-look | See PHONE.md. Verify prices, takeover, manual gears and gestures. Device readability and full parity unverified. |
| 10 skipped | User excluded sound | No changes to src/audio/ or docs/AUDIO.md. Preserve separate work. |
| 11 partial | textures:a anisotropy and KTX2 fallback. packed-texture, surface-materials, forest, public/art/ktx2 | Decoder included. Empty manifest until conversion. In the image preparation session use ImageMagick and Basis Universal with `node src/trials/pack-art.mjs`. Check orientation, alpha, download delta and failed fetches. |
| 12 implemented candidates | low:a visibility, b mirror reuse, c map cadence and marker pool. draw-candidates, cockpit-mirrors, interface, map-markers | Compare Minimum and Low at km 17 and 443. Top three CPU costs unconfirmed. |

Coordinate two small Pack 2 overlaps in src/app/physics-world.ts (snapshot copies and rollover reads) and src/render/actor-visual.ts (wheel palette). No Pack 3 generator edits. Prioritize G08 touch and G16 presentation, then graphics trials individually.
1 update — garbage:b now carries independent actor transforms from presentation to the renderer. Reused aircraft membership and sun/light scratch.
2 update — upload:a refreshes both land arrays in 128 KiB strips using one spare slot. Pending shader checks yield and have a four-second fallback to normal engine readiness.
5 update — sharp:b includes contrast-checked residual motion estimation for particles and texture-skinned wheel pixels. Check GPU cost in rain.
6 update — auto:a now rehearses supported tiers in order of proximity including mirrors and synthetic ground, vegetation and glass. Memory pressure can skip richer tiers.
8 update — rebuilt missing wall normals from geometry and added albedo fallback for invalid samples. Grass trials now clear trees near the chase view without dot cutouts.
9 update — STOP is momentary, Hold brake remains latched, More can mark recordings and touch key lists use the same conflict rules as keyboard input. See PHONE.md.
11 update — textures:a now encodes missing sidecars on demand using a local Basis WASM worker and optional CacheStorage. No offline images generated.
