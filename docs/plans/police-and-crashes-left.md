# Plan: what is left of police and crashes

Nothing is left of this plan. The whole rework is in: patrols that chase when passed, roadside checks, difficulty that changes how they drive, no cap on units, each unit giving up by itself, more in towns, more offences, roadworks and crash scenes that move when hit, trees, signs and posts that fall, and restarts at a standstill. `docs/STATUS.md` has the evidence.

## Tried since, on branch `gaps-police-land`

| Point | What was done | Found and fixed |
|---|---|---|
| Patrols and roadside checks in weather | `tests/chase-matrix.test.ts`: clear, rain, snow, fog, and a check behind a wall. A parked check catches a car as it passes in all four; a patrol at 150 km/h notices after 4.5 s in clear and rain, 6.9 s in snow, 10.3 s in fog; nobody sees through the wall | Nothing |
| Difficulty | The same record brings more units sooner at each harder setting. On Relaxed a fast car keeps its speed; on Relentless it is touched more often and was caught once in four runs at 200 km/h | Nothing. A chase does not end on any level while the player keeps speeding past witnesses: new offences call new units |
| Many units at once | Twelve, on the freeway and in snow in the mountains: no contact, never held up, the mean speed kept. A step takes 1 to 2 ms in the middle and 6 ms at the 95th percentile | Nothing |
| Town and country | `tests/patrols-by-place.test.ts`, the whole route: 33 patrols per 100 km in the city, 12 in the valley, 11 in towns, 4 in the country; the longest stretch without one is 41 km | Nothing |
| Offences | `tests/offences-by-road.test.ts`: every message, its cool-down, clearing the record, and fault, in whole drives. There are no money fines in the game | A head-on crash on the wrong side was the other driver's fault when the player was the slower; one trip into a closed lane could count twice |
| Freeplay past road scenes | All scenes with two more seeds and live traffic, 97 approaches at 350 km/h: none hit, none stuck | Nothing |
| Damage to what is hit | A light and a heavy car against a board, a sedan, a pickup and an excavator, 100 to 420 km/h | At some speeds the car was pressed under what it hit, stopped dead and was hardly damaged; felling a tree faster did less harm, down to none |
| Old saves with a chase under way, replays with many units | `tests/old-saves-game.test.ts` drives four of them on for 45 s; the matrix plays back a chase with twelve units through the saved file | A police car could lose its body just after a save opened and stay out of the chase |

## How

`tests/police-chase.test.ts`, `tests/patrol.test.ts`, `tests/world-actors.test.ts`, `tests/scene-body.test.ts` and `tests/tree-colliders.test.ts` hold the present checks. Turn each row above into a drive in one of them, fix what fails, and never loosen a check.

Collision groups are in one place, `src/app/tree-colliders.ts`. Props, cars, ground, steep ground and trees each have their own bit: use a new bit for a new kind of thing.
