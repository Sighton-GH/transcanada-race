# Highway 1 rendering measurements

3 of 180 timed drives recorded. Only rows with three runs have all repeats. Compare stages within a location, level and camera. A single run cannot isolate visual cost. Script timing includes simulation and rendering on the main thread. Different progress changes the visible scene, so a change in triangles is not necessarily a change in geometry.

| Build | Git revision | Scope |
|---|---|---|
| Base | `b2a1ef380cdc5409caa2627f36a6d0d49b92be03` | Original codex/land-joined |
| Speed | `e31cde1fbe82ce5ccb7ddb5e18894c53ba0f6728` | Earlier culling, instance subsets for mirrors, batched forest and grass, reused traffic and surface work, forest rehearsal and shared terrain survey |
| Full | `94524020ab5757552ce566efe2349602346e6fe2` | Speed plus highlight roll-off and filtered road wear, varied wet sheen |

## Alternating drives

Intel Xeon Platinum 8573C, 4 CPU quota, 16 GiB, Linux, Node 24.22.3. The real game and workers ran against Dawn WebGPU null. Output 2560 × 1440, Extreme internal 3200 × 1800. Each isolated drive uses 6 s warm-up and 15 requested one-second samples, followed by 20 counted frames. Table entries are medians of available runs. Script p50 and p95 in ms, average work per counted frame, peak estimated live buffers plus textures and peak V8 heap sampled during timing in decimal MB. Per-pass counts, actual durations, progress and event logs are in lab/results. No physical GPU measurements.

| km | Level | View | Build | Runs | p50 | p95 | Draw calls | Triangles | Mesh checks | Buffers + textures | Heap |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 60 | Extreme | watch | base | 1 | 173.4 | 361.4 | 423.8 | 2,159,820 | 773.0 | 1,441 | 432 |
| 60 | Extreme | watch | speed | 1 | 130.0 | 240.5 | 374.1 | 1,650,925 | 563.8 | 1,446 | 416 |
| 60 | Extreme | watch | full | 1 | 151.1 | 268.0 | 393.6 | 2,096,794 | 584.8 | 1,432 | 430 |

## What the drive guard found

The old check assumed six grass columns. It now checks every nearby row and column using the worker dimensions, including both shoulders and the median. A synthetic 400 km/h test compares clumps with fully settled growth. A shader trace isolated a 32-bit vertex pulling define missing from mirror warm-up. Both index widths now draw before driving. In the 60-second guard at 39748b9, 289 frames included 142 at 360 km/h or more, with 12 camera changes and zero shader or pipeline builds. See lab/results/long.log. The shorter attempt was too slow to reach the required speed.

## Limits

Drawing dominates script time. The earlier profile also showed expensive terrain staging and marking preparation. The new terrain lookup keeps the closest road sample and skips only blocks that cannot win. The 4 ms background limit, 6.94 ms frame budget, absence of stutter, graphics memory ceiling and universal improvement remain unproven. No target PC was available. Before reducing quality, measure actual GPU passes on the RTX 5060. If fragment cost dominates, compare 1.25× versus native resolution or 4× versus 2× MSAA separately with matched images. Neither change is applied.

The film curve keeps middle grey while separating bright whites. Road wear avoids undefined negative powers in GLSL and fades to the lane average in the distance. Wet highlights use existing noise. No new texture downloads or changes to collision, road alignment, physics or tree positions. Reference photos used only for comparison were [Vancouver](https://commons.wikimedia.org/wiki/File:British_Columbia_Highway_1_as_it_enters_Vancouver_from_Burnaby.jpg) and [Kamloops](https://commons.wikimedia.org/wiki/File:British_Columbia_Highway_1_just_east_of_Kamloops_heading_westbound..jpg).

## Validation of the visual build

At 9452402 the 60-second Extreme km 60 camera guard passed with 12 camera changes, 282 checked frames, 120 fast frames and no shader or pipeline creation. See lab/results/final.log. The gallery covers all 12 locations at High, summer noon. The first three timed runs show fewer calls and mesh checks vs baseline, but the worst frame with visuals took 889.3 ms. No smoothness claim is justified.

Type checking and lint passed. The full verification run failed with 2,627 tests passing, 85 failing, 85 existing skips and one unhandled error. There were 44 timeout messages and separate gameplay and DOM failures. The scene-look suite passed all 29 cases when rerun separately. All four Node drive tests passed. The production build and both audits passed separately, with 448 requirements still open. Chromium was interrupted at the owner’s checkpoint request. No browser pass is claimed. This is a development checkpoint.
