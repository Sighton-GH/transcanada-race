# Damage, totalled cars, money and repairs

Status: implemented and tested headless (NullEngine, Rapier). Not yet checked by a person in a
browser. All numbers below are game balance (modelled), not measurements of real cars or prices.

## Rule: a broken car keeps driving

Damage never ends the run by itself. Below "totalled" it only reduces how the car drives
(`src/vehicles/limp.ts`, applied in `src/vehicles/dynamics.ts`), with floors so a battered car
always moves:

| Effect | From | Floor |
| --- | --- | --- |
| Engine power | powertrain damage, heat limp mode | 30% of normal |
| Top speed | powertrain, aero | 60% |
| Tyre grip | wheel damage | 60% |
| Cornering stiffness | suspension | 50% |
| Steering rate | suspension, front wheels | 60% |
| Brakes | brake damage | 45% |
| Pull to one side | left/right wheel damage difference | at most 0.04 rad |

Overheating is **heat limp mode**, not death: from 110 °C engine power falls smoothly to 45% at
150 °C (the HUD shows LIMP MODE from 125 °C). A long overheat can damage the powertrain, but
only up to 50%. Every car in the roster, at the worst damage short of totalled, still reaches
over 15 m/s in 20 s (`tests/damage-limp.test.ts`).

## Totalled: the one damage reset

The HUD durability bar runs from 100% to 0%. Its last sliver stays visible
until the car is totalled. Impacts remove durability in proportion to the
square of the collision velocity change above 2.8 m/s, divided by 2,600.
A roll costs 6% plus a speed-dependent amount up to 34% more. Both count
towards the same bar. A hard impact can still empty it in one hit. Damage to
individual components affects handling and performance separately.

The optional `damage.loss` field stores consumed durability in new saves.
Previously saved vehicles without that field use the old weighted component
score until the next impact or repair. Existing write-offs remain totalled.
The checkpoint system and the separate pursuit rules still apply.

When the player's car is totalled the game plays a short sequence (`src/app/crash-sequence.ts`):
1.2 s slow motion (physics one step in four, brakes on), a freeze, smoke, the camera orbiting
and pulling back, and the banner "TOTALLED. <cause>. Back to the last checkpoint." After 3.2 s
the car is restored at the last checkpoint. Reduced motion (or camera shake off) drops the
shake and the orbit.

Impact measurement (`src/app/physics-world.ts`): the delta-v booked for a collision is now the
smaller of the contact-force estimate and the chassis' actual velocity change over the step.
The force estimate alone read a 60 km/h wall hit as 39 m/s. The struck side is now correct (a
front hit used to be booked as rear).

## Money

`src/race/wallet.ts`, saved in the campaign (`campaign.wallet`; older saves load with $0) and
kept for the whole race (one stage from Horseshoe Bay).

- $100 per km of new validated route progress, plus $50 per further clean km (no collision).
  A clean kilometre pays for about one second of paid repair work, so a light scrape is paid
  off within a few kilometres and a full repair ($2,400) within about 16 clean kilometres.
- Checkpoints: interval $300, place $150, chapter $200.
- Finish: $100 for each racer at or behind your place, plus $500 for a win.

The HUD shows the money beside fuel and the car's condition.

## Repairs

- Press **G** or the HUD repair button to start or stop. Each active simulation
  tick restores 1/2,400 of full durability and the same proportion of
  outstanding component damage for $1 of race money. This works out to
  $120 per second and five percentage points per second. The button shows
  the remaining price. A partial balance buys partial work. Work stops at
  full durability or when you run out of money. Reloading keeps completed
  work and requires a new button press to continue spending.
- **Fuel stop**: stopped at the pumps the same key repairs for free.
- A totalled car cannot be repaired; only the checkpoint reset brings it back.

## What a crash looks like

- Camera jolt by severity (chase view; 35% in the cockpit).
- Sparks, debris and smoke puffs from pooled instances, three draw calls at most
  (`src/render/crash-effects.ts`); smoke from the bonnet while the powertrain is over 30%
  damaged, cooling over 45%, the engine over 118 °C, or the car is totalled.
- Body deformation from the saved damage (`src/render/damage-shape.ts`): the end or side that
  took the blows crumples (up to 0.38 m nose/tail, 0.12 m doors), the bonnet buckles, a torn
  bumper hangs once an end is badly hit, and a corner hit over 55% leaves that wheel leaning
  and toed. The grille, lamps and trim move with the body. Stylised, not a crash simulation.

Pictures (software rasteriser, not GPU output):
`TCR_DAMAGE_SNAPSHOTS=<folder> npx vitest run tests/damage-snapshots.test.ts`.
