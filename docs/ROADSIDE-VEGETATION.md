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
- Never in the modelled water spans under bridges (Capilano, Lynn, Seymour, Burrard Inlet,
  Brunette, Fraser at Port Mann, Sumas River, Vedder Canal).
- Beside a bridge deck only trees whose crown stays below the deck stand. This replaced
  the earlier blanket rule that left every tree out within 160 m of any bridge, which
  produced bare 100 m gaps beside short dry bridges.

The legacy whole-route forest used outside the streamed Hope drive is unchanged.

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

## Known limits

- Stretch kinds and water spans are modelled from imagery viewed as reference, not from a
  land-cover or tree data set; OSM landuse could refine them later (Overpass was not
  reachable when this was written).
- Broadleaf trees keep summer foliage all year; there is no seasonal colour or leaf fall.
- Trees are three crossed cards; seen from straight above they read as stars, and the
  crowns do not self-shadow.
- Only the streamed Hope drive uses the stretch planting; the legacy whole-route forest
  and other routes keep the original three conifers.
