# Damage, wear, totalled cars, money and repairs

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
150 °C (the HUD shows ENGINE OVERHEATED from 125 °C). A long overheat can damage the powertrain, but
only up to 50%. **An overheated engine cools by itself while it has little to do**: from 207 °C it is out of that
range after about a minute of standing or gentle driving, with or without coolant (`restCooling`, `src/vehicles/crumple.ts`). Every car in the roster, at the worst damage short of totalled, still reaches
over 15 m/s in 20 s (`tests/damage-limp.test.ts`).

**A crushed nose lets the coolant out** (more than 18 cm, the deeper the faster: from 20 cm in some ten minutes, from 60 cm in
half a minute). Without coolant the engine takes full gas only to get going and a quarter of it on the move, and heats itself to
190 °C at most. The car creeps on: it used to stop for good above 150 °C, at 85% durability, and got hotter while it stood.
**A car that lost wheels scrapes along on the hubs** with a third of the grip. `tests/part-repair.test.ts` starts every car uphill
with every mix of lost wheels, crushed nose and heat up to 700 °C.

## Why the car is slow

`src/ui/slow-reason.ts`, a line under the police's on the right of the driving display, with the way out: crash damage (from about
96% durability), a flat tyre, a wheel that is off, a leaking or empty radiator, heat, a worn engine, an empty tank or battery. A
second line says what holds the car back at this moment: the speed limit the driver set, or the corner assist before a bend. It
reads the rules and changes none. The police take no speed by themselves (`tests/police-takes-no-speed.test.ts`).

What crash damage takes (Atlas V16, full gas on the level; new: 407 km/h, 6.2 s to 200 km/h):

| Durability | Hit in front | Hit from behind | Hit on a side |
| --- | --- | --- | --- |
| 95% | 397 km/h, 6.3 s | 391 km/h, 6.5 s | 376 km/h, 6.2 s |
| 80% | 368 km/h, 7.0 s | 343 km/h, 8.3 s | 350 km/h, 6.6 s |
| 60% | 335 km/h, 8.2 s | 274 km/h, 14.9 s | 327 km/h, 7.2 s |
| 29% | 299 km/h, 10.2 s | 244 km/h, 20.9 s | 314 km/h, 8.2 s |

## Totalled: the one damage reset

The HUD durability bar runs from 100% to 0%. Its last sliver stays visible
until the car is totalled. What a crash takes off it is judged by its angle,
its energy and what was hit (next section).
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

## How a hit is judged

`src/vehicles/contact.ts`, fed by `readImpacts` in `src/app/physics-world.ts`.

- **The angle decides.** Speed into a thing makes the hit, speed along it only the scrape. Up to some 10 degrees a hit
  counts as a scrape (4.5% of its strength), from some 30 degrees as a crash, smooth in between. At 100 km/h along a
  barrier at 5 degrees the structure takes 0.1% and the car loses 9% of its speed; at 30 degrees 8% and 36%; head on 60%
  and all of it. No car turns round below 30 degrees.
- **Every real hit does damage.** There is no threshold any more. Damage is the change of speed squared over 1,150
  (a third of a car's worth at 70 km/h head on); a slide adds a little wear for as long as it lasts.
- **One crash counts once.** All that a car touches in one step shares the speed it really lost, and the steps of one
  blow add up as one. A car touches a wall with several shapes and the solver takes several steps; each used to count.
- **Where it was hit is where it shows.** `damage.dents` (saved, optional) is a grid of five by nine places and the roof.
  The nearer wheels suffer more; a hit on the doors hardly reaches the engine. A mirror on a badly hit side is gone.
- **Barriers are smooth.** Rails and cables collide as one face from the ground to their top, and joints between pieces
  no longer catch a car (`SMOOTH_WALL`, `src/app/tree-colliders.ts`). `tests/barrier-crash.test.ts` drives every car into
  every kind of barrier.
- **Buildings give way by their material** (`src/world/roadside-damage.ts`): glass, shed doors, wood, sheet metal,
  stucco, brick, concrete, from soft to hard. A light blow dents, a hard one breaks a hole as wide as the car and up to
  1.5 m deep. The car goes into it and loses its speed over that depth, so the same hit costs it less than half of what
  concrete does. The hole has a back, and is the same for the eye and for cars: nothing drives through a house.
- **What falls stays.** Cones, signs, barriers and lights at road scenes become real bodies once they are hit and lie
  where they stop, also after their piece of road was unloaded. Trees, poles and lamps fall away from the blow and lie on
  the ground, or lean on the house or barrier they meet. A checkpoint, a loaded save or a new drive puts everything back
  (`mendSurroundings`).
- A scrape throws sparks from the place that rubs and sounds as long as it lasts.

The slow motion of a wreck can be switched off in the settings.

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
  the remaining price. A partial balance buys partial work, and **part of the work
  mends a part of everything** (`mendDamage`, `src/vehicles/damage.ts`): dents, crushed
  ends, the leak and the lost coolant, flat tyres, bent wheels and the heat of the
  engine are all half gone at half the price. Only a fired airbag waits for the end.
  Work stops at
  full durability or when you run out of money. Reloading keeps completed
  work and requires a new button press to continue spending.
- **Fuel stop**: stopped at the pumps the same key repairs crash damage for free. Worn parts are paid for (Wear, Prices).
- A totalled car cannot be repaired; only the checkpoint reset brings it back.

## Wear

`src/vehicles/wear.ts`. Four parts wear with every kilometre: engine, tyres, brakes and suspension. Wear is kept apart
from crash damage: it takes no durability and never totals a car. It is saved with the car (`vehicle.wear` and
`wheels.*.wear`); a car from an older save starts as new.

| Part | Wears faster with | From 30% worn it slowly loses | Worn right through |
| --- | --- | --- | --- |
| Engine | load, high revs, nitro | power, top speed; burns more | 30% less power, 10% less top speed, 12% more fuel |
| Tyres | speed, hard cornering and acceleration, driving off the road | grip (from the first kilometre) | 30% less grip |
| Brakes | the energy they take out of the car | brake force | 35% less |
| Suspension | bumps, driving off the road | cornering response | 20% less cornering stiffness, 15% slower steering, a slight shimmy |

The HUD names the most worn part and what is left of it (`TYRES 62%`), and a message says when a part is half worn and
when it is nearly through, with the price. Every car worn right through still passes 25 m/s in 30 s
(`tests/car-upkeep.test.ts`).

## Prices

`src/app/service-bill.ts`. Game prices, chosen from the drives below.

| | At a fuel stop | On the road |
| --- | --- | --- |
| Fuel | $20 a litre | $30 from the truck |
| Charge | $5 a kWh | $7.50 from the truck |
| Worn parts, all worn right through | $16,000 | $24,000 |
| Crash damage, from wrecked | free | $2,400 |

- Fuel and charge are paid as they flow, so a fill can be ended at any amount. The price of a full tank is shown before
  (`FUEL 12 KM · EXIT 58 · $1,240 TO FILL`) and the bill during the fill. A hybrid's small battery is filled with its
  tank at no extra charge.
- **G** repairs crash damage first and then the worn parts, a little at a time; press it again to stop. At a fuel stop
  crash damage is still free, and a second press starts on the worn parts.
- **Nobody is stranded.** Without money a station or the truck still fills to 15% of the tank or battery for free. That
  is about 15 to 100 km of driving, which earns $100 to $150 a kilometre. Money never goes below zero.
- **Autopilot** pays the same prices. It keeps the price of a full tank from the truck, has the car repaired once a part
  is half worn (or a fifth worn while the truck is alongside) or 15% of its durability is gone, and stops at a station
  instead of calling the truck when it can pay for less than half of what the truck would deliver.
- **Rivals** wear by the same rules. They have no money: their crew replaces the worn parts during a fuel stop.

Measured with `tests/economy-live.test.ts`: the Atlas V16 over the whole 943 km in the real physics, in clear weather
with no other cars, starting with a full tank and no money. Distance and checkpoints earn $173,750.

| Driver | Average | Fuel used | Paid for fuel | Paid for parts | Left at Banff | Share spent |
| --- | --- | --- | --- | --- | --- | --- |
| Steady 100 km/h | 99 km/h | 152 L | $4,510 | $16,330 | $152,960 | 12% |
| Flat out in the player's car | 271 km/h | 829 L | $23,230 | $66,960 | $83,560 | 52% |
| Autopilot | 394 km/h | 819 L | $22,580 | $72,170 | $79,010 | 55% |

All of them bought everything on the road, at the higher price. The first new parts were due after 370 km at a steady
100 km/h and after 90 to 115 km flat out. No part passed half worn, the money never ran out, and no tank fell under 21%.
Flat out over three 15 km stretches, the ten cars burn 54 to 95 L or 334 to 343 kWh in 100 km and wear their tyres by
40 to 53% and their engine by 32 to 45%. A petrol car and an electric one that start with an empty tank or battery and
no money both get going again and pay their way within a few kilometres. With every dollar taken away as it comes in, the
autopilot still drives on for 150 km, with and without the truck, on the free 15% alone. A car with every part worn right through still
climbs an 8% grade at 43 km/h or more in the heaviest snow, and stops from 100 km/h on the same grade downhill in 270 to 405 m
(164 to 234 m with new parts).

## What a crash looks like

- Camera jolt by severity (chase view; 35% in the cockpit).
- Sparks, debris and smoke puffs from pooled instances, three draw calls at most
  (`src/render/crash-effects.ts`); smoke from the bonnet while the powertrain is over 30%
  damaged, cooling over 45%, the engine over 118 °C, or the car is totalled.
- Body deformation from the saved damage (`src/render/damage-shape.ts`): the end or side that
  took the blows crumples (up to 0.38 m nose/tail, 0.12 m doors), the bonnet buckles, a torn
  bumper hangs, bent and scraped, once an end is badly hit (`src/render/loose-bumper.ts`; its
  number plate goes with it), the wings stop at the tyres, and a corner hit over 55% leaves that wheel leaning
  and toed. The grille, lamps and trim move with the body. Stylised, not a crash simulation.

Pictures (software rasteriser, not GPU output):
`TCR_DAMAGE_SNAPSHOTS=<folder> npx vitest run tests/damage-snapshots.test.ts`.
