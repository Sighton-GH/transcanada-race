# A westbound road for the Bow Valley, km 882–935

G02 and G03. The race still measures progress along the eastbound line.
One station can now have two positions, two widths, two tangents and two
road heights. The westbound sample faces increasing station, so a vehicle
heading west faces its tangent plus π. No race checkpoint, joined section
offset, save field or replay timestamp moves.

## How to reproduce it

After rebuilding the eastbound line and lane survey, use Node 24 or later.

```sh
node scripts/hwy1/westbound.mjs
node scripts/hwy1/westbound.mjs --check
npm run road-links:build
npx vitest run tests/westbound.test.ts tests/traffic-westbound.test.ts
```

The first command uses the checked-in Golden–Banff package, joined leg
offset and [mapped roads extract](DATA-PROVENANCE.md) at
`tools/road-links/highway-1-roads.json.gz` (© OpenStreetMap contributors,
[ODbL 1.0](https://www.openstreetmap.org/copyright)). No network is needed.
It writes `src/world/generated/westbound.ts`. The four numbers per cut
are centre separation in cm, height difference in cm, mapped structure
(0 ordinary, 1 bridge, 2 tunnel), and eastbound width in cm. Structure
limits are rounded to the nearest 10 m sample. Rebuild links last because
their joins depend on the outside verge and road level.

## What the numbers mean

* At 5,301 stations, 10 m apart, intersect the normal to the eased eastbound
  road with both directions of one-way Highway 1. Use the nearest reverse
  segment on the left with a compatible bearing. This picks up 46 westbound
  ways. Fail on a missing pair. Smooth the separation with a 15 m Gaussian.
  The two centres reach 145.92 m apart at km 928.13. At close approaches,
  reserve room for both paved shoulders and a barrier. Ease back to the
  existing section over 200 m inside each end.
* The extract carries terrain samples. Actual deck elevations are unknown.
  Subtract terrain on the two roads at the same station, clip outliers,
  smooth over 65 m, limit the difference according to median width and
  constrain its change to about 2 cm per metre. Meet the common level
  at covered crossings, then round the vertical curves over 25 m. Add
  that modelled difference (−9 to +2.63 m) to the eastbound road datum.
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
  still draws paired decks and covers on its existing span schedule.
  A distinct westbound structure mesh at every displaced portal remains
  outside this road change.

## Extending the design beyond the pilot

1. Partition at divided-road boundaries, package seams, forks and grade
   separations. Match connected, directed OSM ways using route reference,
   travel bearing, continuity, layer and crossing order. Record ambiguous
   matches for manual review. Keep shared pavement on two-way stretches.
2. Use normal cuts only where each cut meets the selected line once and
   advances monotonically. On hairpins and long independent grades, store
   the second polyline in its own arc length with a monotone lookup between
   race station and westbound distance. Anchor it at matched junctions,
   structures and merges. Reject folds, gaps, reversed intervals and shoulders
   that overlap. Move vehicles by distance along their own line.
3. Fit both vertical profiles to licensed open elevation and deck controls.
   Keep each span's approach grades, parapets, deck thickness and crossing
   clearance in the same station system. Model separate cuts and fills
   with untouched terrain between widely separated formations. Give the
   structure renderer independent abutment and portal stations.
4. Reproject attached signs, fuel entrances, lights, trees, road scenes
   and crossings by geographical position and direction. Keep race
   progress and lane-relative offsets stable. For old physical positions,
   project on the previous road first, then transfer the offset and heading
   relative to the new tangent. Test save and replay loads at both merges.
5. Enable one section per commit after checking direction-specific map
   residuals, lane changes, grades, crossing clearances, mesh seams,
   collision and actor handoffs. Compare driver and overhead views and
   drive both approaches before extending coverage. The pilot adds no
   westbound geometry elsewhere.

### Directional crossing data

`mappedPilotSpan(route, s, side)` supplies the way ID, kind and limits for
each direction in local or race metres. The generated tables measure from
the pilot start. Each limit falls between successive 10 m cuts. All six
pairs of mapped covered ways constrain the vertical fit. Only four shared
wildlife roofs are in the NRN structure schedule. The two additional pairs
at km 902.675–902.735 and 907.615–907.675 need independent portal geometry
from the structures work. Treating an eastbound tunnel tag as a shared roof
would also create collision geometry for the opposite bore.
