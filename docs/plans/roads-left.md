# Plan: what is left of roads and surroundings

The ground slopes up to every pavement edge, side roads join the real ones, footbridges land, and Horseshoe Bay has its ferry terminal. Counted over all 944 km: hard stops when crossing an edge fell from 891 to 8, loose road ends within 60 m from 829 to 1.

Counted again on 27 December 2026, after the highway and its opposite carriageway took their mapped lines, first east of km 170 and then from Vancouver to Hope.

## Done east of km 170

- **Hard stops.** Every moved stretch was tried again (km 194 to 224, 407 to 442, 484 to 557, 584 to 657, 680 to 788, 823 to 944). Km 540.051, 656.521 and 828.785 are gone. Five are left and each is a real thing to hit or fall off, so they stay: the bank beside an underpass (km 556.51), a bank several metres high that a car jumps at 100 km/h (717.56), a ditch at a ramp's mouth (777.05), the mouth of a snow shed (826.38) and the drop beside a creek bridge (903.70).
- **Streets over rivers.** Eleven mapped street bridges are drawn from bank to bank (`src/world/land-bridges.ts`, `tests/land-bridges.test.ts`). Loose ends within 380 m fell from 49 to 31. East of km 170 one is left at the Hope junction (km 170.4) and four are tips of parking lanes a few metres long (km 444.21, 459.51, 939.29, 939.30).
- **Sharp crests.** The five severe ones, with climbs of 30 to 40%, are gone: a road beside the highway now lies lower where a short one comes up to it from under the highway (`DIVE_GRADE` in `src/world/road-links.ts`, `tests/road-link-heights.test.ts`). The other 142 are ordinary driveways that break by at most 19% where they meet the highway's edge.
- **Footpaths** at km 224.956, 457.027, 459.207 and 882.939: the map ends at the bridge on one side, so the last metres are straight on to the ground. All of them land within half a metre of it (`TCR_WALKS=170-944`).

## Done from Vancouver to Hope

- **Hard stops.** All of km 0 to 171 was tried again. The four old ones (km 22.891 twice, 118.924, 150.732) are gone. Six places stop a car now, by position the walls and banks of roads that pass under one another: road c5 (km 14.23), ramps r156 (40.21), r330 (42.63) and r199 (164.25), and roads c728 and c382 (54.67).
- **Side road walls.** Old Spallumcheen Road's concrete wall ran across half the highway at the bridge at km 583.86. A side road's wall no longer stands on the highway it meets, and `tests/support/highway-clearance.ts` looks for walls on the whole pavement every 40 cm.
- **Drops off overpasses.** McCallum Road fell off its bridge at 22% (km 89.7) and its roundabout closed with a step of 2 m. A road beside the highway now lies as high as a short overpass that comes down to it needs, and a loop closes at one height. Whatcom Road (km 95.1) got gentler with it. `tests/road-link-heights.test.ts` holds both over the whole route.
- **Loose ends** within 380 m: 24 on the whole route, none at water.
- **Overpass walls and banks.** `tests/support/embankments.ts` still reports heaps and walls that hang, most beside the opposite carriageway. Nine of the largest were looked at in software pictures: every wall stood on the ground and every bank looked natural. Those at ramps r58 (km 14.35) and r223 (km 27.54) lie at the edge of the highway itself, where nothing shows from the road.
- **Footpaths.** Of the walks from km 0 to 170 one lands 4 cm over the half metre allowed: p30 at km 41.525.

## Open

1. **Footpath p30 at km 41.525** ends .54 m from the ground (`TCR_WALKS=41-42`).
2. **Streets on steep hillsides** are not painted, for example the one that climbs from the bridge at km 237.2: the ground map gives no pavement to slopes over about 20 degrees.
3. **Cost:** road tiles take about 11% longer to build than before the slopes. That is mostly more road. Win some back in `src/world/edge-aprons.ts`.
4. **Ferry terminal:** check by eye on a real graphics card, from the start grid and from above.

Helpers and rules: `docs/MAPPED-ROADS-AND-LAND.md`, `docs/SURROUNDINGS.md`. Generated road files are rebuilt with `npm run road-links:build`, and the land with `node scripts/surroundings/fit-land.mjs build`; never merge either by hand.
