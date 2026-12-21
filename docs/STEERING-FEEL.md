# Keyboard steering feel

## Grip-share steering, like racing games do it, on 21 December 2026

Player report: steering was still hard to use. Measured on main bcf0c49 in the
flat-road harness (Atlas V16 and Northstar RS, 70 to 160 km/h): a held key gave
only 19 to 40% of its turn after 0.3 s, then swung the nose 12 to 67% past the
turn the car settled into (the wheel went on to full lock while the stability
assist braked the yaw back down), and a full gamepad stick took about 0.8 s to
reach 90% of its turn because the stick ran through the same slow key filter.

What racing games do for keys and thumbsticks, which have no force feedback:

- Cap the steering at the angle where the front tyres grip hardest, so full
  input is a turn at the limit, not a lock that washes the nose wide
  (Assetto Corsa Advanced Gamepad Assist, "steering limit based on the optimal
  slip angle of the front tyres"; BeamNG Advanced Steering and its
  Explanation.md).
- Self-steer: let the front wheels follow the way the car is travelling, as a
  real car's caster does, so letting go straightens the car and a slide is
  partly caught by itself (same sources; Gran Turismo 7's countersteering
  assistance).
- A short, steady key ramp with a quick return and a snap through the centre
  when the other key is pressed (Unity Input Manager Sensitivity, Gravity and
  Snap), and a light stick filter with a response curve that makes the centre
  less sensitive (Assetto Corsa steering gamma, steering filter and speed
  sensitivity).

What changed (`src/app/keyboard-steering.ts`, `src/app/input.ts`):

- Above about 50 km/h the input is a share of the front tyres' peak slip
  angle: the front wheels point along the turn the car is making, then on by
  80% of the peak slip times the input. Full input is a firm turn at about
  0.9 of the tyre grip at any speed. The peak comes from the stepVehicle tyre
  curve and the wheel loads, with the effective grip of the last physics step,
  so a wet road asks for less. Below about 22 km/h the input turns the wheels
  in proportion to full lock, as before, for parking and U-turns.
- The wheels follow the tail once it slides more than 4 degrees past normal
  cornering (80% caster self-steer), and follow the turn only while the input
  is held, so letting go straightens the car within half a second.
- As the car rotates past 90% of the yaw rate the tyres can hold in a steady
  turn, the wheel eases off, so a sudden full input does not swing the nose.
- Keys: linear ramp to full in 0.2 s up to 40 km/h, 0.5 s at 130 km/h, 0.8 s
  near 345 km/h; back to the centre in 0.1 s; the other key goes straight
  through the centre. At speed the first part of a press is gentler (input to
  the power 1.8 on the highway), so a 0.2 s tap is still a small correction.
- Gamepad: the stick follows the thumb through a 0.1 s travel filter and a
  response curve (stick to the power 1.5 after the deadzone).
- Stability assist off: a key held at full input for 0.15 s goes on to full
  lock (blended over 0.3 s), so the car can still be slid, and the yaw guard is
  off. A key that countersteers a slide never goes past the catching angle.
- Speed-sensitive steering assistance off: the key or stick drives the wheels
  directly, as before.

Harness, key held 2 s from straight-line driving (share of the settled turn):

| Car | Speed | at 0.3 s before / after | swing past the turn before / after |
|---|---:|---:|---:|
| Atlas V16 | 100 km/h | 29% / 67% | 35% / 5% |
| Atlas V16 | 130 km/h | 22% / 65% | 53% / 7% |
| Northstar RS | 100 km/h | 34% / 60% | 32% / 1% |
| Northstar RS | 130 km/h | 25% / 59% | 50% / 2% |

Gamepad, full stick at 100 km/h: 90% of the turn in under 0.3 s (was about
0.8 s). A 0.2 s key tap at 100 km/h turns the Atlas 1.7 degrees (1.3 before),
at 130 km/h 1.4 degrees (0.8 before). The harness keyboard driver holding
steady bends (both cars, 60 to 160 km/h, 0.3 to 0.85 g) missed the line by at
most 0.3 to 1.2 m, against 0.1 to 3.4 m before: closer in 10 of 12 cases, but
wider on the Atlas's 57 m bend at 60 km/h (1.2 m against 0.8 m) and the
Northstar's gentle 262 m bend at 100 km/h (0.5 m against 0.1 m). Plot:
`steering-before-after.png` with its traces, kept with the playtest evidence
for 21 December 2026. Headless only: not yet driven by a
person in a browser.

Sources:
- https://github.com/adam10603/AC-Advanced-Gamepad-Assist
- https://github.com/adam10603/BeamNG-Advanced-Steering/blob/release/Explanation.md
- https://docs.unity.com/en-us/engine/6000.7/manual/input/legacy/class-input-manager
- https://simracingsetup.com/assetto-corsa/assetto-corsa-controller-settings/
- https://www.gtplanet.net/forum/threads/what-is-countersteering-assistance.372109

The sections below describe the steering before this change.

## Tyres that peak, then slide, on 17 December 2026

Realism audit item 1. Lateral tyre force (`tyreLateralForce` in
`src/vehicles/dynamics.ts`) stays linear below 80% of the grip budget, as
before, so taps, lane changes and bends measure the same. It then rounds over
to its peak at about 6 to 7 degrees of slip. Past the peak a rear tyre falls to
95% of the peak, so a tail that has stepped out keeps going unless it is
caught; front tyres hold their peak. With falloff on the front as well (tried at
80 to 90%), full lock at speed washed the nose wide and the held-key slide fell
to 6 to 10 degrees, and with the rear at 80 to 90% neither car could catch a
25 degree slide at 130 km/h with keyboard countersteer, so both were dropped.
Each axle also loses a little grip as cornering load moves onto its outside
wheel (`axleLoadSensitiveGrip`, 10% per doubling of a wheel's share). Game
tuning, not a measured tyre.

Same flat-road harness, key held from straight-line driving, peak sideslip:

| Car | Speed | Stability on, 1 s / 2 s | Stability off, 1 s / 2 s | 25° catch at 130 km/h, assist off |
|---|---:|---:|---:|---:|
| Atlas V16 | 100 km/h | 5.2° / 5.2° | 8.3° / 18.9° | caught in 2.8 s |
| Atlas V16 | 130 km/h | 5.9° / 6.0° | 8.5° / 23.5° | |
| Northstar RS | 100 km/h | 3.9° / 3.9° | 6.8° / 13.2° | caught in 2.4 s |
| Northstar RS | 130 km/h | 4.8° / 4.8° | 8.0° / 20.5° | |

The slide angles are within a degree of the table below: the stability
assist, on by default, is still what keeps a held key from sliding the car
out. To slide, switch off Stability assistance under Driving assists in the
settings.

## Held key to full lock on 17 December 2026

Player request: A or D should turn the wheel all the way, not stop at the
angle the tyres can carry, so over-steering can slide the car out. A held
key now follows the old grip-limited response for the first part of the
press, then keeps turning to the car's full lock (with steering help on,
the speed-sensitive rack in `stepVehicle` still applies) about 0.8 s in
(`keyboardSteerCommand` in `src/app/keyboard-steering.ts`). Taps and lane
changes measure as before. A press that has countersteered a slide stays
capped at the catching angle until the key is released, so slides are still
caught. A gamepad stick keeps the grip limit.

Flat-road harness, key held from straight-line driving, peak rear slip:

| Car | Speed | Stability on, 1 s / 2 s | Stability off, 1 s / 2 s |
|---|---:|---:|---:|
| Atlas V16 | 100 km/h | 5.2° / 5.2° | 8.5° / 19.6° |
| Atlas V16 | 130 km/h | 5.9° / 5.9° | 8.7° / 24.1° |
| Northstar RS | 100 km/h | 3.7° / 3.7° | 7.1° / 14.1° |
| Northstar RS | 130 km/h | 4.7° / 4.7° | 8.2° / 20.4° |

With the stability assist on (the default) the car runs wide and the tail
steps out a few degrees; with it off a held key slides the car out.
No run spun past 45°.

## Maximum speed controls

In the start or pause menu enter a maximum speed in km/h. Clear the field
to turn the limiter off. The limiter reduces power and uses bounded braking,
including when using nitro. **L** toggles it and **+** / **−** change the
target by 10 km/h. Hold **B** or the on-screen Brake button to brake to a
stop without reversing. Holding **S** or Down Arrow can select reverse.
All keyboard controls can be rebound.

Assisted steering now holds the input ramp rate steady above 144 km/h and
uses at least 72% of nominal dry grip for the held-key turn limit. In the
flat Rapier fixture the Atlas V16 at 440 km/h reached 3.99°/s peak yaw
for a one-second press, up from 2.09°/s. At 520 km/h the result was 3.52°/s,
up from 1.71°/s. Both are test starting speeds. The fixture also checks the
Northstar RS at stock and boosted speeds and short corrections in both cars.
See `tests/top-speed-steering.test.ts`.

## Historical faster turn-in on 13 December 2026

G06.03, G08.01 and G08.06. With steering help enabled, a held key now
builds steering faster after the initial small correction. The faster ramp
starts earlier at highway speeds. Applying the highway response in town
caused four centreline crossings in the Atlas lane-change test at 50 km/h.
The final tune blends the two responses between 54 and 97.2 km/h.

The return rate increased from 10 to 12 per second. The assisted turn limit
now tapers from 85% of nominal dry grip at 54 km/h to 50% at 264 km/h.
The shared limit also applies to gamepad steering. Tyre physics are unchanged.

### Peak yaw rate in degrees per second after a 0.3 s key press

| Car | Speed | f01f4e4 | f419048 |
|---|---:|---:|---:|
| Atlas V16 | 50 km/h | 18.22 | 21.72 |
| Atlas V16 | 100 km/h | 5.24 | 8.09 |
| Atlas V16 | 130 km/h | 3.10 | 4.84 |
| Northstar RS | 50 km/h | 21.19 | 25.43 |
| Northstar RS | 100 km/h | 6.20 | 9.66 |
| Northstar RS | 130 km/h | 3.66 | 5.76 |

Run `TCR_STEERING_MEASURE=/tmp/steering.json npm test -- tests/steering-measure.test.ts`
to repeat the flat-road simulation. The [measurements](../evidence/steering-20261213/)
include lane changes, curve tracking, slides and settling time. Atlas curve
tracking RMS error at 130 km/h increased from 0.23 to 0.26 m, within the
0.4 m test limit. Human driving assessment remains open.

## Historical round 6 results

Acceptance: G06.03 (handling calibrated), G08.01 (keyboard controls), G08.06 (assists functional).
Status: measured headless only. Not yet checked by a person in a real browser.

## What was wrong

A key is either down or up, so the game decides how far the wheels turn while it is held.
Before this change, at 100 km/h a held key asked for about 11 degrees of road-wheel angle
(the original game about 15), roughly five times what the tyres can use at that speed. The
stability assist then made it worse: it pushed the car towards the yaw rate of that angle
(`speed / wheelbase * tan(angle)`, about 110 deg/s at 100 km/h), far above what grip allows,
and its sideslip term had the wrong sign. Result in the harness: a 0.2 s tap at 100 km/h
turned the car about 10 degrees and moved it nearly 3 m sideways within a second; a key
held for 1 s at 130 km/h ended in a 45 to 90 degree slide.

## What changed

- `src/app/keyboard-steering.ts` (new): a held key asks for a steady turn of at most a share
  of the car's own dry tyre grip (85 % up to 54 km/h, falling to 50 % at 212 km/h and above),
  using the car's wheelbase (neutral-steer kinematics). Below about 25 km/h that is full lock,
  so parking and U-turns are unchanged (4.7 to 4.8 m radius). The key response is progressive
  at speed, so the first part of a press turns the wheels gently: a short tap is a small
  correction, a held key still reaches the limit. Pressing the key towards a slide
  (countersteer, rear axle slipping more than 3 degrees) may always reach the angle that
  points the front wheels where the car is going, and builds up fast (7/s).
- `src/app/input.ts`: uses the above for the keyboard (`setMotion`, called by `Game.step`
  with the car's speed, sideways speed, yaw rate, wheelbase, steering lock and tyre grip).
  Release returns to centre at 10/s (was 9/s). A gamepad stick gets the same speed-sensitive
  limit but no progressive curve. With "Speed-sensitive steering assistance" switched off
  the keyboard drives the wheels directly, as before (the less-assist option).
- `src/vehicles/stability.ts` (new), used by `stepVehicle` when "Stability assistance" is on
  (the default; rivals and traffic use it too): the assist holds the yaw rate the steering asks
  for but never more than the tyres can carry (`0.9 * grip * g / speed`), and turns the nose
  back when the rear axle slides more than 4 degrees. Its yaw moment is bounded by what one
  side's brakes could do on the available grip (30 % of grip times load times half the track).
  Modelled, not sourced: a real ESC brakes single wheels; here only the resulting yaw moment is
  applied, so the assist does not also slow the car.

Limits still come from the tyre model: the keyboard share is of dry grip, so on a wet road a
held key can still ask for more than the road gives (the car then understeers and the
stability assist helps).

## How it is measured

`tests/support/steering-harness.ts` drives the real game input path: `KeyboardEvent`s on
`window` go to the real `InputController`, whose `sample()` output goes to the production
`PhysicsWorld` (Rapier, 120 Hz, `stepVehicle` with the default assists) on a flat plane. The
throttle is a harness speed hold (a stand-in for a player feathering W). Lane changes and the
curve use a simple keyboard "player": it aims at a point 1.2 s ahead, looks 0.35 s ahead on its
own yaw rate, decides 10 times a second and lets errors under about 0.25 m pass. It is crude
and the same for every build. Slides start from a settled straight run with the velocity
turned 15 degrees right of the nose and the car yawing 8.6 deg/s further out, throttle lifted.

- `tests/steering-feel.test.ts` runs it for the default car (Atlas V16, AWD) and the
  rear-drive Northstar RS at 50, 100 and 130 km/h and fails if the numbers below get worse
  (about 2 s).
- `TCR_STEERING_MEASURE=out.json [TCR_STEERING_TRACES=traces.json] npx vitest run tests/steering-measure.test.ts`
  writes the numbers (and traces); `node scripts/steering-feel-table.mjs "label=out.json" ...`
  prints these tables. The original game (8c6f1ec) and round 5 (r5-merge) were measured with
  the same harness copied into detached worktrees; the original has no `setSpeed`/`setMotion`,
  so the harness calls whichever exists.

Columns: `orig` = original 8c6f1ec, `r5` = round 5 merge, `r6` = this change; numbers after
the label are km/h. "never" = did not reach the target within the run. The lift-off row for
`orig`/`r5` is large because the car was already sliding from the 2.5 s held key before the
lift.

### atlas-v16

| Measure | orig 50 | r5 50 | r6 50 | orig 100 | r5 100 | r6 100 | orig 130 | r5 130 | r6 130 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2 s tap: heading change (deg) | 16.62 | 9.81 | 3.34 | 24.45 | 10.40 | 1.00 | 54.43 | 9.71 | 0.63 |
| 0.2 s tap: sideways 1 s after release (m) | 3.13 | 1.94 | 0.70 | 6.18 | 2.86 | 0.32 | 6.94 | 2.82 | 0.23 |
| 0.3 s tap: peak yaw rate (deg/s) | 56.3 | 42.3 | 18.2 | 50.1 | 33.8 | 5.2 | 48.7 | 27.8 | 3.1 |
| 1 s key: peak yaw rate (deg/s) | 71.3 | 67.3 | 41.2 | 64.2 | 58.2 | 17.1 | 63.2 | 54.1 | 11.3 |
| 1 s key: peak sideslip (deg) | 11.2 | 8.4 | 1.9 | 49.0 | 34.8 | 2.8 | 87.8 | 46.1 | 2.4 |
| 1 s key: yaw overshoot after release (%) | 0 | 0 | 0 | 2 | 0 | 0 | 0 | 1 | 0 |
| 1 s key: settle after release (s) | 1.21 | 1.03 | 0.60 | 2.80 | 2.61 | 0.63 | 4.00 | 3.63 | 0.63 |
| lane change 3.7 m: time to within 0.3 m (s) | never | never | 2.62 | 9.35 | 8.64 | 2.42 | never | never | 4.83 |
| lane change: overshoot (m) | 0.71 | 0.00 | 0.07 | 1.17 | 0.86 | 0.26 | 1.19 | 0.07 | 0.38 |
| lane change: weaving crossings after arriving | 8 | 0 | 0 | 2 | 2 | 1 | 1 | 0 | 2 |
| lane hold after 6 s: RMS error (m) | 0.38 | 0.58 | 0.01 | 1.07 | 0.42 | 0.17 | 0.73 | 0.71 | 0.12 |
| 1000 m curve: RMS / max lateral error (m) | 0.44 / 0.86 | 0.40 / 0.78 | 0.08 / 0.13 | 0.67 / 1.36 | 0.24 / 0.66 | 0.08 / 0.10 | 1.29 / 2.66 | 0.39 / 0.67 | 0.23 / 0.28 |
| 15 deg slide, no keys: recovered after (s) | 0.37 | 0.37 | 0.29 | 0.79 | 0.79 | 0.51 | 1.14 | 1.13 | 0.63 |
| 15 deg slide, countersteer taps: recovered (s) | 1.10 | 0.99 | 0.69 | never | 2.32 | 0.86 | never SPIN | 3.30 | 0.99 |
| lift-off in a held turn: sideslip change (deg) | 33.73 | 29.00 | 1.04 | 65.38 | 72.88 | 0.05 | 43.51 | 68.29 | 0.02 |
| Full lock at 10 km/h: turning radius (m) | 4.7 / 4.8 / 4.8 (all speeds) |

### northstar-rs

| Measure | orig 50 | r5 50 | r6 50 | orig 100 | r5 100 | r6 100 | orig 130 | r5 130 | r6 130 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0.2 s tap: heading change (deg) | 16.31 | 9.88 | 3.52 | 34.24 | 10.44 | 1.06 | 77.54 | 9.65 | 0.66 |
| 0.2 s tap: sideways 1 s after release (m) | 3.38 | 2.15 | 0.79 | 7.80 | 3.53 | 0.39 | 8.23 | 3.65 | 0.29 |
| 0.3 s tap: peak yaw rate (deg/s) | 58.6 | 47.8 | 21.2 | 50.6 | 41.0 | 6.2 | 50.3 | 34.5 | 3.7 |
| 1 s key: peak yaw rate (deg/s) | 74.5 | 67.8 | 44.6 | 68.5 | 62.6 | 18.4 | 69.1 | 59.7 | 12.2 |
| 1 s key: peak sideslip (deg) | 9.5 | 5.3 | 0.9 | 53.0 | 37.6 | 2.1 | 88.5 | 78.0 | 1.9 |
| 1 s key: yaw overshoot after release (%) | 0 | 0 | 0 | 1 | 1 | 0 | 0 | 0 | 0 |
| 1 s key: settle after release (s) | 0.98 | 0.77 | 0.51 | 2.53 | 2.51 | 0.52 | 2.81 | 4.00 | 0.52 |
| lane change 3.7 m: time to within 0.3 m (s) | 8.51 | 9.53 | 2.42 | never | never | 2.47 | never | never | 4.45 |
| lane change: overshoot (m) | 0.64 | 0.78 | 0.09 | 3.72 | 1.19 | 0.18 | 1.16 | 0.82 | 0.33 |
| lane change: weaving crossings after arriving | 3 | 4 | 0 | 1 | 1 | 1 | 4 | 2 | 2 |
| lane hold after 6 s: RMS error (m) | 0.63 | 0.25 | 0.04 | 2.80 | 0.49 | 0.12 | 1.13 | 1.00 | 0.10 |
| 1000 m curve: RMS / max lateral error (m) | 0.40 / 0.82 | 0.36 / 0.73 | 0.05 / 0.08 | 2.07 / 4.32 | 0.42 / 0.76 | 0.05 / 0.07 | 2.45 / 6.21 | 0.29 / 0.62 | 0.14 / 0.17 |
| 15 deg slide, no keys: recovered after (s) | 0.33 | 0.33 | 0.25 | 0.72 | 0.72 | 0.47 | 1.04 | 1.03 | 0.56 |
| 15 deg slide, countersteer taps: recovered (s) | 0.98 | 0.88 | 0.63 | 5.45 | 1.51 | 0.76 | 5.31 | 1.98 | 0.82 |
| lift-off in a held turn: sideslip change (deg) | 35.73 | 29.58 | 0.97 | 53.11 | 69.27 | 0.05 | 28.48 | 54.70 | 0.01 |
| Full lock at 10 km/h: turning radius (m) | 4.7 / 4.7 / 4.7 (all speeds) |

Plot (headless data, not game footage): `playtest/2026-12-13-round-6/steering/keyboard-steering-before-after.png`
in the project files: yaw rate and sideslip for a key held 1 s at 130 km/h, and the path after a
0.2 s tap at 100 km/h, for all three builds.

## Other checks

- Faster cars and speeds (ad hoc, same harness): at 200 and 280 km/h a held key still turns
  (5 and 3 deg/s after 1 s) without sliding (peak sideslip under 3.1 degrees after 2.5 s held);
  round 5 spun. The crude player's lane change at 200 km/h takes about 5 s with 0.5 to 0.7 m
  overshoot, and at 280 km/h it does not settle within 0.3 m inside 10 s (about 1 m overshoot).
- With the stability assist off, countersteer taps catch a 25 degree slide at 130 km/h in under
  3 s for both cars (tested); round 5 spun the Northstar RS in that case.
- Rivals use the same dynamics: on the curved fixture of `tests/physical-agents.test.ts` the
  peak lane error went down for all ten cars (for example Atlas V16 0.61 to 0.56 m, Aurora E
  0.77 to 0.70 m). The Hope through-drive passes (arrived with 28.10 m to spare, zero
  impacts, four wheels down at every seam), both Highway 1 leg drives pass with zero impacts,
  and the stage-2 race (`TCR_LEG_RACE`) gives the same result as round 5 (zero impacts,
  rivals seen at the start, same finish time).

## Not checked

- No real browser or real keyboard: key repeat, frame pacing and how it feels to a person.
- Gamepads and steering wheels.
- Wet, snow and gravel surfaces in the harness (only dry grip was measured).
