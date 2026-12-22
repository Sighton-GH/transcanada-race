# The race route: one stage from Horseshoe Bay to Banff

The race is one stage. It starts at Horseshoe Bay and runs on Highway 1 to the end of the
mapped road, Banff Avenue (exit 69), 943.7 km, without a stop or a page load between the
packages it is built from. A checkpoint comes every 10 km, and at every real place on the way.

## Sections

The road is seven world packages (sections), listed in road order in
`tools/legs/highway-1-legs.json`; `npm run legs:build` (scripts/race-legs.mjs) checks the list
against each package and the corridor survey and writes `src/race/generated/highway-1-legs.ts`.

| Section | Package | Joined km |
| --- | --- | --- |
| Horseshoe Bay to Hope | `assets/geodata/hope-drive/world` (served at `/world/`) | 0 to 171.3 |
| Hope to Cache Creek | `hwy1-hope-cache-creek` | 171.3 to 364.1 |
| Cache Creek to Kamloops | `hwy1-cache-creek-kamloops` | 364.1 to 448.4 |
| Kamloops to Salmon Arm | `hwy1-kamloops-salmon-arm` | 448.4 to 559.0 |
| Salmon Arm to Revelstoke | `hwy1-salmon-arm-revelstoke` | 559.0 to 657.7 |
| Revelstoke to Golden (Rogers Pass) | `hwy1-revelstoke-golden` | 657.7 to 806.3 |
| Golden to Banff (Kicking Horse Pass, Lake Louise) | `hwy1-golden-banff` | 806.3 to 943.9 |

Each later section is served from `/world/legs/<id>/` (the preview build copies them).

## How the sections are joined

`src/world/race-world.ts` loads every package (each checked against its own manifests) and joins
them into one WorldRoute in one shared local frame (`frameOrigin` in the leg list).

- **Chainage.** Each section keeps its own chainage from zero; the joined chainage is that plus
  the section's join offset (`joinOffsetM`, from scripts/race-legs.mjs): where the section's first
  point lies on the road of the section before it, found by position. Up to Kamloops that is
  national chainage exactly (the Horseshoe Bay to Hope saves keep theirs). Beyond, the packages'
  own lengths drift from the national chainage of their starts (each moves its line onto the
  eastbound carriageway and smooths it), so the joined chainage stays within about 20 m of
  national chainage.
- **Run-out.** The Hope package runs 90 m past the Douglas Street line onto Water Avenue; its
  pavement and ground are cut 6 m past the join (src/app/race-section-tiles.ts, `cutPast`).
- **Small sidesteps.** Packages built one after another meet within a few metres, not exactly:
  Kamloops to Salmon Arm starts 8.2 m to the right of the end of Cache Creek to Kamloops, the
  others 1 to 4 m apart. The first 240 m (`JOIN_BLEND_M`) of each section are bent onto the end of
  the one before it, sideways and in height (the step along the road is taken up by the join
  offset): its line in `joinRoutePackages`, its road, ground, trees, signs and trunk colliders in
  `blendIntoJoin` before the tile is moved into the shared frame. An apron a few centimetres
  under both ends fills the wedge where two road ends meet at an angle or width (Cache Creek:
  9 m at 76 degrees meets 16.2 m at 90 degrees).
- **Tiles.** Every package's tiles stream through one coordinator. Each tile is prepared exactly
  as its own package would prepare it (its route, frame, grading, medians, interchanges, scenery,
  ground cover, trees, buildings, signs), then moved rigidly into the shared frame.
- **Per-section rules** that look things up by route id (medians, fuel stops, two-way or divided
  road) go through `src/world/route-sections.ts`, which maps a joined chainage to its section.

## The shared frame and the true vertical

The frame's origin is the middle of the mapped road (50.3 N, 119.45 W), so no road point is more
than about 294 km from it. A local frame's y axis is the vertical only at its origin: it leans by
about 0.9 degrees per 100 km (2.6 degrees at Horseshoe Bay and at Banff) and the ground falls
away below it (about 6 km at 280 km). Positions are exact (the floating origin keeps render and
physics numbers small), but "down" is not -y far away. So the game takes the local east-up-north
at the car (`src/world/race-vertical.ts`) about every 300 m: physics gravity points down it
(`PhysicsWorld.setGravityUp`), the grade the car feels is measured against it, and the cameras,
sky dome, clouds, sun and sky light follow it (`GameRenderer.setVertical`, `Atmosphere.setOrientation`).
Kinematic traffic far from the car is posed in the frame (on the road's own surface); its pace
on hills still uses the frame's grade, off by up to about 4% at the far ends.

A section much beyond about 320 km from the origin (Calgary is about 400 km) needs the origin
moved again or a frame change at a join; `scripts/race-legs.mjs` refuses one beyond
`MAX_FRAME_REACH_M`.

## Checkpoints

- Every 10 km of joined chainage (`INTERVAL_CHECKPOINT_M`, src/race/checkpoints.ts).
- Every place in the leg list: corridor survey junctions, fuel communities and passes, and
  BC Geographical Names communities, each projected onto its section by position; and the
  finish line of every section but the last (Hope, Cache Creek, Kamloops, Salmon Arm east,
  Revelstoke east, Golden east).
- The race finish is the last section's line: Banff Avenue.

## Fuel stops

At the corridor survey's fuel communities, one file per section in `tools/fuel/`
(`npm run stations:build -- <file>`): Boston Bar, Lytton, Spences Bridge, Savona, Kamloops,
Monte Creek, Chase, Salmon Arm, Sicamous, Revelstoke, Golden, Field and Lake Louise, plus the
Horseshoe Bay to Hope stops. Revelstoke to Golden (148 km over Rogers Pass) has none, as on the
real highway.

## Adding a section

1. Build the package (`node scripts/hwy1/build-leg.mjs --stage <id>`), starting on the last knot
   of the section before it.
2. Add a leg at the end of `tools/legs/highway-1-legs.json` (servedAt `/world/legs/<id>/`, places,
   a line finish with at least 150 m of run-out) and name it as `next` of the leg before it.
3. Add its fuel file and register it in `src/world/fuel-stations.ts`.
4. `npm run legs:build`, then drive the new join:
   `TCR_RACE_DRIVE=<from>:<to> npx vitest run tests/race-through-drive.test.ts`.

The start must lie within 10 m of the previous section's road and within 200 m of its end
(`MAX_JOIN_STEP_M`, `MAX_JOIN_RUNOUT_M`).

## Saves

The race saves to `transcanada-race-saves-v2`. A save of the old Horseshoe Bay to Hope drive is
moved onto the one stage (positions transformed into the shared frame; a run finished at Hope
races on). Saves of the old separate stages (Hope to Cache Creek, Cache Creek to Kamloops) are
not moved, and replays recorded on the old routes do not import.
