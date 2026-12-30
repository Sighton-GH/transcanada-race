# Make a road from a map

A map goes in, a road that the game can drive comes out: ground, line, heights, bridges, junctions, towns, fields, signs and the far view. You need no programming for it. What a map looks like is in [MAP-FORMAT.md](MAP-FORMAT.md).

## Before you start

- Node 24, and `npm ci` once.
- Python with numpy, scipy, shapely and pyproj, for the water.
- Room on the disk: each map gets a second copy of the game beside this one, of about 600 MB, so that the live game's own files stay as they are.
- Keep your map outside the project. What is made from it goes into `node_modules/.cache/`, which git leaves out. Don't commit anything from the second copy.

## 1. Bring the map in

**Your own drawing, in metres.** Write a small table that says which file and which property means what, then:

```
npm run import-flat -- --input /path/to/data --table /path/to/table.json --out coast
```

**A real place.** You need its roads and houses from OpenStreetMap and its heights. `scripts/map-maker/colab.py` fetches both: paste it into Google Colab, give it a line and a width, and unpack what comes out. Then name the road by its number and give its two ends as longitude,latitude:

```
npm run import-osm -- --osm osm.json --dem heights.tif --ref 12 --from 1,2 --to 1.1,2.1 --licence "Copernicus DEM GLO-30, ESA" --out coast
```

Heights are read from GeoTIFF, `.hgt` and `.asc` in longitude and latitude. No other program is needed. Several files go in one list with commas. `--beside 8` sets how many kilometres beside the road get the finest heights. A road with two separate halves becomes one road in the middle.

What the importer did not understand is in `unknown.json`. Look at it once.

## 2. Check it

```
npm run map:check -- --map node_modules/.cache/maps/coast
```

It says what stops the build (STOP), what is left out, what is taken by default and what will be made, each with its place. Only a STOP has to be mended. Without a map or `--fixture` the same command checks the game's small map instead.

## 3. Make the road

```
npm run make:map -- --map node_modules/.cache/maps/coast
```

30 km take two to four minutes, half of it test drives. The last lines name a folder. Open `report.md` there first: it says whether the road passed, what is still wrong with its kilometre, and what was moved or left out and why. Every single finding is in `report.json`.

The road is driven by itself at 60, 100, 140 and 200 km/h in both directions, on the ground, ramps, bridges and houses that the game really builds. The map check looks for holes, steps, floating things and water that runs uphill. A road passes when it has no kind of fault that Highway 1 doesn't have, none larger and none more often than on its busiest stretch. Highway 1's own numbers are in `scripts/map-maker/highway-1-faults.json`.

To see it, start the game in the second copy that the command names. No menu of the live game shows the road.

## Options

| Option | What it does |
|---|---|
| `--fixture pass` | one of the small made-up maps instead of `--map`: pass, cliff, ridge, valley, town, plain, motorways, rail, seam, short, long, and two that must be refused: missing, loop |
| `--check` | builds twice, once with one worker and once with several, and compares every file |
| `--no-drive`, `--no-audit` | leaves out the test drives, or the drives and the map check |
| `--restart` | begins again instead of going on where it stopped |
| `--only`, `--from`, `--to` | some of the steps: check, ground, design, land, package, horizon, leg, audit, make-leg |
| `--only ground --all-heights` | holds every given height against the ground that was made |
| `--workers 4` | more workers for the far view |

`npm run map:compare` builds all the made-up maps and prints one table.

## If the road is too big

Count on 0.2 MB for each km of road, and about 3 MB for the far view of a short road. A shorter `build` interval in `map.json` helps most. Fewer houses far from the road help next.

## When Highway 1 changes

After a change to Highway 1 or to the map check, write its numbers again:

```
npm run audit:map
node scripts/make-map.mjs reference --audit audit-map.json --km 944
```
