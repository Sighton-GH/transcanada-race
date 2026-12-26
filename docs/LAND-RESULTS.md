# Land and police | G06, G08, G09, G12, G16, G17, G24, G29, VIS-21

Started at origin/land 25a12dc. The sign change is 18e1855. The earlier work remains in history. No generated road data, ramps, mirrors or ferry geometry changed during this follow-up.

## Fixtures

Ground frames register one cylinder per foot and rotate their face and backing around the same pivot. Breaking one support clears all feet. Only a tile unload or drive reset restores the fixture. The gantry index remains a rigid surface. A synthetic fixture of mass M = 18 kg × (radius / 0.055 m)² × support count consumes 800 J/kg of anchoring energy. The car transfers momentum to that mass and takes local body damage, plus normal collision damage for a large velocity change. These are game parameters.

| Atlas V16 test | 30 km/h | 60 | 100 | 300 |
|---|---|---|---|---|
| Single support | falls | falls | falls | falls |
| Two thick supports | holds | falls | falls | falls |
| Lamp | holds | falls | falls | falls |

Added 13 tests in tree-colliders. They exercise the speed matrix, collider recycling, reset, tile removal and a physical patrol outside the player radius. No existing expectation changed. Rivals and traffic use the same physical actor loop. The remote test starts with a physical patrol, so it does not prove a distant driver crossing the post during promotion.

## Gameplay review

The test names below are in tests/ and end in .test.ts. Partial means that some requested behavior or proof is still outstanding.

| Brief item | Status and evidence |
|---|---|
| 1 Patrol reaction and roadside checks | Partial. world-actors covers swept speed, off-lane siting, observer and oncoming turns. police-chase covers pursuit. The complete weather, obstruction and speed matrix remains open. |
| 2 Difficulty | Implemented in ai/patrol.ts. Touring, Rival and Endurance react after 1.35, 0.85 and 0.45 s before variation. Throttle limits are 76%, 100%, 100%. Corner limits are 0.50, 0.68, 0.80 g. Capture requires 14, 10, 8 s. Comparative escape rates remain open. |
| 3 Simultaneous units | Partial. The preset cap is gone. world-actors covers the physical pool and captures. This does not prove clear escape paths with 10+ simultaneous pursuers. |
| 4 Independent retirement | Implemented. patrol covers independent deadlines through a save. Base durations are 60, 120, 200 s and unseen limits 18, 28, 45 s. |
| 5 Distribution | Partial. patrolIntervalM samples local traffic density and world-actors exercises seeded positions. City versus rural outcome measurements remain open. |
| 6 Crimes | Partial. patrol covers fault, witnesses, leaving a crash, following, cutting off and closures. Full HUD, cooldown, citations and fault combinations need drives. |
| 7 Scene objects | Implemented for movable props. scene-body covers impulse transfer and parked overlap. Full light/heavy impact table remains open. |
| 8 Freeplay avoidance | Partial. world-actors probes verge support and blockers. On this branch seed 85860390 scene 10 at km 167.740 passed in the open lane at 358.4 km/h after approaching at 279.2, with zero contacts and resets. The 52+54 earlier approaches in STATUS are historical. |
| 9 Falling trees | Implemented. tree-colliders covers an agent strike, slope fit and secondary damage. Frame costs under simultaneous falls remain open. |
| 10 Other-side damage | Partial. See scene-body and tree-colliders plus the fixture matrix above. Independent vehicle mass and full object comparison still needed. |
| 11 Stationary retry | Implemented. checkpoint-start checks slopes, police, 1,200 held ticks without impact, and throttle release. |
| Cross-cutting | world-actors covers Freeplay off, capture, sirens and replay poses alongside police-response. Legacy chase saves and full replay, UI and dispatch checks at high counts remain open. |

## Test changes after the first full run

The first run had 13 failures. All 13 passed on focused reruns. The runtime-ui double now supplies resetPosts and asserts its calls. The real road-sign-tiles fixture checks each support and ensures that only gantry indices are rigid. water checks both shader languages on four materials against the actual 8 m fade introduced in 25a12dc, replacing a match for the removed 91 m depth addition. road-scenes-game now requires a measured minimum above 90 m/s on two known clear paths because the old requirement to drop below 56 m/s contradicts Freeplay avoidance. The first run measured 97.18 and 94.86 m/s. All collision, lane, rival and damage assertions remain.

## Isolated speed-drive runs

One run per build per level, 6cb2b9b versus a6ddb70. Node 24, four virtual CPUs, WebGPU null backend, default 2560 × 1440 viewport, km 60, default 6 s warm-up and 12 s requested samples. Extreme supersampled internally at 3200 × 1800. These measure CPU script milliseconds only. Higher levels dropped simulation time. No RTX 5060, GPU frame rate or VRAM result.

| Level | Median before | Median after | p95 before | p95 after | Simulation rate after | New shaders or pipelines after |
|---|---:|---:|---:|---:|---:|---:|
| Minimum | 13.7 | 16.1 | 31.2 | 36.2 | 0.943 | 0 |
| Low | 34.6 | 27.0 | 110.8 | 89.4 | 0.850 | 0 |
| Medium | 100.7 | 94.4 | 157.7 | 185.0 | 0.753 | 0 |
| High | 130.1 | 95.9 | 175.5 | 179.3 | 0.793 | 0 |
| Ultra | 127.0 | 122.9 | 321.6 | 167.1 | 0.807 | 0 |
| Extreme | 126.7 | 141.3 | 189.5 | 242.8 | 0.646 | 0 |

Extreme median increased 11.5%. Mean draw cost rose from 59.48 to 71.06 ms and visual update from 23.21 to 29.69 ms. Physics per step fell from 4.54 to 4.13 ms. The data points to rendering and update work. This single pair cannot isolate the effect of one feature. The foam cutoff avoids deep-water texture reads on a real GPU, which the null backend cannot time. Performance recovery and the 144 fps target remain open.

## Bank profiles

The embankments helper sampled 653 wing-wall runs and 392 ends across the route. After km 160 the survey used intervals around all remaining wing rows and bridge transitions. A warning is a crest over 1.10 m above the higher of the two nearby lows within 5 m, sampled every 0.5 m. These measurements explain the trigger for each warning. The indicated geometry is a review lead based on elevation relative to the highway. Ground-level inspection is still needed to distinguish real grading defects from a second surface. No ramps or road geometry were edited.

| km | Link | Crest (m) | Lateral (m) | Relative elevation (m) | Review |
|---:|---|---:|---:|---:|---|
| 14.388 | r15 | 1.33 | -15 | -0.2 | Local bank beside the road grade |
| 14.388 | r15 | 3.03 | -15 | -0.2 | Local bank beside the road grade |
| 14.391 | r58 | 1.49 | 3 | 0.2 | Local bank beside the road grade |
| 16.269 | r26 | 1.48 | 3 | 0.1 | Local bank beside the road grade |
| 21.271 | r416 | 2.55 | -36 | 9.5 | Raised approach over lower terrain |
| 21.281 | r416 | 3.13 | -35 | 9 | Raised approach over lower terrain |
| 21.905 | c663 | 1.85 | -258 | 3.5 | Raised approach over lower terrain |
| 22.614 | r376 | 4.32 | 15 | 0.2 | Local bank beside the road grade |
| 25.132 | c479 | 2.07 | -20 | 9.5 | Raised approach over lower terrain |
| 27.585 | r226 | 1.92 | -15 | -0.2 | Local bank beside the road grade |
| 27.590 | r225 | 1.27 | 13 | -0.5 | Local bank beside the road grade |
| 39.007 | c193 | 1.44 | 90 | -12.3 | Lower crossing beneath highway |
| 40.223 | c665 | 2.97 | 25 | 5.7 | Raised approach over lower terrain |
| 42.624 | r332 | 2.00 | 22 | 4.7 | Raised approach over lower terrain |
| 44.085 | r304 | 1.66 | -47 | -0.6 | Local bank beside the road grade |
| 47.545 | r322 | 1.75 | -26 | -0.3 | Local bank beside the road grade |
| 47.925 | r322 | 1.15 | -37 | 6.4 | Raised approach over lower terrain |
| 47.995 | r321 | 6.27 | 32 | 7.1 | Raised approach over lower terrain |
| 53.116 | r295 | 5.03 | -40 | 6.3 | Raised approach over lower terrain |
| 58.307 | c357 | 3.83 | -36 | 6.3 | Raised approach over lower terrain |
| 73.026 | c691 | 1.48 | 40 | 7.3 | Raised approach over lower terrain |
| 137.862 | c165 | 1.28 | 41 | 5.9 | Raised approach over lower terrain |
| 447.472 | c1 | 2.32 | 21 | 10.1 | Raised approach over lower terrain |

## Shoreline comparison

Each pair shows 4062bdc followed by 7958915. The camera harness loaded the same seeded summer drive using the production renderer with WebGL 2 and captured the canvas from the chase camera and a viewpoint 250 m above the player. These are software renders. The supplied live image predates both builds. The test locations and weather can differ from that reference. Small simulation offsets between captures are expected.

### Minimum

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old Minimum 634.9 road](land-views/old-Minimum-634.9-road.jpg) | ![new Minimum 634.9 road](land-views/new-Minimum-634.9-road.jpg) |
| 634.9 high | ![old Minimum 634.9 high](land-views/old-Minimum-634.9-high.jpg) | ![new Minimum 634.9 high](land-views/new-Minimum-634.9-high.jpg) |
| 870.05 road | ![old Minimum 870.05 road](land-views/old-Minimum-870.05-road.jpg) | ![new Minimum 870.05 road](land-views/new-Minimum-870.05-road.jpg) |
| 870.05 high | ![old Minimum 870.05 high](land-views/old-Minimum-870.05-high.jpg) | ![new Minimum 870.05 high](land-views/new-Minimum-870.05-high.jpg) |
| 938.7 road | ![old Minimum 938.7 road](land-views/old-Minimum-938.7-road.jpg) | ![new Minimum 938.7 road](land-views/new-Minimum-938.7-road.jpg) |
| 938.7 high | ![old Minimum 938.7 high](land-views/old-Minimum-938.7-high.jpg) | ![new Minimum 938.7 high](land-views/new-Minimum-938.7-high.jpg) |

### Low

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old Low 634.9 road](land-views/old-Low-634.9-road.jpg) | ![new Low 634.9 road](land-views/new-Low-634.9-road.jpg) |
| 634.9 high | ![old Low 634.9 high](land-views/old-Low-634.9-high.jpg) | ![new Low 634.9 high](land-views/new-Low-634.9-high.jpg) |
| 870.05 road | ![old Low 870.05 road](land-views/old-Low-870.05-road.jpg) | ![new Low 870.05 road](land-views/new-Low-870.05-road.jpg) |
| 870.05 high | ![old Low 870.05 high](land-views/old-Low-870.05-high.jpg) | ![new Low 870.05 high](land-views/new-Low-870.05-high.jpg) |
| 938.7 road | ![old Low 938.7 road](land-views/old-Low-938.7-road.jpg) | ![new Low 938.7 road](land-views/new-Low-938.7-road.jpg) |
| 938.7 high | ![old Low 938.7 high](land-views/old-Low-938.7-high.jpg) | ![new Low 938.7 high](land-views/new-Low-938.7-high.jpg) |

### Medium

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old Medium 634.9 road](land-views/old-Medium-634.9-road.jpg) | ![new Medium 634.9 road](land-views/new-Medium-634.9-road.jpg) |
| 634.9 high | ![old Medium 634.9 high](land-views/old-Medium-634.9-high.jpg) | ![new Medium 634.9 high](land-views/new-Medium-634.9-high.jpg) |
| 870.05 road | ![old Medium 870.05 road](land-views/old-Medium-870.05-road.jpg) | ![new Medium 870.05 road](land-views/new-Medium-870.05-road.jpg) |
| 870.05 high | ![old Medium 870.05 high](land-views/old-Medium-870.05-high.jpg) | ![new Medium 870.05 high](land-views/new-Medium-870.05-high.jpg) |
| 938.7 road | ![old Medium 938.7 road](land-views/old-Medium-938.7-road.jpg) | ![new Medium 938.7 road](land-views/new-Medium-938.7-road.jpg) |
| 938.7 high | ![old Medium 938.7 high](land-views/old-Medium-938.7-high.jpg) | ![new Medium 938.7 high](land-views/new-Medium-938.7-high.jpg) |

### High

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old High 634.9 road](land-views/old-High-634.9-road.jpg) | ![new High 634.9 road](land-views/new-High-634.9-road.jpg) |
| 634.9 high | ![old High 634.9 high](land-views/old-High-634.9-high.jpg) | ![new High 634.9 high](land-views/new-High-634.9-high.jpg) |
| 870.05 road | ![old High 870.05 road](land-views/old-High-870.05-road.jpg) | ![new High 870.05 road](land-views/new-High-870.05-road.jpg) |
| 870.05 high | ![old High 870.05 high](land-views/old-High-870.05-high.jpg) | ![new High 870.05 high](land-views/new-High-870.05-high.jpg) |
| 938.7 road | ![old High 938.7 road](land-views/old-High-938.7-road.jpg) | ![new High 938.7 road](land-views/new-High-938.7-road.jpg) |
| 938.7 high | ![old High 938.7 high](land-views/old-High-938.7-high.jpg) | ![new High 938.7 high](land-views/new-High-938.7-high.jpg) |

### Ultra

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old Ultra 634.9 road](land-views/old-Ultra-634.9-road.jpg) | ![new Ultra 634.9 road](land-views/new-Ultra-634.9-road.jpg) |
| 634.9 high | ![old Ultra 634.9 high](land-views/old-Ultra-634.9-high.jpg) | ![new Ultra 634.9 high](land-views/new-Ultra-634.9-high.jpg) |
| 870.05 road | ![old Ultra 870.05 road](land-views/old-Ultra-870.05-road.jpg) | ![new Ultra 870.05 road](land-views/new-Ultra-870.05-road.jpg) |
| 870.05 high | ![old Ultra 870.05 high](land-views/old-Ultra-870.05-high.jpg) | ![new Ultra 870.05 high](land-views/new-Ultra-870.05-high.jpg) |
| 938.7 road | ![old Ultra 938.7 road](land-views/old-Ultra-938.7-road.jpg) | ![new Ultra 938.7 road](land-views/new-Ultra-938.7-road.jpg) |
| 938.7 high | ![old Ultra 938.7 high](land-views/old-Ultra-938.7-high.jpg) | ![new Ultra 938.7 high](land-views/new-Ultra-938.7-high.jpg) |

The camera harness can capture a frame before the land textures or tree batches finish streaming, particularly when the software renderer trips the stall guard. For example, the two Medium aerial views at km 870.05 have different ground detail. The Minimum aerial pair at km 938.7 shows a narrower transition without a broad pale band. These captures are diagnostic only. Check shoreline continuity again after streaming settles, including native WebGPU and night conditions.

### Extreme

WebGL timed out on the baseline at km 938.7, including two retries. Several software-rendered frames were captured after a stall pause. These are visual samples only.

| km and view | Before | After |
|---|---|---|
| 634.9 road | ![old Extreme 634.9 road](land-views/old-Extreme-634.9-road.jpg) | ![new Extreme 634.9 road](land-views/new-Extreme-634.9-road.jpg) |
| 634.9 high | ![old Extreme 634.9 high](land-views/old-Extreme-634.9-high.jpg) | ![new Extreme 634.9 high](land-views/new-Extreme-634.9-high.jpg) |
| 870.05 road | ![old Extreme 870.05 road](land-views/old-Extreme-870.05-road.jpg) | ![new Extreme 870.05 road](land-views/new-Extreme-870.05-road.jpg) |
| 870.05 high | ![old Extreme 870.05 high](land-views/old-Extreme-870.05-high.jpg) | ![new Extreme 870.05 high](land-views/new-Extreme-870.05-high.jpg) |
| 938.7 road | Timeout | ![new Extreme 938.7 road](land-views/new-Extreme-938.7-road.jpg) |
| 938.7 high | Timeout | ![new Extreme 938.7 high](land-views/new-Extreme-938.7-high.jpg) |
