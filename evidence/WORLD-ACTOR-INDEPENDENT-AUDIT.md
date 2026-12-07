# Independent world actor physics audit

## Scope

This audit supplements the existing actor lifecycle tests with a real sloped collision mesh built by the runtime road builder, long unseen travel across a grade change, exact promotion into Rapier, and an aircraft approaching an unavailable terrain boundary. The road is an explicitly synthetic 12% grade adjoining a level section. It does not establish Canadian geography, final traffic behavior, browser performance, visual quality or release acceptance.

The initial tests reproduced three defects. The raw failures and source hashes are preserved in `world-actor-independent-tests-before.json` and `world-actor-independent-before-repair.json`. The repaired checks, measured values and current source hashes are in `world-actor-independent-tests.json` and `world-actor-independent-audit.json`.

## Confirmed defects

### Along-road speed was also applied as full horizontal speed

`stepVehicle` added the entire forward speed to X/Z while also adding its uphill sine component to Y. On a 20% grade, one fixed tick with an expected along-road displacement of 0.1665121711 metres instead travelled 0.1696841165 metres in three dimensions. This creates extra map distance and inconsistent elevation when a vehicle is simulated outside the near rigid-body area.

The horizontal forward speed now uses `speed * cos(grade)` while the vertical component uses `speed * sin(grade)`. The same test now measures the expected three-dimensional displacement exactly at floating-point precision. Rapier remains authoritative for near motion and continues to use `integrateMotion: false`.

### Unseen actors retained stale pitch and accumulated height error

The manager previously yaw-rotated the previous quaternion without transporting it through source-road pitch changes. A sedan travelling from a 12% incline to a level section retained about 6.84 degrees of pitch and accumulated **0.427264 metres of clearance error** over the 40-second fixture.

The far manager now applies the actual source-road height delta while preserving the previous clearance offset. It rotates the previous orientation by the road-grade delta around the new heading's right axis, retaining the existing roll/pitch offset. Actual X/Z motion remains the output of the shared vehicle force model and route-following controller. Rejected implausible route projections are not used to introduce a height correction. This continuous road-profile constraint applies only to unseen far integration; near actors continue through Rapier without transform resets.

Both travel directions are now tested with a deliberate **18 mm clearance offset and 0.035-radian roll offset**. After 40 seconds and a grade transition, maximum clearance drift is approximately `2.84e-12 m`; the forward and right body axes match the expected new road pitch and retained roll. Fuel, elapsed time and the existing vehicle state continue through the simulation.

Each civilian is then promoted into an actual Rapier body. Its full vehicle state is exactly equal before the first shared physics tick. After that tick all four wheels have real contact, damage is unchanged, elapsed time advances by exactly one 1/120-second step, and the position changes only by approximately 0.205–0.211 metres of normal travel. The fixture explicitly relocates the **player** to bring the civilian into range; it never relocates the civilian during migration.

### Aircraft terrain preview was shorter than its braking distance

At the declared 55 m/s maximum speed and 3.5 m/s² acceleration limit, ideal braking distance is approximately 432 metres. The old four-second preview covered only 220 metres. An aircraft starting from rest, accelerating normally toward a finite source-coverage edge, crossed **213.207 metres beyond the edge** before stopping.

Preview now covers physical stopping distance plus a response margin and a fixed 25-metre coverage buffer. The buffer is checked in the target direction even at rest, preventing repeated acceleration into the edge. Flight still decelerates through the same bounded acceleration; no position clamp, instantaneous stop or invented terrain height was added.

In the same 70-second fixture with a 1,000-metre boundary, the aircraft now stops at approximately **975.016 metres**. Its maximum measured speed is 54.832 m/s and its maximum horizontal acceleration remains 3.5 m/s². This proves the feasible boundary approach used by the fixture. It does not assert that an arbitrary corrupted or physically unrecoverable initial aircraft state can stop inside coverage.

## Reproduction

```sh
TCR_WRITE_WORLD_ACTOR_AUDIT=1 TCR_WRITE_WORLD_ACTOR_BENCHMARK=1 node_modules/.bin/vitest run tests/world-actor-audit.test.ts tests/world-actors.test.ts tests/vehicle-physics.test.ts tests/physical-agents.test.ts --reporter=json --outputFile=evidence/world-actor-independent-tests.json
node_modules/.bin/tsc --noEmit
node_modules/.bin/eslint tests/world-actor-audit.test.ts src/vehicles/dynamics.ts src/ai/world-actors.ts src/ai/helicopter.ts
```

The focused regressions supplement rather than replace the packaged-route, actual browser, visual, adversarial and performance audits. Far actors still use a road-constrained reduced motion model; this evidence must not be presented as full six-degree-of-freedom far simulation or final pursuit acceptance.
