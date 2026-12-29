# tcr-map/1: a map the road maker can read

How to make a road from such a map: [MAKING-A-MAP.md](MAKING-A-MAP.md). Real places and made-up ones use the same form. Where the road maker needs more, extend the form and write the change into this text.

One folder:

```
map.json            what the map is, where its files are, what to build
ground/NAME.json    a height grid: rows, cols, cell in m, north-west corner, unit, row order
ground/NAME.bin     its numbers, float32, little-endian (or .npy)
cover/NAME.json     the same for land cover, uint8, with the list of what each number means
roads.geojson       water.geojson    coast.geojson     cover.geojson    land-use.geojson
streets.geojson     buildings.geojson    railways.geojson    places.geojson    crossings.geojson
styles/NAME.json    how a region looks
```

## map.json

```json
{
  "schema": "tcr-map/1",
  "id": "fern-coast", "title": "Fern Coast", "made": "2026-12", "licences": ["Original"],
  "private": true,
  "seed": 1234,
  "frame": { "kind": "flat", "unit": "m", "axes": "east-north", "sunLatitude": null },
  "drives": "right",
  "heightsAbove": "sea",
  "ground": ["ground/coarse.json"],
  "cover": ["cover/coarse.json"],
  "layers": { "roads": "roads.geojson", "water": "water.geojson" },
  "styles": "styles/",
  "build": [{ "road": "r1", "fromM": 0, "toM": 30000 }],
  "choices": {}
}
```

- `frame.kind` is `flat` (metres east and north of any point) or `globe` (longitude and latitude in degrees).
- `drives` is `right`. Driving on the left is not built yet and stops the build.
- `private: true` means that nothing made from the map may be written inside the repository except in `node_modules/.cache/`, which git leaves out.
- `choices` holds what only the owner decides. An empty one is a line in the report and never stops the build.
- Several ground grids may lie over each other. The finer one wins where it has heights, with a blend at its edge.

## Layers

`null` or a missing field means "not known", which is not 0. "Made" means that the road maker works it out.

| Layer | Needed | May be there | If missing |
|---|---|---|---|
| roads (lines) | `id`, `class` (motorway, national, regional, scenic, local, track) | `name`, `ref`, `lanesEachWay`, `widthM`, `speedKmh`, `designSpeedKmh`, `oneway`, `heights` (one a point), `bridge`, `tunnel`, `layer` | all made, by class |
| streets (lines) | `kind` | `widthM`, `lanes`, `name`, `bridge`, `over`, `layer` | width by kind |
| crossings (points) | `kind`: over, under, level, river | `road`, `other`, `clearanceM` | made where two lines cross |
| water (lines) | `kind`: river, creek, canal | `widthM`, `flowM3s`, `levelM`, `name` | width from flow or 6 m, level from the ground, always falling |
| water (areas) | `kind`: river, lake, sea | `levelM` | made from a line and its width |
| coast (areas) | land, or sea | `tideM` | sea is where the ground is at 0 or lower and joined to the map's edge |
| cover (areas or grid) | `cover` | | grass, with a note |
| land-use (areas) | `use` | `crop`, `status` | from the cover |
| buildings (areas) | | `levels`, `use`, `name`, `age` | 2 levels, house |
| railways (lines) | | `mode`, `tracks`, `heights` | one track, height made |
| places (points or areas) | `name`, `kind` | `population` | no towns, no checkpoints but every 10 km |

Words for `cover`: sea, lake, river, beach, wetland, salt, rock, snow, alpine, scrub, grassland, savannah, dry-forest, broadleaf-forest, conifer-forest, rainforest, cloud-forest, plantation, farmland, built-up. An importer maps its own words onto these and lists each one that it does not know.

## Styles

One file for a region of the map, not for a stretch of road. Which region a piece of road is in follows from the region's outline (or a grid) and is worked out when the road is made.

```json
{
  "id": "green-coast", "outline": "styles/green-coast.geojson",
  "climate": { "temperatureC": {"spring": 0, "summer": 0, "autumn": 0, "winter": 0}, "rain": 0, "snowLineM": {}, "wind": [1, 7] },
  "plants": [{ "cover": "rainforest", "kinds": {"NAME": 0.4}, "heightM": [8, 35], "underneath": {"NAME": 0.5} }],
  "crops": {"NAME": 3}, "verge": {"NAME": 1},
  "buildings": [{ "use": "housing", "levels": [1, 3], "shapes": {"NAME": 1}, "walls": ["#d9d3c5"], "roofs": {"NAME": 1}, "age": [1950, 2020] }],
  "rock": "granite", "soil": "#7a5a3c", "water": { "river": {}, "sea": {} },
  "road": { "markings": "NAME", "barriers": "NAME", "lamps": "NAME", "poles": "NAME" },
  "signs": { "sheet": "NAME", "languages": ["en"], "units": "km" },
  "animals": {"NAME": 1}, "traffic": { "perKm": 3, "kinds": {} }
}
```

A field that is left out falls back to a neutral style that ships with the tool, and the report says so. Names that the game does not know are listed, with the one used in their place.

## The check

`npm run map:check -- --map FOLDER` reads everything, changes nothing and prints one line for each finding, the worst first, with place and number:

```
STOP     ground: no heights for 1 of 1,603 lanes: it leaves the grid by 327 m in the south. Cut it or supply more ground.
DEFAULT  roads r1: no speed. Taken from its class: motorway, 80 km/h.
DEFAULT  sun: no latitude. 15 degrees north until the owner says otherwise.
MADE     roads r1 km 11.49: a lane crosses and nothing says how. Will pass over it.
NOTE     roads r1 km 1.52: turns 117 degrees at 240 m radius straight after 1,516 m of straight road.
```

- STOP only for what makes a road impossible: no heights near it, a line that crosses itself with no bridge, coordinates that can't be metres, a broken file. Everything else goes on.
- It ends with a table: what the map gave, what was taken by default, what will be made. The same table is stored beside the built road.
- Exit code 1 only with a STOP. `--json` writes the same as data.

## Grids

Grid headers use west and north at the first sample centre, cell in metres, optional dy for row spacing, order north-first, optional nodata and legend keyed by byte value. Use file for an explicit relative binary path. Import geographic data with import-osm to project it first.

## Import table

The flat importer takes a JSON object with road (selected id), grids and layers. Each grid gives file (NumPy array), header (JSON), cell, west and north (names of header fields), optional corner (true to shift half a cell), and optional legend for cover. Each layer gives file, layer, optional shape filter, fields mapping output keys to source keys, set for constants and words for value translations. The importer reads row-major f4, f8, i2 and u1 arrays. The stored binary form is little-endian f4 for height or u1 for cover.

Optional standards override the class tables in scripts/map-maker/standards.json. A style may specify base for legacy vegetation, names by language are under feature properties.names, and frame.timezone accepts an IANA identifier. Imported geographic grids are projected by the importer itself. Choices include menu, traffic, lanes, signs, limits, sunLatitude and storage. The current writer always uses private cache storage.

For globe vectors, set frame.kind to globe and use longitude,latitude pairs. Supply frame.lon and frame.lat as the projection origin or use the midpoint of the road ends. Grids must already be in the corresponding azimuthal equidistant metric frame. A grid header can point to a NumPy array with file.

The flat table can set order to south-first to reverse an array, or nodata to identify voids. Heights of a real place have to be in longitude and latitude; anything else is refused with a message. OSM multipolygon members join by node id, including reversed members and interior rings. The directed routing modes honour simple via-node turn restrictions. Check unknown.json for omitted relations and unclosed outlines.
