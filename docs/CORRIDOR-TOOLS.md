# Corridor tools

These tools shape the drivable Highway 1 corridor on top of the published
National Road Network (NRN) route package. They let the lane counts, median and
other-direction carriageway be extended from data instead of hand-edited
numbers, and they give a way to look at the result without a GPU browser.
Everything runs offline; nothing here fetches data at runtime.

| Tool | What it does | Run with |
|---|---|---|
| `tools/corridor/<name>.json` | Lane sections, median and opposite carriageway for one route, with evidence | edit by hand |
| `scripts/corridor-sections.mjs build` | Validates the JSON against its route and writes `src/world/generated/<name>.ts` | `npm run corridor:build` |
| `scripts/corridor-sections.mjs check` | Fails if the JSON is invalid or the generated module is stale (also a unit test) | `npm run corridor:check` |
| `scripts/corridor-sections.mjs from-overpass` | Suggests lane sections from a saved OpenStreetMap Overpass result | `npm run corridor:from-overpass -- --overpass ways.json` |
| `src/world/centreline-smoothing.ts` | Rounds the NRN polyline into arcs and repairs digitising jogs, keeping chainage | runs when the route loads |
| `tools/legs/highway-1-legs.json`, `scripts/race-legs.mjs build` / `check` | Sections of the one race stage in road order (join offsets), their worlds, place checkpoints and finish; writes `src/race/generated/highway-1-legs.ts` (checked by `tests/race-legs.test.ts`) | `npm run legs:build` |
| `scripts/section-companions.mjs build` / `check` | Planting, ground, land use, buildings and fuel stops of the sections beyond Banff, loaded with their packages ([SECTION-COMPANIONS.md](SECTION-COMPANIONS.md)) | `npm run companions:build` |
| `scripts/section-water.mjs build` / `check` | Lakes, rivers and the sea of the sections beyond Banff, loaded with their packages ([SECTION-WATER.md](SECTION-WATER.md)) | `npm run water:build` |
| `scripts/section-joins.mjs build` / `check` | Median widths where two sections beyond Banff meet; writes `src/world/generated/section-joins.ts` (checked by `tests/section-roads.test.ts`) | `npm run section-joins:build` |
| `tools/geodata/build_east_corridor.py build` / `check` | Surveys and stages of the 40 sections beyond Banff (`tools/corridor/hwy1-<id>.json`, `tools/hwy1/<id>.json`) and the eastbound line, from the National Road Network and kept OpenStreetMap answers ([DATA-PROVENANCE.md](DATA-PROVENANCE.md), "Making the surveys again"). Not edited by hand. | `python tools/geodata/build_east_corridor.py check` (Python, numpy) |
| `scripts/race-bake.mjs build` / `check` | The whole race road as the game opens it: index, centreline and tile list ([RACE-ROUTE.md](RACE-ROUTE.md#loading)). Last step after any change to a section (checked by `tests/race-bake.test.ts`) | `npm run race:bake` |
| `tests/corridor-snapshots.test.ts` | Drives the real streamed tiles and renders PNG views in software | see below |

## Corridor file

`tools/corridor/hope-highway-1.json` is the source of truth for the Hope drive
(`nrn-bc-hope-offline-v1`). Fields:

- `minLanesEachWay`: lanes used where the NRN width is narrower (2 for Highway 1).
- `laneTaperM`: length over which a lane is added or dropped.
- `laneSections`: stretches where the NRN width under-counts the through lanes.
  Each needs `fromM`/`toM` chainage, `lanes` (through lanes in one direction,
  not counting exit or auxiliary lanes), `place`, `evidence` in words, and
  `osmWays` when the count came from OpenStreetMap.
- `median.kind`: the default median, always `concrete-barrier`.
- `medianTaperM` and `medianSections`: stretches whose median differs from the
  default. Each gives `fromM`/`toM`, `kind` (`grass`, `w-beam` or
  `concrete-barrier`), `widthM` between the two carriageways' inside paved
  edges (grass 4 to 40 m, W-beam 3 to 20 m, concrete exactly 1.1 m), for a
  grass median `barrier` (`none` or `cable`), `place`, `evidence`, optional
  `sources` (names of the pages or documents read, no copied text) and
  `status`. The width eases in and out over `medianTaperM` beyond each end
  unless the next section touches (touching sections must share the width).
  The build refuses tapers over interchanges (their ramps follow the
  carriageway edges), bridges, tunnels or another section.
  `src/world/medians.ts` turns the sections into a median per chainage: below
  2.2 m it is still the concrete barrier; wider, the other direction moves
  out, a grass swale (about 1:7 sides, at most 0.9 m deep) fills the median,
  a cable barrier (three ropes on posts every 5 m) or double W-beam (posts
  every 2 m) stands down its middle in its own galvanised-steel `rail`
  surface (`src/world/median-rails.ts`, collides), and bridges become twin
  decks with a parapet on each inside edge.
- `roadsideSections`: stretches whose outside roadside is `open` (paved
  shoulder to a ditch or field): no guardrail on high fills there, only
  bridge parapets. Same `place`/`evidence`/`sources`/`status` fields.
- `waterCrossings`: rivers and sea under bridges. Each gives the bridge span
  (`fromM`/`toM`, which must be a bridge in the route), where the water lies
  under it (`waterFromM`/`waterToM`), the water level (`levelCGVD2013M`) and
  geoid height (`geoidM`), how far the water plane reaches across the road
  (`halfWidthM`), how far above the water terrain is carved down into a bed
  (`carveM`, for ravines the 30 m terrain smooths away), a `tone` (`silty`,
  `clear` or `sea`), optional `clearSpanM` (a main span kept free of piers,
  centred on the water), `evidence` and `status`.
  `node scripts/corridor-sections.mjs water-levels` reads the terrain under each
  crossing from the route tiles and suggests levels and geoid heights.
- `opposite.exclusions`: stretches where the other direction's carriageway is
  not drawn. Tunnels and the run-out past the finish are already excluded.
- `interchangeDefaults` and `interchanges`: diamond interchanges with a crossroad
  bridged over the highway. Each gives `id`, `exit` (exit number), `name`,
  `chainageM` (crossroad centre), `type` (`diamond`, `half-diamond` or
  `overpass`), `crossing` (`over` only for now), `ramps` (each with
  `carriageway` `with`/`against`, `kind` `off`/`on`, `goreM` and optional
  `parallelM`), `evidence` and `status`. The defaults set the taper, parallel
  deceleration/acceleration lane lengths, the ramp terminal offset, bridge
  clearance (5.4 m) and deck depth, and crossroad lanes. The build refuses
  interchanges on highway bridges or tight curves, gores out of order or
  closer than 220 m to the crossroad, ramps steeper than 6 % on average,
  overlaps and lane-section changes inside an interchange.
  `src/world/interchanges.ts` turns each one into ramp, gore and crossroad
  pavement, earthworks, paint and bridge concrete for the streamed tiles.
- `status`: `modelled` until a stretch has been checked against a source.

After editing, run `npm run corridor:build` and commit the JSON and the
generated module together. `src/world/highway-lanes.ts` reads only the
generated module. The build refuses overlapping sections, sections shorter than
the taper, lane counts outside 2..5, missing evidence, unknown median kinds and
chainages outside the route.

## Suggesting lanes from OpenStreetMap

1. On a machine that may use the public Overpass API, save the Highway 1
   carriageways with their geometry, for example at
   <https://overpass-turbo.eu/> (Export, raw data):

   ```
   [out:json][timeout:180];
   way["highway"~"^(motorway|trunk)$"]["ref"~"(^|;)1($|;)"](49.0,-123.3,49.45,-121.4);
   out geom;
   ```

2. Run `npm run corridor:from-overpass -- --overpass ways.json`. It projects
   every motorway or trunk way within 40 m of the route, keeps the ones that run
   alongside it, samples the through lanes each 20 m in each direction, folds
   changes shorter than 400 m (ramps and merges) into their neighbours, and
   prints suggested sections, unmapped stretches and the differences from the
   current JSON. `--min-run` and `--max-offset` change those limits.
3. Check each suggestion against imagery, name the place, and copy the ones you
   accept into the JSON. Keep the OSM attribution in `licences` (ODbL 1.0).

The importer only suggests. It never writes the JSON, because OSM lane tags can
count exit lanes and collector roads as through lanes.

## Rounded centreline

The NRN package is a polyline of short straight chords with a sharp kink at
every vertex. `prepareHopeCorridor` in `src/world/route.ts` applies the lane
sections, tapers width changes, then calls `smoothCentreline`:

- Each kink becomes a circular arc tangent to both chords, with the apex moved
  at most 1.5 m from the published line.
- A pair of opposite kinks of 45 degrees or more within 40 m is a digitising
  jog (one at km 24.7 moved the road 8 m sideways and back). It is replaced by a
  smooth blend from the line before to the line after.
- The chainage of every station is kept, so checkpoints, scoring and saves do
  not move. Stations slide along the curve to absorb the shorter arc length, and
  every segment stays within the route validator's 0.5 % scale limit.
- The published package stays available as `route.source`; baked tiles are
  checked against it before being fitted to the smoothed route.

`smoothCentreline` returns a report with the corners, jogs, the largest shift
and the turn rate before and after. Use it when adding another route.

## Opposite carriageway

Highway 1 is divided from Horseshoe Bay to Hope, but the NRN package has one
centreline. `route.hasOppositeCarriageway(chainage)` decides where the other
direction is drawn. `gradeCorridor` paves it, with its verge, beyond the median
barrier and keeps the terrain below it, and the renderer mirrors the lane paint
onto it. Its true alignment, where the carriageways split apart, is modelled,
not measured; see [known issues](KNOWN-ISSUES.md#continuous-hope-reconstruction).

## Barriers, bridges and water

`gradeCorridor` returns the median and outside barriers as their own surface
(`barrier`, concrete material, same collision as before). Every barrier run ends
in a closed end cap, and on bridges a parapet also runs along the other
carriageway's outer edge. The `structure` surface holds the bridge concrete: a
1.8 m deck fascia and soffit under every bridge row, widened under the
parapets; pier caps with a column under each carriageway; and at each true end
of a bridge an abutment wall down into the ground, with wing walls under the
approach fill. Piers are at least 42 m apart, further on tall bridges
(1.8 × clearance, at most 110 m), and stay out of `clearSpanM`. The streaming
pilot collides with the structure (joined with the interchange overpass
concrete) like the barriers, so a car stops at a pier or abutment. The renderer
keeps the authored faces of the barrier, rail and structure surfaces (both
windings, flat normals; `partitionStreamedSurface` in
`src/render/mesh-geometry.ts`), so a deck's underside and its sides are seen
from below and beside. Ground surfaces still face up. `src/world/water-crossings.ts` draws each crossing's water as a
level plane in the game frame (visual only; the terrain decides the shoreline)
and carves terrain in the water span below it, never beside the road beyond the
bridge. Bridge towers and stay cables (Port Mann) are not drawn.

## Snapshots without a GPU browser

When no WebGL browser is available, render the real Babylon scene in software:

```sh
TCR_CORRIDOR_SNAPSHOTS=assets/geodata/hope-drive/world \
TCR_CORRIDOR_OUT=artifacts/temp/corridor-snapshots \
TCR_CORRIDOR_CHAINAGES=3700,24700,31000,60000 \
npx vitest run tests/corridor-snapshots.test.ts --silent=false
```

It drives the car in the right lane, on the paved shoulder, with two wheels on
the gravel, off the road and back, then renders a chase view, a driver's view,
a view from 120 m above and a roadside view at each chainage. `snapshots.json`
records impacts, damage, grounded wheels, how far past the white line the car
was, and how far the road surface sits above the route. `index.html` shows the
pictures together. These are flat-shaded software renders for checking geometry;
they are not evidence of GPU image quality or frame rate.
