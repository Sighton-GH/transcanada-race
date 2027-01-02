# Road signs (Horseshoe Bay to Banff)

Highway 1 carries the signs that stand on the real road: what they say and where, from the
Province's own inventory in British Columbia. Alberta's, and the kinds the inventory leaves
out, are modelled. Every face is drawn by the game in the style of BC (MUTCDC) signs.

| File | What it holds |
| --- | --- |
| `tools/signs/highway-1-signs.json` | every eastbound sign of the BC inventory as kilometre, side and face (written by `scripts/signs/import-landmarks.mjs`, hand corrections in its `FACES` table) |
| `tools/signs/highway-1-anchors.json` | bridges, crossings and junctions the inventory and the game share, which turn an inventory kilometre into a place on the race road |
| `tools/signs/alberta-highway-1-signs.json` | the modelled signs past the border |
| `src/world/generated/highway-1-signs.ts` | the three above, compiled: `npm run signs:build`; `npm run signs:check` fails when it is out of date |
| `src/world/road-signs.ts` | where each sign really stands beside or over the drawn road, and the modelled additions |
| `src/world/road-sign-meshes.ts` | faces, backs, posts, cantilevers and gantries of a streamed tile |
| `src/render/road-sign-art.ts`, `src/render/road-sign-atlas.ts` | the faces and their texture pages |

## What stands on the road

About 1,525 panels and plates with 635 different faces. The real ones are guide signs (advance, direction
and gore), town distances, community and park names, speed limits, kilometre posts,
message boards, variable speed limits, weigh scales, chain-up and brake-check areas, rest areas,
service signs, avalanche areas and the warnings the inventory lists. The game adds:

| Sign | Where | Status |
| --- | --- | --- |
| Exit advance and direction | exits the inventory gives no such sign, where the game or the exit list has the exit | exit, number and names sourced; position modelled |
| EXIT gore sign | in the painted gore of every ramp that is drawn, at the ramp | exit sourced, position follows the drawn gore |
| Speed limit again | after 6 km without one | value from the nearest real sign |
| Curve warning and advisory speed | 150 m before bends that want at least 10 km/h less than the limit, from the road's own line | modelled |
| Lane ends, keep right | where the drawn road drops a lane or a median starts | modelled |
| HOV lane, with the people it takes | in the median where the lane starts, about every 1.5 km, and where it ends; DATA-PROVENANCE.md says where the lanes are | lanes and people sourced, spacing modelled |
| Avalanche area, no stopping | the snowshed stretches the inventory does not sign | modelled |
| Trans-Canada route marker | after entries with room | modelled |

On the two-way road, signs for westbound traffic stand on its side and face it, so you see their
backs. On the divided highway only the eastbound side is signed, apart from the HOV signs.

## Placing

Overhead panels hang over the lanes they speak of, at least 5.4 m above the road (BC asks for
5.5 m to the lowest point of a sign bridge). Ground signs stand 2.5 m clear of the paved edge and
2 m or more above the road or the ground under them, whichever is higher; a wide panel is lifted
over a bank it would reach into. A sign that would meet a bridge, an overpass, a tunnel, a
snowshed, a ramp or another sign moves along the road until it is clear, by at most 420 m. In this
build one of the inventory's signs finds no room (a gantry at km 72.6) and 15 on the Hope
drive move, by 60 to 290 m. Trees do not grow between a driver and a sign for the last 110 m.

Two-lane highways use guide signs 0.7 times the freeway size.

**Every sign is checked.** `tests/road-sign-clearance.test.ts` builds the real tiles and fails if a
sign that should stand on a tile is not drawn, if a face reaches into the ground, a bridge, an
overpass or a building, or if a ground sign hangs over pavement. `npm test` looks at twelve
hard stretches. The whole road takes about 12 minutes on one core:

    TCR_SIGN_CLEARANCE=0-944000 npx vitest run tests/road-sign-clearance.test.ts

Give it part of the road (`300000-400000`) to run several side by side.

## Sources

- **British Columbia.** Ministry of Transportation and Transit, *Landmark Kilometre Inventory*,
  edition of July 2026, handed over by the owner. **The document carries no licence statement**, so
  whether the Open Government Licence – British Columbia covers it is for the owner to confirm
  with the Ministry before release. The game keeps facts from it (kilometre, side, what the sign
  tells drivers), not its text, and the document is not in the repository.
- **Left out on purpose:** the old toll sign, one over the westbound road only, a golf club's own stone
  sign, and the backs of four fire districts' boundary signs.
- **Exit numbers and roads.** The Ministry's highway exits list
  (https://www2.gov.bc.ca/gov/content/transportation/transportation-reports-and-reference/reference-information/highway-exits)
  and the Highway 1 exit list on Wikipedia (facts).
- **Alberta.** Exits 7, 10, 35, 56, 59, 65 and 69 from the exit list on Wikipedia and OpenStreetMap
  junctions; signs follow Alberta's 2 km, 1 km and gore pattern. The 90 km/h limit is the park's.
- **HOV lanes.** See DATA-PROVENANCE.md.
- **Appearance.** Street-level imagery was only looked at. Nothing is traced or copied: lettering is
  a generic sans-serif, and the maple leaf, shields and symbols are simplified drawings.

The inventory is a survey list, not a photograph: a sign changed since it was made, or one it leaves out, is
wrong or missing here too. The exact wording was not compared with street-level pictures sign by sign.

## Wording reviewed and left

Sign faces keep the wording the inventory gives them, abbreviations and all: `Annis Rd`,
`Cypress Bowl Rd`, `152 St`, `104 Ave`, `Fraser Hwy`, `JCT RTE 5`. Reviewed and left as they
are: a guide sign on the highway abbreviates rather than spelling a road out, and the face the
game draws is the face that stands on the road, so writing "Road" where the panel says "Rd"
would make the sign say something the real one does not. Place names keep their own spelling
for the same reason.

## Rendering

Guide signs are drawn once into 768 x 384 slots and small signs into 256 x 256 slots of
1536 x 1536 canvas pages (8 or 36 to a page), shared by signs that look the same and freed when the last tile
using them is removed. The faces cut out their shape (alpha test), are culled from behind so they
never read mirrored, and add 16 % of their own colour as emission so they stay legible in low light
(a stand-in for retroreflective sheeting). Backs, posts, poles and beams are solid; faces are drawn only.

## Not done

- Westbound signs of the divided highway.
- Signs on side roads and ramps past the gore.
- Message boards and variable limits show a fixed text; they do not follow the game's weather or traffic.
- Rest areas and pull-outs are signed as they are in real life, but only the game's fuel stops can be driven into.
