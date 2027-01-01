# The land beside the highway

D37, G13, G15, G16, G24, G29. Everything that can be seen from the road between the verge and the far hills, from Horseshoe Bay to Banff: farms, woods, towns, water, railways, power lines, trains, animals, and the weather and seasons over them.

What is **mapped** comes from OpenStreetMap (© OpenStreetMap contributors, ODbL 1.0). What is **modelled** is a rule of the game's own, listed below. Google Street View was looked at to learn what is missing and what things look like. Nothing was traced, measured or saved from it.

## Supplemental measured land cover

At Kicking Horse Canyon Phase 4, joined km 811, two post-construction Sentinel-2 acquisitions (21 and 26 August 2026) independently identify low-vegetation surface pixels on the hillward side. The separately attributed [source and offline checks](../tools/surroundings/phase4-sentinel/README.md) add conservative 10 m bare-ground observations only where the original mapped land is blank; mapped polygons retain precedence. Existing road geometry, grades and original OSM cells remain unchanged. The date and resolution do not certify a surveyed rock-cut outline. Contains modified Copernicus Sentinel data (2026).

## Where the pieces meet

`npm run road-links:build` fits the original land cells in `tools/surroundings/land-cells.json.gz`
to the compiled roads. Repeat builds start from this snapshot so that offsets never accumulate.
Water stays fixed. Side streets can run under the ends of paved roads. Narrow walking tracks
can close short dry gaps to a shifted street. The route test checks track ends against the
actual walkway geometry. At Horseshoe Bay, the ship, holding lanes, gates and parked traffic
are scenery. The light version groups the terminal in one batch. The playable start grid is
shared with the paint layout, and outbound traffic leaves the simulation at both route ends.

## How it is made

| Step | File |
| --- | --- |
| Take what lies near the route out of Geofabrik's British Columbia and Alberta extracts | `tools/surroundings/surround.py`, `tools/surroundings/roadside.py` (run by the owner in Colab) |
| Compile land cells of 4096 m, one JSON file each, 12 MB in all; a car needs at most nine at a time | `scripts/surroundings/build-surroundings.mjs` (`npm run surroundings:build -- --extract … --roadside …`) |
| Index of the cells with their SHA-256 sums, lamp and pole stretches, railway lines | `src/world/generated/land-cells.ts` |
| Paint the ground: fields, woods, lawns, lots, streets, ballast, water | `src/world/land-map.ts`, `land-seasons.ts`, painted in a worker, drawn by `src/render/land-ground.ts` |
| Place trees, crops, brush, farther buildings, lamps, poles, wires, fences, tracks and animals on a tile | `src/app/tile-land.ts`, `src/world/land-*.ts`, in the tile worker |
| Draw them | `src/render/land-cards.ts`, `land-things.ts`, `land-trains.ts`, `land-animals.ts` |

The extracts are not in the repository. SHA-256 of the two used: `4c3a481fd1a76bef8a456f68b7e19c4d849a01da32c1899a747bbf0b392cd40f` (land, 23 December 2026) and `fa8998c2fd533365b5900fd67e7417d31a3092fc131628d14cc5b543a876f7bf` (poles, lamps, fences). In `assets/geodata/surroundings/` they are found by `npm run make:leg` ([how](ADDING-ROADS.md)).

The painted ground adds no mesh and no draw call: a material plugin mixes it into the ground that is already there. So there is no second surface that could flicker against the first.

## What shows at each graphics level

| Level | Ground map | Woods, buildings, power lines | Crops and brush | Lamps, poles, cars, fences | Trains | Animals |
| --- | --- | --- | --- | --- | --- | --- |
| Minimum, Low | yes | no | no | no | no | no |
| Medium | yes | 2.6 km | 160 m | 420 m | 1.3 km | 300 m |
| High | yes | 5 km | 230 m | 650 m | 1.8 km | 420 m |
| Ultra | yes | 7.5 km | 300 m | 850 m | 2.2 km | 480 m |
| Extreme | yes | 10 km | 340 m | 1 km | 2.4 km | 520 m |

`src/render/land-reach.ts` holds these. They follow a render distance set by hand.

What is worked out with a tile goes by the level too (`groundTier`, sent to the tile worker). Rock cuts get 0, 460, 920, 1600, 2400 or 3200 more triangles per 100 m of highway from Minimum to Extreme (`src/world/ground-budget.ts`). Minimum also goes without driveways, curbs, back yards, field drains, ruts, hydrants and downpipes, and without the depth of windows and the seams of concrete, so it costs what it did before them. A tile keeps what it was made with until it is made again.

## Mapped

- **Land use and water.** About 29,000 areas within 1.5 km. Rivers and lakes lie 2 m below their banks and go through under bridges. The level of a river comes from its course. The same course counts for every piece of road, however high a coarse cliff stands into the river's outline. Under a high bridge the river is dug out like anywhere else, and where a brook comes over a cliff no sheet of water hangs down. The sea is not in the map: at the Second Narrows the game's own sheet of water stays. Of the 157 bridges of the highway, 133 cross something that the map shows: water, a railway, a street or a track. The other 24 are interchange decks and the wildlife crossings of Banff.
- **Streets** within 1.3 km (minor ones 1 km), **railways** 1.8 km, **buildings** beyond the first row 1 km (about 63,000), **power lines** 1.5 km.
- **Poles, lamps and fences** where the map has them: 12,347 poles and towers, 3,369 lamps, 865 fences and walls. West of Abbotsford the map has many. East of Hope it has few.

## Modelled, not mapped

- **Which crop grows on a field** the map does not name: by region (`REGION_CROPS`), after the farming regions of the Province: blueberries, corn, hay, raspberries and vegetables in the Fraser Valley; alfalfa and hay on irrigated benches from Lytton to Chase; hay, corn and orchards in the Shuswap. Large mapped blocks are divided into fields of about 200 by 400 m. Rows run along the longest side of a field and end at its edge, also round a hole in it. Drains lie along them in the Fraser Valley, wheeled sprinklers stand on their green circles in the dry country, and the colours follow the farm year: windrows, bloom, flooded beds, stubble (`src/world/field-layout.ts`, `forest-work.ts`).
- **Rock cuts and banks** within 60 m of the pavement (`src/world/close-ground.ts`, `rock-pieces.ts`). Steep ground gets smaller triangles, steps and benches; blocks stand out of it, many on bare rock, few in woods. Where the map has bare ground or rock, the ground map keeps a share of its own (`ROCKY_COVER`), and on a slope the drawing lets the cracked rock through there instead of a flat grey. Neither side splits the edge between two tiles, so no crack opens when they were made at different levels.
- **Worked forest.** Openings, stumps and burnt stems on part of the wooded land from the Shuswap east, and ruts on mapped forest tracks. Where they lie is inferred, never a claim about a real fire or a real cut.
- **Towns.** A driveway from a house to its street where the ground runs evenly, with nothing growing on it; curbs that drop at crossings, crosswalks, planted medians; a hydrant every 130 m, a bin or bus stop on main streets where the map gives none (`src/world/street-detail.ts`). The aisles of a parking lot get none of these.
- **Wooden poles.** Along streets with houses or farms, one every 42 m. Along the two-lane highway, where four or more buildings stand near each other, one every 48 m on their side (`HIGHWAY_POLES`). The side is a guess, apart from km 190.4 to 192.2 (left), 234.6 to 236.9, 309 to 311 and 313.4 to 316.9 (right), which were seen in Street View.
- **Where lines end.** The map leaves poles and whole ends out, so the game adds them by rule ([Power lines](#power-lines)): poles in long gaps, taller poles beside a road, guy wires, pipes down a pole.
- **Street lamps** at interchanges, on city highways and in towns, every 56 m, unless the map has lamps there (`HIGHWAY_LAMPS`).
- **Houses, sheds, bales and parked cars** where the map shows a built-up area without its buildings.
- **Trees on the banks** of the highway in the towns, and forest where the map leaves mountain land blank. They stand ten metres and more beyond the verge. Thin woods and steep slopes are drawn tree by tree, closed forest far off as pictures of several trees. None stands in water (`tests/land-rivers.test.ts`, six crossings).
- **Fences.** The 2.4 m game fence of Banff National Park, from the Alberta boundary (km 875) to the end, both sides. Four strands of wire along farms and chain link along towns, 5 m beyond the verge.
- **Trains.** They run on the mapped main lines, about 21 km apart on each, at 54 to 79 km/h. Their colours and timetable are the game's own and no railway's name or livery is used. Where a train is follows from the clock of the drive, so nothing is saved.
- **Animals.** Which live where: deer and coyotes everywhere, bighorn sheep in the Thompson canyon and Banff, elk from Golden east, bears and goats in the Selkirks and Rockies, cattle and horses on pasture, geese on the valley's fields. In wooded country they stand at the edge of the trees, where the road sees them, and in Banff behind the game fence. Mountain goats keep to steep ground. They run from a car that comes near. They are never on the road, and cannot be hit.

## Power lines

`src/world/line-plan.ts` plans, `src/world/land-wires.ts` builds. No wire ends in the air, on any section, also one that is added later:

- **The plan** says which pole follows on which. It uses the land cells, the streets and the whole route's own line, never a tile's ground, so two tiles plan the same poles under the same names. The compiler cuts the map's lines 24 m past the edge of a land cell; the plan joins them again. Lines along streets go on from street to street, and one that stops beside another line's pole hangs on it.
- **A span** hangs between two poles that stand. Where a line crosses from tile to tile, the tile that is prepared second builds the whole span, because only then are both heights known. `LineBook` keeps what each prepared tile stands and hangs.
- **In the way.** Over a road and its ramps wires hang at least 5 m high, over the ground 4.4 m. For that the poles grow, by at most 7 m, or one more stands between them. Where neither helps (a high deck, a wide junction) the wires go down a pipe on each side and under the ground.
- **At the end** a wooden pole has a guy wire with a yellow guard, or a pipe where the ground behind it is a road, water or a building. A line on pylons ends on a pylon.
- **Near and far.** The poles of a tile and their wires are drawn as one part each, and the wires fade out in the shader before the first pole that holds them does.
- **Knocked over.** A wire keeps its length and follows the poles that hold it, on both sides and into the next tile (`hangWires` in `src/world/roadside-damage.ts`).

**The check.** `tests/line-ends.test.ts` takes the sections from the route's own list and follows every wire from end to end, on a made-up ground in about a minute, and on the real tiles where sections meet. It also counts the poles that stand against those planned, beside the highway apart, so that a line that is left out is found too. `TCR_WIRES=0:959000` looks at the real tiles of the whole route. Run it after any new land data or section.

## What stops a car

What looks solid is solid, at every graphics level alike, as far as a car can get from the road (`src/app/map-edge.ts`, `CAR_REACH_M`):

- every tree of 3 m and more: the planted ones ([ROADSIDE-VEGETATION.md](ROADSIDE-VEGETATION.md)), the whole forest behind them, lone trees, and the trees that a picture of several stands for;
- every building and shed, silos, tanks, water towers, chimneys and masts, down to the ground on a slope;
- hydrants, bins, bus stops, stop signs and signals, back-yard sheds, stumps, and the blocks of rock in a cut;
- lamps, the legs of pylons, the girders and piers of railway bridges, the street bridges over rivers with their decks and parapets (`src/world/land-bridges.ts`), the trees of an orchard, parked cars, bales, board fences, noise walls and retaining walls.

A wooden pole stops a slow car and breaks from about 50 km/h, as a lamp does; its wires go down with it. These give way on purpose: wire, chain-link and rail fences, hedges, crops, sagebrush, trees under 3 m, animals and trains. Nothing solid stands on pavement: whatever has a foot asks for free ground first (`src/world/clear-of-pavement.ts`).

**How it works.** The tile worker makes the numbers with the tile (`src/world/solid-land.ts`): the shape of each thing, and an index of 24 m squares. The page builds nothing when a tile arrives. `LandSolidField` (`src/app/land-solids.ts`) keeps a pool of cylinders and boxes switched on within 45 m of the player and 14 m of any other vehicle within 180 m, and looks again every 8 m or tenth of a second. They are in the trees' collision group, which the wheels' rays skip: something to hit, never ground to stand on. A vehicle that already stands in something, as in a save from before, can drive out of it.

**What is solid is seen.** Near the camera a picture of trees folds away and the trees it stands for rise in its place (`src/render/look/close-trees.ts`, 58 to 95 m off by level). Minimum and Low draw buildings and walls within 150 m too.

**The check.** `tests/solid-route.test.ts` looks at tiles as they are drawn, not at the lists the solids are made from: every tree and every large wall within a car's reach must stop it, and nothing solid may stand on pavement. Every run looks at four places. `TCR_SOLID_ROUTE=0:959000` looks at the whole route.

## Seasons

The ground map is painted for the season (`src/world/land-seasons.ts`). A change of scenery during a drive repaints it square by square.

- **Spring:** green pasture and bunchgrass, bare soil where corn is sown in May, blossom in orchards, flowers in the grass (balsamroot in the dry country, dandelions, daisies and lupins elsewhere).
- **Autumn:** crimson blueberry fields, corn stubble with some corn still standing, gold woods and vineyards, red cranberry bogs.
- **Winter:** bare broadleaf trees, brown grass inland, green on the coast. Snow lies above the shared snow line (`src/world/snow-line.ts`): about 850 m on the coast, 620 m around Kamloops, 330 m from the Shuswap to Rogers Pass and 500 m in the Rockies. The road itself is ploughed.

## Weather by region

New drives use `src/race/regional-weather.ts`. Rain, snow, fog and temperature follow from the region: the coast has rain about half of the time in autumn and winter, the country from Lytton to Kamloops about a fifth of that amount, and it snows in Rogers Pass and Banff in winter. The numbers are rounded from Environment and Climate Change Canada's published climate normals as generally known, not read from its files. Drives and saves from before have no `weatherModel` and keep the old weather exactly.

## Other parts of the game that meet it

- `TREES_BY_LOOK_M` (`src/world/land-scatter.ts`) is how far out another planter fills the woods with its own trees. 0 now. With the forest of the ultra realistic look joined it is that forest's outer edge.
- `standsOnLand` and `woodedAt` (`src/app/tile-land.ts`) say where a tree may stand and where woods belong, for any planter.

## Limits

- The map is thinner in the mountains: a farm or shed that nobody has drawn is missing.
- Trees near the camera keep their leaves in winter until the new tree models are joined.
- Roads that cross the highway, ramps and signs belong to `src/world/interchanges.ts` and `highway-structures.ts`.
- Animals and trains do not collide with cars.
