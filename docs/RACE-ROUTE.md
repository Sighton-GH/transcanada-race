# The race route: one stage from Horseshoe Bay to Borden-Carleton

The race is one stage. It starts at Horseshoe Bay, British Columbia, and runs on the Trans-Canada
Highway to Borden-Carleton, Prince Edward Island, 5,845 km, without a stop or a page load between
the packages it is built from. A checkpoint comes every 10 km, and at every real place on the way.
Of the Trans-Canada's branches it takes Highway 1 to Manitoba, Highway 17 to Nipigon, Highway 11
by Hearst and Cochrane to North Bay, Highways 17 and 417 by Ottawa, Autoroutes 40, 20 and 85 by
Montréal and Rivière-du-Loup, Route 2 through New Brunswick, Route 16 to the Confederation
Bridge and Route 1 beyond it.

## Sections

The road is 47 world packages (sections), listed in road order in
`tools/legs/highway-1-legs.json`; `npm run legs:build` (scripts/race-legs.mjs) checks the list
against each package and the corridor survey and writes `src/race/generated/highway-1-legs.ts`.

| Section | Package | Road | Joined km |
| --- | --- | --- | --- |
| Horseshoe Bay to Hope | `assets/geodata/hope-drive/world` (served at `/world/`) | Highway 1 | 0.0 to 171.3 |
| Hope to Cache Creek | `hwy1-hope-cache-creek` | Highway 1 | 171.3 to 364.1 |
| Cache Creek to Kamloops | `hwy1-cache-creek-kamloops` | Highway 1 | 364.1 to 448.4 |
| Kamloops to Salmon Arm | `hwy1-kamloops-salmon-arm` | Highway 1 | 448.4 to 559.0 |
| Salmon Arm to Revelstoke | `hwy1-salmon-arm-revelstoke` | Highway 1 | 559.0 to 657.7 |
| Revelstoke to Golden (Rogers Pass) | `hwy1-revelstoke-golden` | Highway 1 | 657.7 to 806.3 |
| Golden to Banff (Kicking Horse Pass, Lake Louise) | `hwy1-golden-banff` | Highway 1 | 806.3 to 943.9 |
| Banff to Scott Lake | `hwy1-banff-kananaskis` | Highway 1 | 943.9 to 1,017.4 |
| Scott Lake to Strathmore | `hwy1-kananaskis-strathmore` | Highway 1 | 1,017.4 to 1,117.8 |
| Strathmore to Brooks | `hwy1-strathmore-brooks` | Highway 1 | 1,117.8 to 1,256.2 |
| Brooks to Saskatchewan border | `hwy1-brooks-saskatchewan` | Highway 1 | 1,256.2 to 1,412.1 |
| Saskatchewan border to Swift Current | `hwy1-saskatchewan-swift-current` | Highway 1 | 1,412.1 to 1,579.9 |
| Swift Current to Moose Jaw | `hwy1-swift-current-moose-jaw` | Highway 1 | 1,579.9 to 1,741.4 |
| Moose Jaw to Indian Head | `hwy1-moose-jaw-indian-head` | Highway 1 | 1,741.4 to 1,896.3 |
| Indian Head to Manitoba border | `hwy1-indian-head-manitoba` | Highway 1 | 1,896.3 to 2,064.3 |
| Manitoba border to Brandon | `hwy1-manitoba-brandon` | Highway 1 | 2,064.3 to 2,194.2 |
| Brandon to Portage la Prairie | `hwy1-brandon-portage` | Highway 1 | 2,194.2 to 2,315.9 |
| Portage la Prairie to Ste. Anne | `hwy1-portage-ste-anne` | Highway 1 | 2,315.9 to 2,441.9 |
| Ste. Anne to Ontario border | `hwy1-ste-anne-ontario` | Highway 1 | 2,441.9 to 2,552.9 |
| Ontario border to Kenora | `hwy1-ontario-kenora` | Highway 17 | 2,552.9 to 2,611.5 |
| Kenora to Dryden | `hwy1-kenora-dryden` | Highway 17 | 2,611.5 to 2,752.7 |
| Dryden to Ignace | `hwy1-dryden-ignace` | Highway 17 | 2,752.7 to 2,849.8 |
| Ignace to Upsala | `hwy1-ignace-upsala` | Highway 17 | 2,849.8 to 2,958.9 |
| Upsala to Thunder Bay | `hwy1-upsala-thunder-bay` | Highway 17 | 2,958.9 to 3,080.3 |
| Thunder Bay to Nipigon | `hwy1-thunder-bay-nipigon` | Highway 17 | 3,080.3 to 3,205.0 |
| Nipigon to Geraldton | `hwy1-nipigon-geraldton` | Highway 11 | 3,205.0 to 3,373.1 |
| Geraldton to Pagwa River | `hwy1-geraldton-hearst-west` | Highway 11 | 3,373.1 to 3,488.9 |
| Pagwa River to Hearst | `hwy1-pagwa-hearst` | Highway 11 | 3,488.9 to 3,608.9 |
| Hearst to Kapuskasing | `hwy1-hearst-kapuskasing` | Highway 11 | 3,608.9 to 3,706.2 |
| Kapuskasing to Cochrane | `hwy1-kapuskasing-cochrane` | Highway 11 | 3,706.2 to 3,826.7 |
| Cochrane to Kenogami Lake | `hwy1-cochrane-kirkland-lake` | Highway 11 | 3,826.7 to 3,949.1 |
| Kenogami Lake to Temagami | `hwy1-kirkland-lake-temagami` | Highway 11 | 3,949.1 to 4,096.2 |
| Temagami to North Bay | `hwy1-temagami-north-bay` | Highway 11, Highway 17 | 4,096.2 to 4,196.7 |
| North Bay to Deep River | `hwy1-north-bay-deep-river` | Highway 17 | 4,196.7 to 4,347.5 |
| Deep River to Arnprior | `hwy1-deep-river-arnprior` | Highway 17, Highway 417 | 4,347.5 to 4,485.8 |
| Arnprior to Casselman | `hwy1-arnprior-casselman` | Highway 417 | 4,485.8 to 4,601.1 |
| Casselman to Quebec border | `hwy1-casselman-quebec` | Highway 417 | 4,601.1 to 4,668.6 |
| Quebec border to Boucherville | `hwy1-quebec-montreal` | Autoroute 40, Autoroute 25, Autoroute 20 | 4,668.6 to 4,762.9 |
| Boucherville to Drummondville | `hwy1-montreal-drummondville` | Autoroute 20 | 4,762.9 to 4,850.4 |
| Drummondville to Lévis | `hwy1-drummondville-levis` | Autoroute 20 | 4,850.4 to 4,992.8 |
| Lévis to La Pocatière | `hwy1-levis-la-pocatiere` | Autoroute 20 | 4,992.8 to 5,109.6 |
| La Pocatière to New Brunswick border | `hwy1-la-pocatiere-new-brunswick` | Autoroute 20, Autoroute 85 | 5,109.6 to 5,266.4 |
| New Brunswick border to Perth-Andover | `hwy1-new-brunswick-perth-andover` | Route 2 | 5,266.4 to 5,387.7 |
| Perth-Andover to Fredericton | `hwy1-perth-andover-fredericton` | Route 2 | 5,387.7 to 5,542.4 |
| Fredericton to Petitcodiac | `hwy1-fredericton-petitcodiac` | Route 2 | 5,542.4 to 5,686.5 |
| Petitcodiac to Aulac | `hwy1-petitcodiac-aulac` | Route 2 | 5,686.5 to 5,779.4 |
| Aulac to Borden-Carleton (Confederation Bridge) | `hwy1-aulac-borden-carleton` | Route 16, Route 1 | 5,779.4 to 5,845.0 |

Each later section is served from `/world/legs/<id>/` (the preview build copies them).

## How the sections are joined

`src/world/race-world.ts` (`loadRaceWorld`) loads every package, each checked against its own
manifests, and joins them into one WorldRoute in one shared local frame (`frameOrigin` in the leg
list). That is 150 MB, so the game does not do it: `npm run race:bake` does, once, and the game opens
what it wrote ([Loading](#loading)). The full loader stays the reference that `tests/race-bake.test.ts`
compares the baked road with.

- **Chainage.** Each section keeps its own chainage from zero; the joined chainage is that plus
  the section's join offset (`joinOffsetM`, from scripts/race-legs.mjs): where the section's first
  point lies on the road of the section before it, found by position. Up to Kamloops that is
  national chainage exactly (the Horseshoe Bay to Hope saves keep theirs). Beyond, the packages'
  own lengths drift from the national chainage of their starts (each moves its line onto the
  eastbound carriageway and smooths it). At the section starts the joined chainage is within 20 m of
  national chainage to Golden, 30 m to Brandon and about 110 m to the Ontario border, and **0.5 to
  1.2 km ahead of it from there to the end**: in the Whiteshell the eastbound carriageway, which the
  race takes, is 1.1 km longer than the westbound one the national line follows. So never place
  anything in the east by national chainage: go by position, or by `offsetM` and
  `nationalChainageOffsetM` of its section in `src/race/generated/race-index.ts`.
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
- **Joins beyond Banff.** There the bend also takes up the step along the road (1.5 m at Banff) and
  the lean between the two packages' levels, which 85 m out on the other carriageway is up to
  1.4 m (`roll` and `reachM`, `src/world/section-join-bend.ts`), and a strip lies under each
  carriageway (`joinStrips`). Out to the sides the last tile's ground fills the wedge up to where
  the next section's starts, and the two surveys ease onto each other over up to 260 m
  (`joins.wide`, `src/world/corridor-ground.ts`). Up to Banff the joins are as they were.
- **Level beside the road.** The race's frame leans up to 3.6 degrees from a package's own level.
  Whatever stands beside the road takes its height from `WorldRoute.levelRise`:
  cars on the other carriageway and fuel stops, on every section.
- **Tiles.** Every package's tiles stream through one coordinator. Each tile is prepared exactly
  as its own package would prepare it (its route, frame, grading, medians, interchanges, scenery,
  ground cover, trees, buildings, signs), then moved into the shared frame: rigidly up to Banff,
  vertex by vertex beyond (`moveIntoFrame`).
- **Per-section rules** that look things up by route id (medians, fuel stops, two-way or divided
  road) go through `src/world/route-sections.ts`, which maps a joined chainage to its section.

## Loading

The game knows the whole road from the start and loads the sections as the drive comes near them.

| Part | Holds | Made by |
| --- | --- | --- |
| `src/race/generated/race-index.ts` | Per section: place on the road, carriageway rules, bend at its join, and the name, size and SHA-256 of each of its files. Part of the game's code. | `npm run race:bake` |
| `assets/geodata/race/line-<sha16>.bin` | The joined centreline (3.7 MB): the very numbers of the packages to km 944 and wherever tiles or sections meet, elsewhere to a tenth of a millimetre | the same |
| `assets/geodata/race/tiles-<sha16>.json` | Every tile of the road, medians, ground materials, credits (2.1 MB) | the same |
| `src/race/open-race-world.ts` | Opens these and the first section | |
| `src/app/race-section-store.ts` | Loads and lets go of the sections; the page and the tile worker have one each | |

- **When.** Once a second the game asks for the sections from 3 km behind the car to 20 km ahead, or
  as far as it gets in 150 s. A section goes when it is more than 25 km behind or 40 km ahead, unused
  for a minute, and no tile made from it is installed. A tile at a join waits for both sections.
- **What.** Route package, elevation grid, tile list, planting ([SECTION-COMPANIONS.md](SECTION-COMPANIONS.md)),
  water ([SECTION-WATER.md](SECTION-WATER.md)) and mapped land use, 1.5 to 4.8 MB for the sections beyond Banff. The tiles themselves
  stream as before ([NATIONAL-STREAMING.md](NATIONAL-STREAMING.md)).
- **When it fails.** A passing failure is tried again. A file that does not match the index means a
  newer version of the game is online: the game says so and asks for a reload.
- **The index names every file by its checksum.** Any change of a package, a companion or water file
  or the leg list makes it out of date: run `npm run race:bake` and commit the index with the files it
  wrote. `npm run race:check` and `tests/race-bake.test.ts` fail until then, and `npm run build` stops at
  a file that is not the one in the index.

`npm run dev:race` serves the whole race from the packages with live reload, without a build.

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
on hills still uses the frame's grade, off by up to about 4% at Horseshoe Bay and Banff, 6% in the
Alberta foothills, falling away to none at Regina.

### East of Banff

A tangent frame cannot cross the country: at Prince Edward Island the ground is 1,200 km below it.
So the frame is that tangent frame only up to longitude -115.45, just past the end of the Golden to
Banff section, and a bent map beyond (`src/world/drive-frame.ts`, `DriveFrame`):

- **Up to the line** the same code gives the same numbers, to the last bit; a package whose tile
  ends west of it (`RIGID_LIMIT_LON`; `RIGID_FRAME_LIMIT_LON` in `scripts/race-legs.mjs`) still
  moves by one rigid transform. Such a section may reach at most `MAX_FRAME_REACH_M` from the origin.
- **From about Regina on** it is a Lambert conformal conic map laid flat: +y is up.
- **Between**, the map leaves the line at the tilt the tangent frame has there and is bent level
  over 700 km like a sheet of paper, which costs no scale. Over the first 2.45 degrees of longitude
  the tangent frame is eased into it.

A point stands at its place on that surface plus its height along the surface's normal, so heights
and grades are exact against the local vertical. Lengths along the road are within 0.08 % of the
true ones (0.065 % is the best any flat map of this route can do); chainage stays the packages' own.
The frame leans from the vertical by at most 3.6 degrees, at Calgary. True north turns away
from +z by up to 42 degrees at the eastern end: the sky follows it with the vertical
(`TransCanadaGame.syncVertical`), as do the reflections and the clouds' drift once the turn passes
5 degrees (`skyTurn`, src/render/atmosphere.ts), and the minimap subtracts it (`trueNorthRad`).

Coordinates reach 4,000 km, where a 32-bit number only resolves a quarter of a metre. Whatever is
kept in a `Float32Array`, a mesh or a collider is kept against an anchor near it, and the anchors in
doubles, on multiples of 256 m that 32 bits hold exactly: tiles, trees, fuel stops, far land,
fixtures (`PhysicsWorld` places them again from their own doubles at every origin shift).

`WorldRoute.frame` is only a `FrameLike` (`toLocal`, `toGlobal`). Code that moves between two
packages, or needs `transformTo`, uses `WorldRoute.packageFrame`, which a joined route does not have.

## Checkpoints

- Every 10 km of joined chainage (`INTERVAL_CHECKPOINT_M`, src/race/checkpoints.ts).
- Every place in the leg list: corridor survey junctions, fuel communities and passes, and
  communities from BC Geographical Names and, east of Banff, the Canadian Geographical Names
  Database, each projected onto its section by position; and the finish line of every section
  but the last (Hope, Cache Creek, Kamloops, Salmon Arm east, Revelstoke east, Golden east,
  Banff and so on, the provincial borders among them).
- The race finish is the last section's line: Route 1 at Borden-Carleton, past the bridge, at joined
  km 5,843.57. It lies on the last straight, 1.4 km before the end of the road: after it come two bends
  of about 200 m radius. The game starts to brake a car where it could not stop on the road left after
  the line, so a line nearer the end had every fast car braking in those bends and leaving the road.

## Region, road name, story and weather along the way

- **Road name.** The HUD names the road of the section the car is on (`roadName` in the leg list,
  "Highway 1" without one, `roadChanges` where the name changes inside the section, with a `heading` of its own where the
  new road runs another way): "Follow
  Highway 17 east · 12.3 km to Kenora". A test compares it with the National Road Network's numbers.
- **Story.** A leg's `chapter` starts one metre into it; the chapters are in `src/race/story.ts`.

  | Chapter | Starts at joined km | Section |
  | --- | --- | --- |
  | pacific-launch | 0.0 | Horseshoe Bay to Hope |
  | canyon-run | 171.3 | Hope to Cache Creek |
  | continental-divide | 943.9 | Banff to Scott Lake |
  | out-of-mountains | 1,017.4 | Scott Lake to Strathmore |
  | redline | 1,412.1 | Saskatchewan border to Swift Current |
  | prairie-pursuit | 2,064.3 | Manitoba border to Brandon |
  | canadian-shield | 2,552.9 | Ontario border to Kenora |
  | into-night | 3,080.3 | Thunder Bay to Nipigon |
  | capital-run | 4,485.8 | Arnprior to Casselman |
  | autoroute | 4,668.6 | Quebec border to Boucherville |
  | atlantic-pursuit | 5,266.4 | New Brunswick border to Perth-Andover |
  | final-escape | 5,779.4 | Aulac to Borden-Carleton |

- **Challenges.** Every region and chapter pair along the road has at least one challenge written
  for it (`regionalEvents`, src/race/director.ts).
- **Weather.** Temperatures follow the section's region (`regionTemperatureC`, src/race/weather.ts,
  modelled); rain and fog come more often by the coasts.
- **Clock.** `src/world/time-zones.ts` picks the time zone by longitude: Mountain from west of
  Golden, Central from Saskatchewan, Eastern from west of Upsala, Atlantic from New Brunswick.

## Fuel stops

One file per section in `tools/fuel/`.

- **To Banff** they stand at the corridor survey's fuel communities (`npm run stations:build -- <file>`,
  one generated module each, listed in `src/world/fuel-stations.ts`): Boston Bar, Lytton, Spences
  Bridge, Savona, Kamloops, Monte Creek, Chase, Salmon Arm, Sicamous, Revelstoke, Golden, Field and
  Lake Louise, plus the Horseshoe Bay to Hope stops. Revelstoke to Golden (148 km over Rogers Pass)
  has none, as on the real highway.
- **Beyond Banff** 98 stops from Canmore to Port Elgin, at mapped stations where there is one near.
  `npm run companions:build` puts all of them into one module, `src/world/generated/hwy1-east-stations.ts`,
  because the race asks for every stop at the start. No two are farther apart than the shortest range
  of a car at full speed ([SECTION-COMPANIONS.md](SECTION-COMPANIONS.md)).

## Adding a section

Sections beyond Banff are made in this order; each step reads what the ones before it wrote. After a
change to an existing section, start at the step that reads what changed, and always end with the bake.

1. **Keep today's saves.** If the road gets longer, or the route of an existing section is built again, first
   write its identity (`routeHash` in `src/race/generated/race-index.ts`) at the end of `OLDER_ROUTE_HASHES`
   in `src/race/older-routes.ts`. Players' saves and replays name it, and the changed game refuses them without it.
2. **Survey and stage** (`tools/corridor/hwy1-<id>.json`, `tools/hwy1/<id>.json`), written from data by
   `python tools/geodata/build_east_corridor.py build` ([CORRIDOR-TOOLS.md](CORRIDOR-TOOLS.md)).
3. **Package:** `node scripts/hwy1/build-leg.mjs --stage <id>`, starting on the last knot of the section
   before it (reads the elevation model over the network).
4. **Leg:** add it at the end of `tools/legs/highway-1-legs.json` (servedAt `/world/legs/<id>/`, places, a
   line finish with at least 150 m of run-out, for the last leg on a straight with 1 km or more) and name it as
   `next` of the leg before it. Then `npm run legs:build`.
5. **Planting, ground, land use and fuel stops:** write the four files of [SECTION-COMPANIONS.md](SECTION-COMPANIONS.md),
   `npm run osm:fetch tools/osm/hwy1-<id>-roadside.json` (network), then `npm run companions:build -- <id>`.
   Nothing has to be registered by hand.
6. **Water:** `npm run water:build -- <id>`, and its neighbours again, which share lakes and rivers with it.
7. **What covers the whole road:** `npm run section-joins:build`, `npm run credits:build`, `npm run map:build`
   (a new region goes into `tools/minimap/highway-1-map.json`), and `npm run farterrain:fetch` (network) and
   `npm run farterrain:build` where the road leaves the far land there is.
8. **Bake, last:** `npm run race:bake`. It writes nothing while step 1 is missing. (A road that was never online
   has no saves: `npm run race:bake -- --unreleased`.)
9. **Drive the new join:** `TCR_RACE_DRIVE=<from>:<to> npx vitest run tests/race-through-drive.test.ts`.

The start must lie within 8 m of the previous section's road and within 200 m of its end
(`MAX_JOIN_STEP_M`, `MAX_JOIN_RUNOUT_M` in `scripts/race-legs.mjs`).

## Saves

The race saves to `transcanada-race-saves-v2`. A save of the old Horseshoe Bay to Hope drive is
moved onto the one stage (positions transformed into the shared frame; a run finished at Hope
races on). Saves of the old separate stages (Hope to Cache Creek, Cache Creek to Kamloops) are
not moved, and replays recorded on those routes do not import. Saves and replay files of earlier,
shorter releases of the one stage do (`src/race/older-routes.ts`).
