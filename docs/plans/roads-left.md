# Plan: what is left of roads and surroundings

The ground slopes up to every pavement edge, side roads join the real ones, footbridges land, and Horseshoe Bay has its ferry terminal. Counted over all 944 km: hard stops when crossing an edge fell from 891 to 8, loose road ends within 60 m from 829 to 1.

## Open

1. **Eight hard stops:** km 22.891 (two, against a high earth face), 118.924, 150.732, 540.051, 656.521, 717.559, 828.785. Repeat one with `TCR_EDGES=118-119 TCR_EDGES_EVERY=60 npx vitest run tests/road-edges.test.ts -t "where asked" --reporter=verbose`.
2. **49 loose ends within 380 m.** Two cross water (km 99.399, 280.072), so they need a bridge or an end that makes sense. Check the map before extending a road; don't invent one.
3. **Sharp crests** where a street meets a sloping highway: the list grew from 34 to 149 because far more side roads are built now. Look at the worst first.
4. **Eight footpath approaches are inferred** (km 19.718, 33.603, 51.386, 90.062, 224.956, 457.027, 459.207, 882.939).
5. **Trees and cost:** about 6% more work a frame at km 60, and road tiles take about 11% longer to build. That is mostly more road. Win some back in `src/world/edge-aprons.ts`.
6. **Ferry terminal:** check by eye on a real graphics card, from the start grid and from above.

Helpers and rules: `docs/MAPPED-ROADS-AND-LAND.md`, `docs/SURROUNDINGS.md`. Generated road files are rebuilt with `npm run road-links:build`, never merged by hand.
