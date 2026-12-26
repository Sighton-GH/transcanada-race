# Corner map and "Entering" signs

The HUD's corner map (`src/ui/minimap.ts`) is a canvas drawn up to 30 times a second. It shows:

- **Roads.** The Trans-Canada Highway network and its ramps (Statistics Canada National Road
  Network), and the streets of the 21 BC towns on Highway 1 that the repository already
  extracts (`assets/geodata/town-polygon-bc-*`), and of the 18 Manitoba municipalities the
  Trans-Canada passes, Winnipeg among them (`town-polygon-mb-*`): freeways, highways, ramps,
  arterials and collectors everywhere in those towns, local streets within 3 km of a race stage.
- **Municipalities.** Official boundaries from *Municipalities – Legally Defined
  Administrative Areas of BC*, the City of Calgary and Manitoba's municipal boundaries, filled,
  outlined and named. The one
  the car is in is shaded lighter and named at the top left of the map.
- **Communities.** National Road Network place names on the highway (Yale, Boston Bar,
  Savona, Field…) and the stage checkpoints with BC Geographical Names positions. East of
  Banff the names come from the Canadian Geographical Names Database: the ones the road network
  still uses beside the highway, the checkpoints, and other communities prominent enough for a
  regional map. Cities are named as prominently as those with a boundary. Former towns, which
  the database also lists, are left out.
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
| STAGE | North-up, the whole race road across the country, from an outline file of its own: the Trans-Canada's branches and the larger cities. |

## Regions

One file for the whole country would be large to load and slow to search, so the map is cut into
regions along the route, each in its own file (`regions` in the configuration). A region is used
from the one before it up to its eastern longitude `to`, and its file reaches at least 25 km
further each way, so nothing ends inside a view. `MapRegions` (`src/ui/minimap-regions.ts`) keeps
the region the car is in, fetches the next one about 60 km before the car reaches it, and lets a
region go about 120 km behind. Until a late file arrives, the map goes on with the last one; a file
that failed is asked for again after 30 s. The builder refuses a boundary that the road crosses more
than once, a file over 2 MiB and a road too near a region's edge.

| Region | Used to | File |
| --- | --- | --- |
| Horseshoe Bay to Banff | 115.3° W | 944 KiB |
| Alberta | 110.0° W | 38 KiB |
| Saskatchewan | 101.4° W | 25 KiB |
| Manitoba | 95.15° W | 731 KiB |
| Ontario to Geraldton | 87.7° W | 39 KiB |
| Ontario by Hearst and Cochrane | 80.62° W | 26 KiB |
| Ontario by North Bay and Ottawa | 74.4° W | 96 KiB |
| Quebec | 68.48° W | 182 KiB |
| New Brunswick and Prince Edward Island | the end | 41 KiB |
| Outline of the whole route (STAGE view) | | 19 KiB |

Each region has its own plane, so distances stay true at the car. The race road is drawn from
points about 240 m apart, cut into pieces of which only those in view are drawn, and in the STAGE
view from about 2,000 points; a frame costs the same at any kilometre.

The map is drawn to true north. `draw()` takes the car's compass bearing: the race's shared frame
turns against true north (by some 40 degrees at the eastern end), so the caller subtracts it
(`trueNorthRad`, src/world/race-vertical.ts).

Before the map data has loaded (or if it fails to load) the map still draws the race road,
the cars and the scale. That hid a mistake until 25 December 2026: the loader took files under
`/world/` only and refused every map file, so the game showed no towns, streets, names or
"Entering" signs anywhere. `tests/minimap-regions.test.ts` now loads each file through the page's
own loader.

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
are named on the map but get no sign. Beyond British Columbia there are boundaries for the City of
Calgary and all of Manitoba (Virden, Portage la Prairie, Headingley, Winnipeg, Springfield, Taché
and the rural municipalities between them); the towns of the other provinces need theirs added to
get signs.

## Data

`tools/minimap/highway-1-map.json` configures the build; `npm run map:build` writes
`public/map/<region>-<sha256 prefix>.json` and `src/ui/generated/highway-1-map.ts`, which names
the files with their SHA-256 and byte counts. The game checks the hash of each file it fetches
(`loadMinimapData`). `npm run map:check` (run by the tests) fails when any file is stale. The names
east of Banff are in `tools/minimap/canada-places.json`, everything the names database lists within
4 km of the road. Lines are simplified with
Douglas–Peucker (5 m for highways and arterials, 7 m for streets, 10 m for boundaries) and
stored as delta-coded 1e-5° integers. The first region's file is the one made when the race ended
at Banff, byte for byte.

Sources and licences are listed in the generated module's `attribution` and in the Credits
dialog: National Road Network (Open Government Licence – Canada), BC municipal boundaries
(Open Government Licence – British Columbia), City of Calgary boundary (Open Government
Licence – City of Calgary), Manitoba municipal boundaries (OpenMB Information and Data Use
License), BC Geographical Names and the Canadian Geographical Names Database (Open Government
Licence – Canada).

## Not yet

- **No water or coastline.** No usable source could be reached from the session that built
  this: Overpass and the Natural Earth host are not reachable there, and the OpenStreetMap
  land and lake files on npm (`@geo-maps`) are snapped to a grid of about 400 m, which drew
  lakes as triangles. A water layer can be added from an OpenStreetMap fetch the way
  `npm run osm:fetch` works for the roadside.
- Roads outside the 21 BC towns and Manitoba's 18 municipalities are only the Trans-Canada
  Highway network: Calgary, Regina, Ottawa, Montréal and Moncton show the highways, not streets.
- Checked in unit tests and in renders of the real drawing code (a headless browser drew 32
  views from Burnaby to Borden-Carleton); not yet in a drive.
