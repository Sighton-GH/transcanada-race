# Highway structures

Structures over and around Highway 1 that the route package does not carry, built at
runtime per streamed tile by `src/world/highway-structures.ts`.

## Data

- **BC Ministry of Transportation and Transit road structure inventory**
  (`WHSE_IMAGERY_AND_BASE_MAPS.MOT_ROAD_STRUCTURE_SP`, openmaps.gov.bc.ca WFS), Open
  Government Licence - British Columbia. `npm run structures:fetch` keeps every record
  within 120 m of the Horseshoe Bay to Hope route in
  `assets/geodata/bc-mot-road-structures-hope-source.geojson.gz` (940 records, fetched
  21 December 2026). `npm run structures:build` writes
  `src/world/generated/hope-highway-1-structures.ts`; `structures:check` and
  `tests/highway-structures.test.ts` fail when it is out of date.
- The inventory draws each structure on every road it touches. A bridge over Highway 1 has
  `Over` records along the highway's lines (where it crosses and how wide it is along the
  highway) and `All Lanes` records along the road it carries (its line, skew and length).
  `All Lanes` records along the route are the highway's own bridges and are not used;
  creek, river and canal names are left out; toll gantries are left out.
- 96 decks: roads, footbridges (`PED`), railways and SkyTrain. 77 have a record across the
  highway (status `checked`); the rest are square to the route at the width of their
  along-route records (`modelled`). The Southern Railway bridge near Langley (structure
  01578, the route package's 49 m "tunnel" at km 64.65) has no record across the highway;
  its skew (137 degrees) is modelled from aerial imagery and its width from a single-track
  railway deck.
- Decks within 260 m of a modelled interchange crossroad (`tools/corridor/hope-highway-1.json`)
  are left to the interchange.
- **Cassiar Tunnel**: the inventory's `CASSIAR TUN` (726 m) matches the route's tunnel
  stations (km 25.12 to 25.84). Wikipedia: twin tunnels, 730 m, opened 12 January 1992,
  5.2 m clearance, south portal under Adanac Street, north portal under Triumph Street.
- **Port Mann Bridge** (2012): 470 m cable-stayed main span between two towers about 75 m
  above the deck, 288 stay cables, about 850 m between the ends of the cables (Wikipedia).
  Seen from the deck (Street View, May 2025): one pylon in the median with the cables
  fanning down to it. Tower positions are modelled: centred on the water crossing's clear
  span in the corridor file.
- **Ironworkers Memorial Second Narrows Crossing**: steel cantilever truss, 335 m main span,
  1,292 m long (Wikipedia). Seen from the deck (Street View, December 2009): the truss is
  under the deck, with a steel railing on the outside. Truss depths (7 m on the approaches,
  34 m over the main piers, 9 m at mid-span) are modelled.

Google Maps satellite and Street View were looked at as a visual reference only (structure
types, portal shape, where the towers and trusses are). No geometry was traced from them.

## What is built

- **Overpasses**: a deck slab, parapets with a steel top rail (a fence on footbridges and
  SkyTrain), pier caps and columns on the median and beyond each carriageway when the span
  is long, abutments, and approaches that fall at 5 % to the ground with earth fills.
  Clearance is 5.3 m over the highest highway pavement under the deck (BC's minimum is
  5.0 m). Skewed decks are built in sheared coordinates, so their ends, abutments and piers
  run parallel to the highway as built. The ground under and beside them is
  part of the tile's one closed ground surface (`src/world/corridor-ground.ts`): kept clear of
  the deck between the abutments, raised to the approaches behind them, and held there by
  return walls. Rail decks carry ballast and rails; SkyTrain decks two plinths with rails.
- **Cassiar Tunnel**: a twin box over both carriageways (the other direction now continues
  through the tunnel), a centre wall on the median, flat ceilings 5.8 m over the pavement,
  a 0.9 m roof slab with earth on top (that same ground surface, raised to
  `twinTunnelCover`) falling to the ground beside it, a portal wall with an
  arched opening over each bore at both ends, and wing walls along the open approach cut.
- **Port Mann**: two towers in the median, tapering, through the deck, and 288 stay cables
  in two planes beside each tower.
- **Second Narrows**: two Warren deck trusses under the outer deck edges, 15 m panels,
  deepening over the main piers.

- **The wall beside a ramp** runs on to the first row of the bridge's own side wall (`tests/wall-and-river.test.ts`, km 0.80).
- **Walls, rails and sheds** close to the road: retaining walls have a footing and a joint every 5 m, and a catch fence
  where they hold back more than 4 m; steel mesh hangs on the cuts above them; median rails and ropes end at a post and are
  closed at the end; snow sheds have a parapet, a gutter and footed columns. Cast concrete shows its seams and runs of rain
  (`src/render/land-concrete.ts`), which fade out before they would be finer than a pixel.

Concrete avalanche dams and snow fences by the warning signs were tried and left out: they stood as bare slabs among the
trees, and nothing in the inventory says that they are there.

The deck tops are concrete, not road surface, so the highway's paint is not draped onto them.
Trees keep off decks, fills, the tunnel and the towers (`nearHighwayStructure`).

## Interchanges from the National Road Network (22 December 2026)

`scripts/nrn-interchanges.mjs` (`npm run interchanges:propose -- --nrn <file> [--write]`) proposes
interchanges for `tools/corridor/hope-highway-1.json`. It reads NRN BC 14.0 road segments near
Highway 1 (Statistics Canada, Open Government Licence - Canada; the extract used was
`nrn-bc-14-roads-near-hwy1-800m.geojson.gz`, 45,276 segments within 800 m of Highway 1 in BC, kept
outside the repository) and the road overpasses of the BC MoTI inventory above:

- Each chain of NRN `Ramp` segments with one end on Highway 1 and one on another road is a ramp.
  Its side of the route gives the carriageway, the order of its highway end and the crossroad
  gives exit or entry, and the highway end is the gore.
- A ramp belongs to the road overpass within 380 m of its crossroad end. Twin decks and ramp
  flyovers are merged or skipped; the overpass with the most ramps names the interchange.
- Gores closer than 230 m to the crossroad are moved out to 230 m (the ramp geometry needs it).
- Each proposal is checked with the corridor rules; ramps that break them are dropped, and an
  interchange is dropped when the crossroad itself does.

14 interchanges were added to the 9 modelled ones (exits 7, 18, 29A, 32, 33, 37, 40A, 50, 53, 57,
58, 87, 118, 119A). All are `modelled`: the ramps are drawn as the game's diamond ramps beside the
highway, with a perpendicular crossroad bridge in place of the inventory deck there.
- **Wildlife overpasses** (Banff National Park, km 882, 892, 920 and 929 of the race road): the same twin box over
  both directions, found from the route's covered stretches of divided road, with earth and young trees on top.
- **Mapped crossroads and ramps** bring their own bridges (MAPPED-ROADS-AND-LAND.md); an inventory deck within 70 m
  of a mapped crossing is left to it.
- **Bridge decks** are paved to their parapets, and a barrier that begins or ends in the open slopes to the ground
  over 4 m and turns away from the road.
