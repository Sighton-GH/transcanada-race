# Plan: what is left of police and crashes

The whole rework is in: patrols that chase when passed, roadside checks, difficulty that changes how they drive, no cap on units, each unit giving up by itself, more in towns, more offences, roadworks and crash scenes that move when hit, trees, signs and posts that fall, and restarts at a standstill. `docs/STATUS.md` has the evidence.

## Works, but proof is thin

| Point | What is missing |
|---|---|
| Patrol reaction and roadside checks | Tried in clear weather only. Try rain, snow, fog, and a blocked view |
| Difficulty | Reaction, throttle, corner speed and time to capture differ by level. Nobody has compared how often players escape |
| Many units at once | The cap is gone. Ten or more at once: is there still a way out, and does the frame rate hold? |
| Town and country | More patrols where traffic is dense. Count them over the whole route |
| Offences | Screen messages, cool-down, fines and mixed fault need whole drives |
| Freeplay autopilot past road scenes | One seed drove past at 358 km/h without touching anything. Try more, with traffic |
| Damage to what is hit | Compare light and heavy cars against each kind of object |
| Old saves with a chase under way, replays with many units | Not tried |

## How

`tests/police-chase.test.ts`, `tests/patrol.test.ts`, `tests/world-actors.test.ts`, `tests/scene-body.test.ts` and `tests/tree-colliders.test.ts` hold the present checks. Turn each row above into a drive in one of them, fix what fails, and never loosen a check.

Collision groups are in one place, `src/app/tree-colliders.ts`. Props, cars, ground, steep ground and trees each have their own bit: use a new bit for a new kind of thing.
