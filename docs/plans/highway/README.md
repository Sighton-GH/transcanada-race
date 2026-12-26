# Plan: the real highway line and its structures

**The first part is here, the rest is coming.** Two Codex sessions work from main `acff39f`, and the owner hands over their files:

| File | Holds | State |
|---|---|---|
| Branch `codex/highway-line`, 5601692 | km 806.3 to 822.7 on the mapped eastbound road, Kicking Horse Canyon Phase 4 with it | On GitHub, **not joined, not to go to main as it is** |
| `highway-line.bundle` | The rest of the line, built on that commit | To come. It replaces the branch's tip |
| `highway-structures.bundle` | Bridges, tunnels, snow sheds, walls, placed by latitude and longitude | To come |

The briefs those sessions work from are `PROMPT-highway-line.md` and `PROMPT-highway-structures.md`.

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
