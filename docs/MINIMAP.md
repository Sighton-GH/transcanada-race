# Corner map and "Entering" signs

## The land from above

Both maps lie on a picture of the land, painted from what the game already ships; nothing comes from a satellite service.

| How close | What it is painted from |
| --- | --- |
| The whole road, and squares of 53 by 56 km (434 and 217 m a pixel) | Ready pictures, `public/map/land-*.webp` (106 files, about 720 KiB; the whole road is 170 KiB) |
| 108 and 54 m a pixel | The mountain tiles: heights every 97 m and OpenStreetMap cover, 32 km either side of the road; the coarse far land beyond them |
| 27 m to 1.7 m a pixel | The land cells beside the road over that: fields, lots, streets, water and, from 7 m, roofs |

- `src/ui/satellite-paint.ts` paints, in a worker of its own (`src/app/satellite.worker.ts`). `src/ui/satellite-map.ts` asks for two squares at a time, draws what it
  has and shows the coarser land until the sharper one is there, so no picture of the game waits for it. The far land ends in the maps' own dark ground.
- The Freeplay map keeps 96 squares in memory (24 MiB) and lets go of all of them when it closes; the corner map keeps 24.
- The corner map draws land, borders and roads into a canvas of its own, and only turns and moves that one. It is painted anew when the car has gone some 800 m, the zoom
  changed or sharper land arrived (at most every 0.4 s).
- `npm run land:build` paints the ready pictures again (needed when the mountain tiles or the far land change), `npm run land:check` compares; the tests run the check.
- It is always summer on the map.

## Freeplay highway map

In Pause, choose **Go to a place on the map**. Click or tap to snap the pin to the nearest highway point. Drag to pan, scroll or pinch to zoom, press twice to go close, or use **+**, **−** and **0** on the keyboard and the shoulder buttons or triggers of a controller. It goes from the whole road to about 160 m round the pin. **Close up** goes to the pin, **Whole road** back. The slider starts at the car's location. Use arrow keys or the controller's D-pad to step by a kilometre (100 m once the map shows less than 25 km to either side, 20 m below 2.5 km), or choose a named stop. **Drive from here** saves a new checkpoint. The car stops clear of incidents where possible and leaves at least 2 km to drive to Banff. You can jump again after arriving, unless the car is totalled. Race keeps the corner map for navigation only.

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
  Administrative Areas of BC* and the City of Calgary, outlined and named (and filled until the land from above is there). The one
  the car is in is named at the top left of the map.
- **Communities.** National Road Network place names on the highway (Yale, Boston Bar,
  Savona, Field…) and the stage checkpoints with BC Geographical Names positions.
- **The race road** of the current stage: the part already driven dimmed, the rest bright,
  and a chequered marker at the finish.
- **Cars.** The player as an arrow along its heading, rivals as dots in their colours, police
  as flashing blue and red dots.
- A north pointer, a scale bar in round distances and the zoom name.

Click the map, tap it on a touch screen, or press **M** (unless M is bound to a driving action)
to change the zoom; the choice is kept in local storage:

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

- Roads outside the 21 BC towns are only the Trans-Canada Highway network.
- Checked in unit tests and in canvas renders of the real drawing code
  (`@napi-rs/canvas`); not yet in a browser drive.
