# Roadside vegetation (Hope drive)

Status: **modelled**. The kind of planting beside each stretch of the Hope drive is a
judgement from satellite imagery viewed as a visual reference only (Google Maps, viewed
2026-12-12). No tree, field, hedgerow or forest edge was traced or copied, and no tree
inventory or land-cover data set is used. Stretch limits follow the municipal boundaries
already in the repository where they matter. Water spans under bridges are modelled.

## Files

| File | Role |
| --- | --- |
| `tools/vegetation/hope-highway-1.json` | Source of truth (schema `tcr-vegetation/1`): species heights, planting profiles, stretches per side, water spans. |
| `scripts/vegetation-stretches.mjs` | `npm run vegetation:build` validates the JSON against the packaged route and writes the module; `npm run vegetation:check` fails if it is out of date (the test suite also checks). |
| `src/world/generated/hope-highway-1-vegetation.ts` | Generated. Do not edit. |
| `src/world/vegetation-spec.ts` | Types and the species list (same order as the foliage cards). |
| `src/world/roadside-vegetation.ts` | Planner: trees in route space (chainage, side, distance beyond the verge), per 100 m cell with a seed from the cell, so every streamed tile plans the same trees. |
| `src/render/roadside-trees.ts` | Placement on the streamed tile terrain and the placement rules below. |
| `src/render/coastal-foliage.ts` | Procedural alpha-tested foliage cards: western red cedar, Douglas-fir, veteran cedar, western hemlock, bigleaf maple, black cottonwood, red alder, Lombardy poplar. |
| `tests/roadside-vegetation.test.ts` | Generator, planner density per stretch, placement rules. |
| `tests/tree-survey.test.ts` | Opt-in survey of selected trees per side and distance band (`TCR_TREE_SURVEY`). |

## Profiles

A profile is a list of layers. Each layer has an arrangement, a density in trees per km on
one side (before ground checks), a distance band beyond the verge edge and species weights.

- `scatter`: single trees; `nearBias` above 1 crowds them toward the road.
- `clumps`: groups (farmstead shelter, woodlot remnants, park planting).
- `rows-across`: field-boundary hedgerows running away from the road.
- `row-along`: a broken line parallel to the road (fence line, right-of-way edge).

| Stretch (km) | Left / right | Basis (visual reference) |
| --- | --- | --- |
| 0 – 11 | coastal conifer forest | Horseshoe Bay and the Upper Levels: closed forest close to the road, rock outcrops. |
| 11 – 22.9 | North Shore belts | Conifer-rich belts between the highway and neighbourhoods. |
| 22.9 – 52 | urban mixed belts (Burnaby Lake: riparian woodland on the left) | Narrow mixed belts, then yards and industry. |
| 52 – 65, 85 – 97 | suburban scattered | Wide grass verges, scattered and clumped deciduous trees, belts at the right-of-way edge. |
| 65 – 85, 97 – 100, 128 – 134 | rural woodlots / open farmland | Acreage with woodlots and hedgerows; berry fields to the right-of-way. |
| 100 – 108.5 | Sumas Prairie | Open reclaimed lake-bed fields, very few trees near the road. |
| 108.5 – 128 | open farmland | Chilliwack fields; trees at farmsteads and hedgerows. |
| 134 – 160.2 | valley mixed forest (Fraser riverbank strip on the left, km 148 – 156) | Dense mixed forest both sides; the Fraser within 40 – 80 m on the left near Peters Road. |
| 160.2 – end | clearings / valley forest | Flood and Hope: clearings, small farms and RV parks on the left, forest on the right. |

Forest stretches keep the original game's density (about 350 planted trees per km per
side before ground checks).

## Placement rules

- A tree stands on the streamed terrain of its tile, sunk 30 cm, and never on a slope
  steeper than about 44 degrees.
- Never on the pavement or verge of either carriageway: the distance to the nearest road
  point must exceed the verge edge (half width + 10 m on the outside, the opposite
  carriageway's outer verge + 6 m on the median side).
- Never in mapped OpenStreetMap water beside the road, nor within 2.5 m of a drawn
  building ([OSM-ROADSIDE.md](OSM-ROADSIDE.md)).
- Never in the modelled water spans under bridges (Capilano, Lynn, Seymour, Burrard Inlet,
  Brunette, Fraser at Port Mann, Sumas River, Vedder Canal).
- Beside a bridge deck only trees whose crown stays below the deck stand. This replaced
  the earlier blanket rule that left every tree out within 160 m of any bridge, which
  produced bare 100 m gaps beside short dry bridges.

The legacy whole-route forest used outside the streamed Hope drive is unchanged.

## Solid trunks (December 2026, round 6)

The streaming installer (`src/app/world-streaming-pilot.ts`) places each terrain tile's
trees once with `placeTileTrees` on the final graded terrain; the renderer draws exactly
those (`SurfaceMesh.trees`) and the physics world gets the same trees as trunks, so what
you see is what you hit.

- `trunkFor` (`src/render/roadside-trees.ts`): a vertical cylinder from 1 m below the
  ground to 6 m up (or the drawn trunk top, if lower), as thick as the drawn trunk's base
  times a species factor (veteran cedar 1.25, cedar 1.1, fir and cottonwood 1.0, hemlock,
  maple and pine about 0.9, poplar 0.85, alder 0.8; modelled). Big sagebrush and anything
  under 3 m tall is not solid: a car drives through it.
- `TreeColliderField` (`src/app/tree-colliders.ts`): only trunks within 180 m of the player
  have a Rapier collider, refreshed every 20 m of travel from a 32 m grid, pooled and
  recycled. Trunks are in their own collision group that the wheel suspension rays skip.
- A hit is an ordinary contact-force impact (`PhysicsWorld.lastImpact`, with `tree` set),
  so damage and impact sound apply as for barriers.
- `tests/tree-clearance.test.ts` (opt-in) streams every tile of the Hope drive and both
  Highway 1 legs and checks every solid trunk against the actual road (ramps and
  crossroads included) and shoulder surfaces: none within the trunk radius + 1.5 m.
  Result (December 2026): Hope 68,304 trunks, nearest road surface 9.5 m from a trunk;
  Hope to Cache Creek 39,905 and Cache Creek to Kamloops 2,602, none within 10 m.
- Cost (synthetic benchmark, 60 s at 108 km/h): 0.027 ms per physics step with no trees,
  0.063 ms with Hope-like forest (about 140 active colliders), 0.113 ms with a very dense
  forest (about 500 active).

The forest behind the planted trees is solid too since 26 December 2026, by other code
(`src/app/land-solids.ts`): see [SURROUNDINGS.md](SURROUNDINGS.md#what-stops-a-car).

## Software snapshots

`tests/support/null-scene.ts` records the procedural texture painting as SVG, and
`prepareCardTextures()` in `tests/support/scene-raster.ts` renders the foliage textures to
pixels, so the snapshot pictures draw each card with its painted texture and alpha cut-off.
Light is still a flat Lambert term per card, with no shadows, mipmaps or GPU shading:
the pictures are a fair placement and silhouette check, not GPU evidence.

## Adding a route or a stretch

Copy the JSON, set `routeId` and `routeFile`, list stretches end to end from 0 to the
route end, name every profile used, and give evidence for each stretch in words. Run
`npm run vegetation:build`, then the tests.

## Which kinds grow where, and the forest behind (23 December 2026)

- **Mix by place** (`src/world/forest-mix.ts`). `forestMix({lon, lat, heightM, wet})` gives the share of each kind at a place, after British Columbia's biogeoclimatic zones: Coastal Western Hemlock to Hope, Mountain Hemlock above it, the drier canyon, Bunchgrass and Ponderosa Pine from Lytton to Kamloops, Interior Douglas-fir on the slopes above, Interior Cedar-Hemlock from the Shuswap to Revelstoke and Golden, Engelmann Spruce-Subalpine Fir in Rogers Pass and Kicking Horse Pass, Montane Spruce and the montane forest of the Bow Valley. Wet banks get cedar, cottonwood and willow. Shares are our own estimates from the zone descriptions, not a forest inventory.
- **Sources read:** the province's zone descriptions as summarised on Wikipedia ("Biogeoclimatic ecosystem classification"), the province's pages on western larch and alpine larch, and WWF's page on the Alberta mountain forests (NA0518).
- **Eight more kinds** besides the planted sixteen: western larch, grand fir, white spruce, western white pine, vine maple, willow, Rocky Mountain juniper and standing dead trees.
- **Planted trees stay where they were**, with the same height and the same solid trunk. About half are now drawn as another kind of the same build that grows at that very place.
- **The forest behind them** (`src/render/look/forest-fill.ts`) is drawn only: up to 5,400 trees a kilometre and side, from 10 m beyond the grass edge to 190 m out, closest in the first 50 m. It uses the same checks as the planted trees (water, buildings, ramps, stations, bridges, cliffs). A car that leaves the road by more than about 10 m drives through these trees.
- **Seasons:** broadleaved trees are bare in winter and coloured in fall, each kind its own; larches turn gold; evergreens stay green. Snow lies on trees above the season's snow line (`src/world/snow-line.ts`).

## Known limits

- Stretch kinds and water spans are modelled from imagery viewed as reference, not from a
  land-cover or tree data set. OpenStreetMap land use, fetched on 22 December 2026, overrides the stretch per 100 m
  and side where it is mapped ([OSM-ROADSIDE.md](OSM-ROADSIDE.md)); the modelled stretches
  apply elsewhere.
- Broadleaf trees keep summer foliage all year; there is no seasonal colour or leaf fall. With
  Christmas scenery they are frosted white, and conifers carry snow (`src/render/snow-cover.ts`).
- Trees are three crossed cards; seen from straight above they read as stars, and the
  crowns do not self-shadow.
- Only the streamed Hope drive uses the stretch planting; the legacy whole-route forest
  and other routes keep the original three conifers.
- The legacy whole-route forest has no trunk colliders; only streamed tiles do.
- Trees do not react when hit (no shake or fall), and the chassis collision box stops about 4 % of
  the car's length short of each end, so a stopped car can show a hand's width of air in front of the trunk.
