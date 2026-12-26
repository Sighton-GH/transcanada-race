# Water of the sections beyond Banff

Lakes, rivers and the sea beside and under the road of the 40 sections from Banff to
Borden-Carleton. Up to Banff nothing changes: those sections have no water file, and their
water comes from `tools/corridor/hope-highway-1.json` and the scenery files as before.

| Part | Where |
|---|---|
| Builder and check | `scripts/section-water.mjs` (types for the tests in `scripts/section-water.d.mts`) |
| Data, one file per section | `assets/geodata/hwy1-<id>/world/water-<sha16>.json` |
| Format | `SectionWaterFile` in `src/world/section-registry.ts` |
| Reading, shaping the ground, surfaces | `src/world/section-water.ts`, called from `src/world/corridor-ground.ts` |
| Tests | `tests/section-water.test.ts` |

```
npm run water:build [-- <id>...]   # writes the files, removes the one each replaces
npm run water:check [-- <id>...]   # recomputes and compares, writes nothing
```

Both work offline from the saved map answers. The file name carries the hash of its content, so
**the race index has to be baked again after a build** (`npm run race:bake`,
[RACE-ROUTE.md](RACE-ROUTE.md#loading)).

## Where the water is

- **Outlines** are the water areas of the section's OpenStreetMap download
  (`assets/geodata/osm-roadside/hwy1-<id>/raw`): `natural=water`, `bay` and `strait`, river banks,
  docks and reservoirs. Intermittent, covered and underground water and sewage basins are left out.
  The downloads of the two neighbouring sections are read as well, for areas at a join.
- An area that touches the 450 m strip comes with its whole shore. Inside and outside is counted
  along scan lines over the complete outline, islands included, so an area that closes hundreds of
  kilometres away (Lake of the Woods, Lake Nipigon, the St. Lawrence) is filled correctly. Only
  cells within the ground's reach of the road are kept.
- An outline with loose ends less than 250 m apart is joined there and reported. One with a larger
  gap has a part missing: it is left out and reported as `LEFT OUT`, never guessed.
- **The sea** at the Confederation Bridge has no outline in the map. It is taken from the terrain:
  the connected ground at sea level around a place on the bridge (`SEA` in the script).

## How high it stands

The map has no levels. They come from the terrain package (MRDEM 30 m), whose water surfaces are
levelled: the ground heights inside a lake are its level. Heights are compared in CGVD2013 and
written as WGS 84 ellipsoidal heights, like everything in the package.

- Standing water has one level per body (lower quartile of the ground inside it). Rivers have a
  local, smoothed level that falls along them.
- Ground within 18 m of the pavement was shaped for the road and is not used.
- Where the detailed terrain has a gap, the level comes from the nearest ground, eased onto the
  coarse grid as the game does with the land there.
- **At a join** a lake takes the level of the section that sees more of it. A river is eased to the
  mean of both sections over the last 300 to 700 m.
- Water stays 0.45 m below a road beside it. A quarter cell beside a road that lies lower is left
  out. Under a deck the water stays 1.6 m below the road surface.

## Format

A grid of 40 m cells in the package's own frame, each with 4 x 4 quarter cells of 10 m.

- `cells`: flat list of `i, k, mask, level`. The mask has one bit per quarter cell
  (4 x row + column, rows along z). The level is in centimetres.
- `runs`: flat list of `i, k, count, level`, for `count` whole cells in a row along x at one level.
  This keeps the largest file at 221 KB and all 40 at about 2.2 MB.
- `tone`: `sea`, `silty` for prairie rivers and the tidal ones at the Bay of Fundy, else `clear`.
- `routeSha256` ties the file to its route; `licences` holds the attribution.

## In the game

`shapeLand` lowers the ground under water to a bed at most 1.2 m deep and lifts land at the shore
just above it. `waterOverGround` draws the surface on the ground's own triangles, so the shore has
no gap. The surfaces are visual only and do not collide.

## Known limits

- Water farther than 450 m from the road is only there if its area reaches into that strip. Lake
  Superior does not come that near the packaged road, so it is in no file.
- One area is left out for want of a level: way 18017541 in `banff-kananaskis`, 1.7 km from the
  road at the section's end. Areas past the ends of a section have no terrain and are counted in
  the build log.
- One outline is open in the map itself and was joined over 81 m: way 1323050484, an oxbow in
  `ste-anne-ontario`.
- The shore follows 10 m squares and can look slightly toothed from the air.
- Levels are those of the survey's day. There is no tide, flood or ice. Bed depths are modelled.

## Licences

Outlines: © OpenStreetMap contributors, Open Database License (ODbL) 1.0. Levels: Natural Resources
Canada, CanElevation MRDEM 30 m DTM, Open Government Licence - Canada, through the terrain package.
