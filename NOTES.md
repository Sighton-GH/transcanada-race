# Pack 6 • G02 G12 G13 G15 G17 G23 G27 G32

Base f8ca4843, branch pack-6. Use the latest bundle. Each checkpoint contains cumulative commits from the base. No tests, type checks, builds, measurements or visual checks run. “Written” refers to implementation only. Keep now as baseline. Choose trials once on startup, for example `?try=light:d,bounce:a,film:a`. See src/trials/pack-6.ts and tests/pack6-*.test.ts. Paths below relative to src/render unless noted.

1. Written • light a canopy grid, b sampled local slope and tint, c directional sky, d sky and grid. bounce a uses terrain normals and painted albedo in the grid and takes precedence over b. film a/b. See atmosphere, renderer, world, look/daylight, scene-light, film and exposure. Compare rock cuts at sunrise, tunnel exits and bright peaks. Check grid edges and fallback when land is missing.

2. Partial • clouds a/c integrate a progressive atlas with preview and crossfade, b layered paint, d shared projected cloud field. Seasonal thickness, showers and aurora. See look/sky-dome, cloud-cache, cloud-field. Check first 30 frames and horizon. Fixed 256×128 atlas, d repeats at 4096 m. A–C approximate ground shadows.

3. Partial • forest a interpolated atlas and normal relief, b crossed limbs, c procedural clusters and fallen wood, d ferns and young trees. See hill-forest, look/forest, forest-shaders, limbs and ferns. Check crown transitions, Auto budget changes, ground contact on slopes and clustered skyline. Two-view relief approximates depth.

4. Written • grass a ground response, b far blades, c lodging, d predictive generation. verge a deferred replacements, b also primes closest strips at load. See look/verge, forest-shaders and surface-look. Compare dry country at noon, fast starts and reversals. Later tiles remain asynchronous.

5. Partial • shadows a projected stand shade, b sun-directed contact rays, c alternating stable outer layers, d variable penumbra. See look/stand-shade, sun-shadows, cascade-retention and contact-shade. Inspect dusk road edges, mirrors and camera cuts. C depends on Babylon 9.38.1 internal layer hooks. Check cascadeWork on each API.

6. Partial • road a aggregate, markings, drainage and ice, b wheel film and gravel, c twelve recent player axle segments. joints a rubber and steel at two nearest bridge transitions. See look/surface-look, bridge-joints, tyre-trail and scene-light. Inspect wet chase bends and grazing deck lines on detailed pavement. No persistent traffic history or guarantee of 200 m uniqueness.

7. Partial • weather a gusts, windscreen mist, truck spray, snow wake, roof and sign deposits, autumn leaves, lamp insects and player shoulder dust. See weather, snow-cover, renderer, look/windscreen-rain and night-lights. Compare a snowy truck pass and summer lamp handovers. Dust uses grounded player wheels only.

8. Partial • night a grid coverage, b tile pools, c live cutoff fade, d nearby pool window on lit materials. Automatic beams, eye reflections. See look/night-lights, scene-light, stand-shade, surface-look and land-animals. Check sodium versus LED, overpasses and tied distances. D projects through height layers. Live limits remain for work lights and garlands.

9. Written • water a moving shoals, b shallow-water foam, shore a wet stones. Depth survives pavement cuts. Older sheets infer depth. See look/water, world, src/app/inland-water and src/world/pavement-cut. Inspect Fraser and mountain lake on Low, clipped boundaries, UV precision and distant aliasing.

10. Partial • mirrors a reduced cadence, b shared rear view, c independent rotations. textures a predictive, b capped arrays, c both plus reclaim. prepare a startup overlap and resident variants, b idle wire and concrete layouts and standby roadwork kit. See cockpit-mirrors, land-ground, renderer, idle-materials, road-scenes, src/app/game. Compare idleWarmup counters, first Auto drop and memory. B mirrors lose side angles. Target-specific WebGPU pipeline creation may still stall.

11. Written • studio a showroom, wheel and paint close-ups, jump map relief, elevation picking, finish photograph, photo lens, aim, focus and time shift. hud a quiet, b paint, c contrast. See showroom, renderer, post and src/ui/interface, style, photo-options, highway-map, minimap, map-relief. Check late dialog, 320 px touch, keyboard and pad. Relief covers loaded grid only. Focus needs post processing.

Shared edits include src/world/wildlife, pavement-cut, src/app/game, inland-water and render land-animals, land-ground, world, scene-light. Keep optional fields when merging other packs. No push or changes to main.

12. Partial • place a long ambient beds, habitat calls, roof rain, river gradient and approaching train horn with canyon return. B adds stereo roadside canopy and river direction. See src/audio/place, surroundings and environment hooks in engine. Check cabin levels, snow galleries, cut and pause. Shared return also affects vehicle buses. Direction follows road orientation. No player horn input.
