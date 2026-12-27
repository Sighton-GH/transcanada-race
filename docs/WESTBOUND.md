# A westbound road of its own, Vancouver to Banff

G02 and G03. The race still measures progress along the eastbound line.
One station can have two positions, two widths, two tangents and two
road heights. The westbound sample faces increasing station, so a vehicle
heading west faces its tangent plus π. No race checkpoint, joined section
offset, save field or replay timestamp moves.

It began as a pilot at km 882–935. It now covers nearly every divided
kilometre that OpenStreetMap draws as two one-way roads: 24 stretches,
394 km of the 405 km where the game's road is divided.

## Where the road is still mirrored

Nothing is invented where the map has no second road, so these keep the
mirrored carriageway:

- km 0–2 at Horseshoe Bay (the start keeps its checked geometry) and past
  km 169.6 at Hope (the race leaves on the exit to Water Avenue)
- 1.6 km of the divided stretch before Kamloops, where the map is broken up
- divided stretches shorter than 500 m, and the first 100 m where a two-way
  road opens into a divided one

## How to reproduce it

After rebuilding the eastbound line and lane survey, use Node 24 or later.

```sh
node scripts/hwy1/westbound.mjs
node scripts/hwy1/westbound.mjs --check
npm run road-links:build
npx vitest run tests/westbound.test.ts tests/traffic-westbound.test.ts
```

The first command uses the checked-in packages of all seven legs and the
[mapped roads extract](DATA-PROVENANCE.md) at
`tools/road-links/highway-1-roads.json.gz` (© OpenStreetMap contributors,
[ODbL 1.0](https://www.openstreetmap.org/copyright)). No network is needed.
It writes `src/world/generated/westbound.ts`: per stretch, packed columns
(`src/world/packed-rows.ts`) of centre separation in cm, height difference
in cm, mapped structure (0 ordinary, 1 bridge, 2 tunnel) and eastbound width
in cm, one a cut. The limits of bridges and tunnels are found to the metre.
Rebuild links after it, because their joins depend on the outside verge and
road level, and then the mapped land (`scripts/surroundings/fit-land.mjs build`).

## What the numbers mean

* Every 10 m, intersect the normal to the eased eastbound road with both
  directions of one-way Highway 1. Use the nearest reverse segment on the
  left with a compatible bearing, up to 200 m away. A hole of at most 100 m
  in the map is bridged on a straight line; a longer one, or a jump to
  another line, ends the stretch. Smooth the separation with a 15 m Gaussian.
  The two centres reach 186 m apart near km 146 and 146 m at km 928.13. At
  close approaches, reserve room for both paved shoulders and a barrier. Ease
  back to the mirrored section over 200 m inside each end.
* Heights are modelled: no open source gives deck levels. From Vancouver to
  Hope the package was surveyed along the westbound road, so that road keeps
  the package's own profile. Elsewhere, where the two roads are over 60 m
  apart, the package's 30 m ground gives the difference; closer together, the
  smaller of that ground's difference and the map extract's, and none where
  the two disagree on which side is higher. Smooth over 65 m, limit it by the
  median's width (20 m at most) and its change to 2 cm per metre. Meet the
  common level at covered crossings, then round the vertical curves over 25 m.
  The result is −20 to +4.5 m, added to the eastbound road datum.
  Convert to the active local frame and apply 2% crossfall away from the
  median. This retains the driven profile's underlying grades, including
  steep terrain near the eastern end. The differential limit applies only
  to the change between roads.
* `westboundProfile` gives the cross section, `westboundAt` the centre
  position before vehicle surface rise. Callers can use either section
  or joined stations. Ground caps under the two pavements keep the slope
  across the median from rising through the lower road. The grass swale,
  barrier choice, verge, pavement and paint use the same cut. Pavement
  tessellation still uses the eastbound station rows. The mapped structure
  flag belongs to the westbound line. The companion structure renderer
  still draws paired decks and covers on the eastbound span schedule: 12 of
  the 102 mapped westbound bridges begin or end elsewhere, one (km 38.19) has
  no eastbound partner and is drawn on fill, and the short eastbound bridge at
  km 137.46 has a westbound deck the map does not show.
* From 36 m between the inside verges the two directions are two roads: each
  has its own banks and verges, and the land between them is left alone.
  Twin decks more than 8 m apart have an abutment each.
* The median's width is the map's. What stands in it comes from the corridor
  file from Vancouver to Hope (cable, grass or concrete; a listed concrete
  barrier is drawn up to a 12 m median). Elsewhere it is grass from 2.2 m.

## What is left

1. Give the structure renderer the westbound road's own bridge and portal
   limits, from `mappedPilotSpan`.
2. Fit both vertical profiles to surveyed deck levels, once an open source
   has them.
3. Store the second road in its own arc length on hairpins. No divided
   stretch needs it today: every normal cuts both lines once.

## Directional crossing data

`mappedPilotSpan(route, s, side)` supplies the way ID, kind and limits for
each direction in local or race metres. The generated tables measure from
the start of their stretch, to the metre. All six pairs of mapped covered
ways in the Bow Valley constrain the vertical fit. Only four shared
wildlife roofs are in the NRN structure schedule. The two additional pairs
at km 902.675–902.735 and 907.615–907.675 need independent portal geometry
from the structures work. Treating an eastbound tunnel tag as a shared roof
would also create collision geometry for the opposite bore.
