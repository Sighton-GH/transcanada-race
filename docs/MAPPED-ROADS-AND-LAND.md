# Mapped ramps and crossroads, and the land away from the road

Two parts of the picture that come from open data instead of being modelled (23 December 2026).

## Rechecking the joined road

Run `npm run road-links:check` to check generated links, signs and fitted land.
Use `TCR_EDGES=0-944 TCR_EDGES_EVERY=200 npx vitest run tests/road-edges.test.ts`
for the two-angle chassis check. Smaller intervals are useful in towns.
Run `TCR_WALKS=0-944 npx vitest run tests/footbridge-landings.test.ts` for the deck ends.
`TCR_LINKS` and `TCR_HIGHWAY` cover the paved driving lines.
Use the same kilometre ranges on both sides of a change. The checks are expensive.
The normal suite also checks the texture phase and rise at every merge and diverge.

## Ramps, crossroads and roads under the highway

`npm run road-links:build` turns OpenStreetMap roads near Highway 1 (`tools/road-links/highway-1-roads.json.gz`,
kept from the owner's map file by `scripts/road-links.mjs import`) into `src/world/generated/road-links/*.ts`:
per interchange a list of links with their mapped line, lanes, direction, level, bridges and what they join.
`src/world/road-links.ts` plans them on the game's highway at run time, `src/world/road-link-meshes.ts` builds
them per tile and `src/world/corridor-ground.ts` shapes the ground under them.

- **Line.** A link follows the map, moved sideways by the difference between the mapped highway and the drawn one,
  so gores and mouths meet the drawn edge lines. Exit lanes taper in over 75 m, entries out over 75 m after a full lane.
- **Height.** Each link climbs at most 7 % (ramps, up to a third more where the map leaves no room), clears what it
  crosses by 5.3 m (one over the other as mapped), and lies level with every road it shares pavement with.
- **Structures.** A deck, parapets, piers and abutments wherever a link lies over another road; walls where two roads
  at different heights leave no room for a slope. Nothing of a bridge or wall may stand on the pavement of a road below.
- **Paint.** The line beside an exit or entry lane is dashed from end to end.
- **Highway bridges added.** Seven places where a mapped road passes under and the route package had no bridge
  (`addedBridges`).
- **Left out**, with the reason in the build's log: median-side (HOV) ramps, turn lanes at level crossings, links
  steeper than 20 % at the drawn spacing, and links with no room over or under the drawn highway.
- **Past the finish** (`src/world/road-beyond.ts`): the highway goes on 480 m toward Canmore along its mapped line.
- **Wildlife overpasses** near Banff (km 882, 892, 920 and 929): the route's four covered stretches of divided road.
  A twin arch over both directions with earth and young trees on it (`src/world/highway-structures.ts`).

`tests/road-links*.test.ts`, `tests/road-link-clearance.test.ts` and `tests/mapped-ramp-drive.test.ts` hold these rules;
`TCR_RAMP_RANGE=from-to` drives every link of a stretch with the real car.

## Land away from the road

- **Heights**: 146 tiles of 257 x 257 heights every 97 m or so (`public/art/mountain-tiles`, 4.6 MB,
  `scripts/mountain-tiles.mjs`), from Terrain Tiles zoom 10. Ten published summits lie within 150 m below or 60 m above their real height.
- **Cover**: town, farm, wood, open, bare, wet, ice and water from OpenStreetMap, one class a sample.
- **Look** (`src/render/land-shader.ts`): worked out pixel by pixel from height, slope, sun side, climate, cover and
  one 256 px noise texture. Forest to the tree line of the region, rock where it is too steep, scree and alpine
  turf above, glaciers, lakes that mirror the sky. No picture is stretched over a slope and nothing repeats within 4 km.
- **Trees** (`src/render/hill-forest.ts`): cards from 140 m from the pavement outwards, placed by the same rule as the
  shader's forest. From High on, rows of trees also stand on the slopes beyond 830 m.
- **Join**: the near ground gives way to this land between about 62 and 122 m from the pavement, along a ragged edge.
- **Climate and seasons**: `src/world/climate.ts` (coast, dry interior, wet interior, Rockies, by longitude and
  latitude), `src/world/snow-line.ts` (one snow line for everything, by season) and `src/world/land-cover.ts` (tree lines).
- **Cost**: squares of a quadtree in four step sizes with skirts; the far step follows the render distance and level.

### Burnaby Lake Overpass (km 33.65)

The OSM path named Burnaby Lake Overpass is styled as the actual 2026 crossing,
rather than the default narrow concrete footbridge. The [City of Burnaby opening announcement](https://www.burnaby.ca/our-city/news/2026-04-27/burnaby-lake-overpass-officially-opens-providing-safe-new-crossing-over)
confirms a 72 m clear span, 5.7 m highway clearance, and weathering steel. [EXP's
engineering project description](https://www.exp.com/experience/burnaby-lake-overpass/)
identifies a 5 m width and two intersecting parabolic arches spanning 62 m.
[KWH's construction description](https://www.kwhconstructors.com/burnaby-pedestrian-bridge)
confirms the suspended deck and steel cable network. The existing OSM plan is
retained, the path widened to 5 m, no generic intermediate piers are added, and
the two arch intersections, central cross-braces and cable network form one solid streamed weathering-steel mesh. Open galvanised rails replace the opaque concrete parapets on the span. The arch rise,
cross-sections, cable spacing and connection details are illustrative estimates,
not surveyed fabrication dimensions. The mapped path and graded deck elevations
are still game approximations; this does not assert an exact 72 m deck geometry.
At the inspected Highway 1 panorama, the latest available September 2025 imagery
predates installation; no Google imagery or derived geometry is used.
