# Plan: what is left of roads and surroundings

The ground slopes up to every pavement edge, side roads join the real ones, footbridges land, and Horseshoe Bay has its ferry terminal. Counted over all 944 km: hard stops when crossing an edge fell from 891 to 8, loose road ends within 60 m from 829 to 1.

Counted again east of km 170 on 27 December 2026, after the highway took its mapped line there. West of km 170 the line still moves: count that part again once it has.

## Done east of km 170

- **Hard stops.** Every moved stretch was tried again (km 194 to 224, 407 to 442, 484 to 557, 584 to 657, 680 to 788, 823 to 944). Km 540.051, 656.521 and 828.785 are gone. Five are left and each is a real thing to hit or fall off, so they stay: the bank beside an underpass (km 556.51), a bank several metres high that a car jumps at 100 km/h (717.56), a ditch at a ramp's mouth (777.05), the mouth of a snow shed (826.38) and the drop beside a creek bridge (903.70).
- **Streets over rivers.** Eleven mapped street bridges are drawn from bank to bank (`src/world/land-bridges.ts`, `tests/land-bridges.test.ts`). Loose ends within 380 m fell from 49 to 31, and six of them are east of km 170: two at the Hope junction (km 170.4), which waits for the line, and four tips of parking lanes a few metres long (km 444.21, 459.51, 939.29, 939.30).
- **Sharp crests.** The five severe ones, with climbs of 30 to 40%, are gone: a road beside the highway now lies lower where a short one comes up to it from under the highway (`DIVE_GRADE` in `src/world/road-links.ts`, `tests/road-link-heights.test.ts`). The other 142 are ordinary driveways that break by at most 19% where they meet the highway's edge.
- **Footpaths** at km 224.956, 457.027, 459.207 and 882.939: the map ends at the bridge on one side, so the last metres are straight on to the ground. All of them land within half a metre of it (`TCR_WALKS=170-944`).

## Open

1. **West of km 170, once its line is in:** hard stops at km 22.891 (two), 118.924 and 150.732, 25 loose ends (one at the water, km 99.399), 38 crests, and four inferred footpaths (km 19.718, 33.603, 51.386, 90.062). Repeat a hard stop with `TCR_EDGES=118-119 TCR_EDGES_EVERY=60 npx vitest run tests/road-edges.test.ts -t "where asked" --reporter=verbose`.
2. **Streets on steep hillsides** are not painted, for example the one that climbs from the bridge at km 237.2: the ground map gives no pavement to slopes over about 20 degrees.
3. **Cost:** road tiles take about 11% longer to build than before the slopes. That is mostly more road. Win some back in `src/world/edge-aprons.ts`.
4. **Ferry terminal:** check by eye on a real graphics card, from the start grid and from above.

Helpers and rules: `docs/MAPPED-ROADS-AND-LAND.md`, `docs/SURROUNDINGS.md`. Generated road files are rebuilt with `npm run road-links:build`, and the land with `node scripts/surroundings/fit-land.mjs build`; never merge either by hand.
