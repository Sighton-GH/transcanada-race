# Companion files of the sections beyond Banff

What stands beside the road from Banff to Borden-Carleton (40 sections, km 944 to 5,845) is data
that is loaded with each section's package, not code in the main bundle. Everything in it is
**modelled**: planting and ground follow the ecoregions as generally mapped, not imagery, and no
field, rock or tree was traced. Mapped land use, water and buildings come from OpenStreetMap
(ODbL 1.0); all 40 sections have it.

## Files

| Hand-written, per section | Extends | Holds |
| --- | --- | --- |
| `tools/vegetation/hwy1-<id>.json` | `tools/vegetation/east-profiles.json` | Which planting stands on each side of each stretch, its region, water under bridges |
| `tools/scenery/hwy1-<id>.json` | `tools/scenery/east-ground.json` | Which ground zone each stretch has |
| `tools/osm/hwy1-<id>-roadside.json` | `tools/osm/east-roadside-base.json` | Only what differs from the shared query, sampling, building and class rules |
| `tools/fuel/hwy1-<id>-stations.json` | nothing | Fuel and charging stops with their evidence |

| Generated | Holds |
| --- | --- |
| `assets/geodata/hwy1-<id>/world/companions-<sha16>.json` | Schema `tcr-section-companions/1` (`src/world/section-registry.ts`): planting, ground, index of the land use. Named by the first 16 digits of its SHA-256. 12 to 36 KB. |
| `assets/geodata/hwy1-<id>/world/osm-roadside/hwy1-<id>-<sha16>.json` | Mapped water rows and building footprints, checked by size and hash like the older sections' |
| `assets/geodata/osm-roadside/hwy1-<id>/report.json` | Counts, sources, what was left out and why, and a hash of the inputs |
| `src/world/generated/hwy1-east-stations.ts` | The stops of all 40 sections, compact. The one part in the main bundle, because the race asks for every stop at the start. |

## Commands

```sh
npm run companions:build -- --all            # or section ids; writes only what is out of date
npm run companions:check                     # fails if a file is out of date with its inputs
npm run companions:check -- --full --strict  # also compiles the land use again, and fails while a finished download waits
npm run osm:fetch tools/osm/hwy1-<id>-roadside.json   # downloads a section (network, Overpass fair use)
node scripts/section-companions.mjs stations <id>     # fuel stations mapped beside a section
node scripts/section-companions.mjs stations <id> --adopt   # moves its stops to mapped stations near them
```

**After a build run `npm run race:bake`**: the race index names every companion file by its checksum
([RACE-ROUTE.md](RACE-ROUTE.md#loading)).

A section whose download is incomplete is built with its modelled planting and no buildings, and
the command says how far the download has come. Land use compiled earlier is kept when its raw
download is moved away. The script uses the older sections' compilers (`vegetation-stretches.mjs`,
`canyon-scenery.mjs`, `osm/build-roadside.mjs`, `fuel-stations.mjs`); their own output is unchanged.

## Rules

- **Planting** uses the 15 existing tree cards; a profile's label says what a card stands for
  (lodgepole pine for jack pine, Engelmann spruce for white and black spruce, ponderosa pine for
  white and red pine, bigleaf maple for sugar maple, ash and elm).
- **Closed forest** (Shield, Clay Belt, Temagami, Temiscouata, Acadian) has an edge row 4 to 16 m
  beyond the verge, a stand crowded toward the road, and two rows behind it that close the view
  sideways. That is 310 to 620 trees per kilometre and side. At High the 1,000 nearest trees are
  drawn, so about 1,000 per kilometre (both sides) fill 500 m of road each way; planting more would
  only shorten that. No section plants more than 1,250 per kilometre. Prairie, marsh and farmland
  stay open. Mapped grass inside a forest region is a `northern-clearing`, not a lawn.
- **Ground follows planting**: a zone covers kilometres and both sides, forest and fields change
  every few hundred metres. Within about 150 m of the road `underPlanting` picks the zone by the
  planting profile there (mapped land use included), so litter and moss lie under trees and hay on
  the clearings. A zone's `verge` is the rough cleared strip between the road and the trees.
- **Road cuts**: the game grades cuts at 1:2 (26.6 degrees). The Shield sections call a cut rock
  from 22 degrees (`roadCuts` in their own file), so they show granite; elsewhere it is 28.
- **Military land** (`landuse=military`) says nothing about what stands there: Petawawa and
  Gagetown are forest. It is not in the `built` class, and the stretch's planting stays.
- **Ground patches**: a zone may have `patches` (`fields` or `wild`). Field sizes are multiples of
  128 m because the ground mesh's largest cell is 128 m on a grid fixed to the section. Between two
  zones of such a section the ground changes over in whole patches, not face by face. A material
  name means the same material in every section, the older ones included.
- **Buildings** keep 10 m from the outer verge of both carriageways (measured across the package's
  `corridor.medianGaps`), and a streamed tile holds at most 360 with 3,200 corners. Where a city
  has more, the near, large and tall ones stay, and houses before garages. A building with more
  than a fifth of its outline in mapped water (boathouses, piers) is left out.
- **Stops** stand at least 1 km from a section's ends, 200 m before and 60 m after a bridge or
  tunnel, and never farther apart, joins included, than the shortest range of a car at full speed
  (about 90 km for the electric ones). So every stop has a charger. `--adopt` moves a stop to a
  usable mapped station within 6 km along the road unless the spacing would break; running it again
  changes nothing.

## At run time

Whoever loads a section calls `registerSection(routeId, { companions, ... })` on the page **and** in
the tile worker before its first tile is prepared. `sceneryFor`, `vegetationForRoute`,
`osmRoadsideFor` and `roadsideFor` look there after their own tables. `buildWorld` makes a
section's ground materials when its first tile is installed. A package driven on its own must be
registered before `buildWorld`.

## Pictures

```sh
TCR_SECTION_SNAPSHOTS="brooks-saskatchewan:30000,97000;kenora-dryden:60000" \
npx vitest run tests/section-snapshots.test.ts --silent=false
```

draws a section from the driver's eye, to the right and from above into
`artifacts/temp/section-snapshots`. They are flat software renders (corridor-snapshots.test.ts).

## Known limits

- Edges of fields along the road follow the ground mesh's triangles, so from above they are
  ragged by 8 to 16 m.
- Land use is sampled every 100 m; towns without mapped buildings show only their planting.
- Stops whose evidence names no OpenStreetMap object stand at a community, not at a known station.
  Those between Longlac and Hearst are placed only to keep the spacing.
