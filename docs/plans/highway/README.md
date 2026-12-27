# Plan: the real highway line and its structures

**Done on 27 December 2026, in the joined update.** The line follows the mapped eastbound road from km 24.1 to Banff, the other direction has a road of its own on 394 of 405 divided kilometres ([WESTBOUND.md](../../WESTBOUND.md)), and the structures stand on both ([STRUCTURE-REVIEW.md](../../STRUCTURE-REVIEW.md)).

Still open:

- Heights are modelled, not surveyed. Rock cuts are softer than the real ones.
- Both decks of a bridge begin and end together: 12 of 102 mapped westbound bridges differ.
- What is left out, with the reason for each: [LEFT-OUT.md](../../LEFT-OUT.md).

## If the line moves again

1. Rebuild in this order, with `node scripts/NAME.mjs build`: highway-structures, east-structures, canyon-structures, pass-structures, river-structures, canyon-tunnels, highway-walls. Then `npm run road-links:build`.
2. Everything placed by kilometre must be carried over: signs, fuel stops, towns, trees, limits, checkpoints, road scenes, tests with fixed kilometres, and **old saves and replays, which must still open on the road** (`tests/old-saves*.test.ts`).
3. Check the whole route in parts: `TCR_HIGHWAY`, `TCR_LINKS`, `TCR_RAMP_DRIVE`, `TCR_SOLID_ROUTE`, `TCR_RACE_BUILDING_CLEARANCE`, `TCR_SIGN_CLEARANCE` and `TCR_RACE_DRIVE`; each test file says how.

The page below is how it was planned.

## The first part, as its author reports it

Not checked here beyond a trial merge, which clashes only in two generated files (`road-links/golden-banff.ts` and `road-places.ts`): rebuild those.

- The road there was up to 69 m off the map and is now within 1 m in the canyon, 4 m at the joins. Kilometres keep their numbers; the stretch itself is 119 m shorter. `src/world/canyon-migration.ts` moves old saves and replays to the new line.
- **The full `npm run verify` failed:** 11 tests. Two were real and fixed; nine were timeouts or followed from them. The files passed one by one afterwards, but the whole run was never repeated, and the browser suite wasn't run.
- **Left to do, in its order:** km 823 to 829, then the other flagged stretches beyond Hope, lane changes and passing lanes everywhere, a line of its own for the opposite direction (it is still a mirror of this one, and so are its barriers), and only then Vancouver to Hope.
- Also open: heights are modelled, not surveyed. Bridge lengths need checking, Park Bridge most of all (520 m on the map, 405 m in the older survey). Rock cuts are too soft and grassy. Scenery there still sits by its old kilometre. Only made-up saves were tried.

`audit-highway.mjs` compares the game with the map every 50 m, `audit-report.py` sums it up, and `audit-result.txt` is the result for acff39f. The branch has both scripts in `scripts/`; copy them there to run them on main.

## Joining them

1. **Line first, then structures.** Structures find their kilometre from their position, so rebuild them after the line has moved.
2. `git fetch <bundle> <branch>`, then merge into a branch from the newest main, never into main itself.
3. The line moves kilometres. Everything placed by kilometre must be carried over: signs, fuel stops, towns, trees, limits, checkpoints, road scenes, tests with fixed kilometres, and **old saves and replays, which must still open on the road** (`tests/old-saves*.test.ts` use files from live versions).
4. Expect clashes in the generated road files. Take neither side: rebuild with `npm run road-links:build` and the commands in each report. Clearances, ramps and side roads then need the whole-route checks again.
5. Run the audit before and after. Known misses beyond Hope: km 435, 484 to 502, 551, 607, 644, 721 to 724, 761, 777 to 779, 786, 808 to 829, 876 to 910, 931 to 943.
6. Drive the whole route with the autopilot, then the release check in `docs/HANDOVER.md`.
