# One-lane closures: the rules the light runs on

Notes from the shared-lane closure work (Horseshoe Bay to Banff, `src/ai/lane-closures.ts`, `src/race/campaign.ts`,
`src/world/road-scenes.ts`). Written for whoever touches the turn logic next: each line is a rule that a real failure produced.

## The light

- **One direction in the stretch at a time, and a direction with a car in it always has a green to clear it.** A side is never
  left without a light; the terminal-neither-green state was the original deadlock.
- **A body over the stretch outranks a car that is only on its way in.** Both bodies is a real standoff and the turn decides it;
  one body gives that side the green; both merely coming is the turn's choice. Nobody is sent into a lane the other side is in.
- **"In or committed": past its own wait line by 2 m and moving.** Past its line a car has no stop left to reach (the stop point is
  behind it), so it will come through and it will clear, and the other direction must not be waved in the second before it arrives.
  A car standing at its line is neither, so a queue at a line never holds the lane.
- **Red for both while a body clears.** If a body is in the stretch and our side is waiting, both sides are red until it is out.
  That is the flag person, and it is what stops a queue being waved in behind a car that is still clearing.
- **Every held state must yield.** Any rule that can hold a light must have a way out: the turn expires after `turnS`, a body
  clears, a pinned racer loses its pin. A held state with no exit is the bug, whatever the rule was for.
- **Demand only, never occupancy.** A car with no body in the world (`bodiless`) may ask for a turn but can never occupy the one
  open lane. Occupancy must come from cars that can be told to stop; letting a bodiless stream occupy the lane freezes the light
  on the side that has one. What keeps a moving stream honest is its own stop line, not a lane claim.
- **A racer standing at the line gets the lane next, for one turn of green opportunity, then the queue gets served.** The pin's
  clock runs only while the stretch is clear for the racer, so time spent waiting behind a body that is clearing does not use it
  up. It is still a bound: a green cannot coexist with a sustained stream, because the stream stops at its own line while our side
  has the light, so only the cars already inside can feed the refresh and the pin expires once they are out. Unbounded, a parked
  player holds the light for as long as it stands there. A racer still coming (250 m notice) keeps the lane outright: it will pass.
- **Racers obey the light too.** Racer priority is over who is given the lane next, not over a light the other direction holds. A
  racer that reads only bodies inside creeps past its line on the other side's green, and from there it is committed and the two
  directions meet.

## The traffic without bodies

- **A shut lane stops its cars at the line** (`closureTrafficStops`), so nothing drives through the cones or is promoted into them.
  The stop reaches 2,000 m ahead and 400 m behind the player: a scene just passed still holds the cars queued behind him.
- **Where one open lane serves both directions, the direction whose light is red waits at its own line.** A car with no body
  cannot see a signal, and without that stop it drives into the one lane on the other side's turn.
- **The turn logic sees the bodiless traffic** (`takeTurns` in `src/ai/world-actors.ts`), or it either holds a queue it has just
  stopped or waves our side into an approach that queue is committed to.

## Gates

- Synthetic users against the real `updateTurns`/`signals`/`stopM`, no game boot: `tests/shared-closure-turns.test.ts`,
  `tests/shared-lane-traffic.test.ts`.
- A **stream**, not one car, against the real stop supply: `tests/closure-stream-light.test.ts`. One car cannot model a stream, and
  the stream is where both of the closure failures lived. Its assertions: no crossing on a red, both directions see a green, and a
  waiting racer takes the lane at once without holding it for ever.
- The autopilot window is not a gate while a player can park in the lane; the synthetic gates are.
- **Two gates for any closure change.** The real window run names the stall and the frame; the synthetic gate pins the rule so it
  cannot come back. Both are required before it lands. The synthetic state can only test the rules we thought of, and the real
  window is the only thing that tests the traffic supply, promotion and the light together.

## What a remaining failure looks like

- Player stopped while the light reads red for it and an oncoming car approaches: grab the player's progress against the taper, its
  lateral, its speed, both wait lines, and the signal. If the player is stopped past the taper on a red, the committed window and
  the wait line disagree somewhere.
- Both queues sitting for minutes with one stopped body in the stretch: that is the genuine standoff, and it needs a policy (tow,
  timeout, creep past), not a turn rule.
