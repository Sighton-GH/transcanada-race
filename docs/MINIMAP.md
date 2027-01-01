# Corner map and "Entering" signs

## Freeplay highway map

In Pause, choose **Go to a place on the map**. Click or tap to snap the pin to the nearest highway point. Drag to pan, scroll or pinch to zoom, and choose **Whole road** to reset the view. The slider starts at the car's location. Use arrow keys or the controller's D-pad to step by a kilometre, or choose a named stop. **Drive from here** saves a new checkpoint. The car stops clear of incidents where possible and leaves at least 2 km to drive to Banff. You can jump again after arriving, unless the car is totalled. Race keeps the corner map for navigation only.

## Corner map

The HUD's corner map (`src/ui/minimap.ts`) is a canvas drawn up to 30 times a second. It shows:

- **Roads.** The Trans-Canada Highway network and its ramps (Statistics Canada National Road
  Network), and the streets of the 21 BC towns on Highway 1 that the repository already
  extracts (`assets/geodata/town-polygon-bc-*`): freeways, highways, ramps, arterials and
  collectors everywhere in those towns, local streets within 3 km of a race stage.
- **Water.** The lakes, rivers and reservoirs beside the corridor from the OpenStreetMap extract the
  roadside pipeline already saves (`assets/geodata/osm-roadside/<leg>/raw`, the same files
  `scripts/osm/build-roadside.mjs` reads), as closed rings simplified to 10 m and drawn under the
  roads in one blue. Big lakes arrive as multipolygons, so the build stitches their outer member
  ways into rings; the Fraser runs the length of the canyon as one long ring and Shuswap Lake as
  a multi-armed one. OpenStreetMap contributors, ODbL 1.0, credited with the rest in the asset.
- **Municipalities.** Official boundaries from *Municipalities – Legally Defined
  Administrative Areas of BC* and the City of Calgary, filled, outlined and named. The one
  the car is in is shaded lighter and named at the top left of the map.
- **Communities.** National Road Network place names on the highway (Yale, Boston Bar,
  Savona, Field…) and the stage checkpoints with BC Geographical Names positions.
- **The race road** of the current stage: the part already driven dimmed, the rest bright,
  and a chequered marker at the finish.
- **Cars.** The player as an arrow along its heading, rivals as dots in their colours, police
  as flashing blue and red dots.
- A north pointer, a scale bar in round distances and the zoom name.

Click the map or press **M** (unless M is bound to a driving action) to change the zoom; the
choice is kept in local storage:

| Zoom | View |
| --- | --- |
| NEAR | Heading-up around the car, 1.4 km to the edge when stopped, zooming out with speed to 4.5 km. Local streets shown. |
| AREA | North-up, 12.5 km to the edge. Arterials and up. |
| STAGE | North-up, the whole stage road. Highways only, larger towns named. |

Before the map data has loaded (or if it fails to load) the map still draws the race road,
the cars and the scale.

## Entering a municipality

When the car crosses into a municipality's official boundary, a green road-sign panel shows
"ENTERING", the name and the kind (CITY, DISTRICT, TOWNSHIP, VILLAGE…) for about four
seconds (`PlaceTracker` in `src/ui/minimap-data.ts`, `GameUI.placeSign`). To keep it to
real entries:

- the car must stay inside the new municipality for 1 s of race time;
- the place at the start of a drive, after a restored checkpoint or any jump over 2 km is
  only noted, not announced;
- a name is not announced twice in a row (the City and District of North Vancouver
  interleave along the Upper Levels Highway), nor again within 120 s.

From Horseshoe Bay to Hope the signs are: North Vancouver, Vancouver, Burnaby, Coquitlam,
Surrey, Langley (Township), Abbotsford, Chilliwack, Hope (`tests/minimap-data.test.ts`).
Unincorporated communities (Yale, Boston Bar…) have no legal boundary in this data, so they
are named on the map but get no sign. Alberta has only the City of Calgary boundary so far;
Banff, Canmore and the others need their boundaries added to get signs.

## Data

`tools/minimap/highway-1-map.json` configures the build; `npm run map:build` writes
`public/map/highway-1-map-<sha256 prefix>.json` (about 870 KiB, 290 KiB gzipped) and
`src/ui/generated/highway-1-map.ts`, which names the file with its SHA-256 and byte count.
The game fetches it once per page and checks the hash (`loadMinimapData`). `npm run
map:check` (run by the tests) fails when either file is stale. Lines are simplified with
Douglas–Peucker (5 m for highways and arterials, 7 m for streets, 10 m for boundaries) and
stored as delta-coded 1e-5° integers. The map covers 123.75° W to 113.7° W and 48.95° N to
51.95° N, Horseshoe Bay to Calgary, so later stages need no rebuild unless they leave it.

Sources and licences are listed in the generated module's `attribution` and in the Credits
dialog: National Road Network (Open Government Licence – Canada), BC municipal boundaries
(Open Government Licence – British Columbia), City of Calgary boundary (Open Government
Licence – City of Calgary), BC Geographical Names.

## Not yet

- **No water or coastline.** No usable source could be reached from the session that built
  this: Overpass and the Natural Earth host are not reachable there, and the OpenStreetMap
  land and lake files on npm (`@geo-maps`) are snapped to a grid of about 400 m, which drew
  lakes as triangles. A water layer can be added from an OpenStreetMap fetch the way
  `npm run osm:fetch` works for the roadside.
- Roads outside the 21 BC towns are only the Trans-Canada Highway network.
- Checked in unit tests and in canvas renders of the real drawing code
  (`@napi-rs/canvas`); not yet in a browser drive.
