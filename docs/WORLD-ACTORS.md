# Civilian traffic and fictional pursuit actors

## Scope and status

This increment connects ordinary civilian cars, vans and trucks and original fictional police sedans to the same Rapier world, suspension, tyres, drivetrain, damage and resource integrator used by the player. It adds persistent aircraft motion and complete ground/aircraft replay poses. The source route, lane inventory, ordinary vehicle art, audio and browser performance retain their separate mandatory release gates. No G09/G10/G11/G16/G26/G30/G31/G32 completion is claimed by these unit results.

The six NPC definitions are separate from the ten-car player garage: `traffic-sedan`, `traffic-estate`, `traffic-van`, `traffic-truck`, `police-sedan` and `police-electric`. Their dimensions and engineering parameters are explicitly original estimates, not manufacturer or real-agency specifications. They are not hypercars disguised as ordinary traffic.

## Runtime contract

`WorldActorManager` receives the existing `PhysicalAgentCoordinator`, `WorldRoute` and a verified terrain-height sampler. The stable `scene` object has a `ground` map and optional `helicopter`. The ground map includes only actors that currently have a real shared-world rigid body; unpromoted/budget-blocked logical actors are never rendered as collisionless substitutes.

Each ground descriptor contains its stable ID, role, original model, actual `VehicleState`, chainage, lane/direction, lifecycle status, emergency lights and animation phase. The aircraft descriptor contains actual world position and velocity, heading, bank, rotor phase/rate, mission phase, searchlight and measured line of sight. Render coordinates can be rebased independently; saved coordinates remain metre doubles in the source world's stable frame.

The fixed 120 Hz integration order is:

1. `worldActors.beforePhysics(campaign, context)` registers persistent actors, converts newly streamed traffic outside visibility, controls response lifecycle and prepares targets.
2. `physicalAgents.prepare(rivals, context)` finalizes promotions/demotions and applies controls to near bodies.
3. `physics.step(playerInput, environment, 1/120)` advances all shared bodies exactly once.
4. `physicalAgents.finish(rivals, context)` reads actual near poses and resources.
5. `worldActors.afterPhysics(campaign, context, 1/120)` advances only actors that are still far, mirrors actual civilian telemetry, computes physical presence/visibility and advances the aircraft.
6. `stepCampaign(..., { physicalRivalIds, managedTrafficIds })` excludes already advanced actors from coarse integration.
7. `physicalAgents.synchronizeFar(rivals)` retains the established far-rival path. World actors opt out of that route transport because their shared planar integrator has already advanced actual x/y/z and steering.

Ground controls use route curvature, grade, grip, bounded acceleration requests, headway and source lane direction. The manager rejects implausible chainage projection jumps without moving the rigid body. Near/far/near migration preserves resources, history, damage and full state. No routine driving code calls rigid-body `setTranslation` or `setRotation`.

## Persistent state and lifecycle

`CampaignState.worldActors` is an optional, backwards-compatible v1 extension. It records the complete ground actor states, aircraft state, seeded identity counters, dispatch cooldowns and bounded histories. Legacy saves remain readable. Existing saved actor poses are reused; newly converted legacy logical traffic is materialized only outside visibility.

Civilian actors retain their existing traffic IDs. Their full `VehicleState` is authoritative and the old scalar traffic fields are mirrors. `managedTrafficIds` prevents the coarse traffic system from consuming energy or advancing distance a second time.

Police IDs and aircraft IDs never recycle within a run. Ambient fictional patrols and requested responses enter only when an unobstructed source-road position exists beyond visibility. There are no hidden player-distance acceleration multipliers. Response counts remain bounded by the selected fictional difficulty, while the shared physics body cap applies to everyone. A deferred actor is not treated as physically present. Disabled visible vehicles remain where physics left them. Withdrawal and retirement happen through continuous motion and outside the local visible region, with history records.

The save validator checks finite values, known model/role pairs, supported vehicle definitions, unique actor IDs, lane/direction, histories, motion/resource bounds and aircraft state. A world actor cannot reuse a racer/player identity. The renderer map and Rapier handles are never serialized. Snapshot synchronization does not advance actor time or stopped-time counters. Reset releases every registered body before the campaign is replaced and also works after an interrupted tick.

## Fictional pursuit causality

`nearbyPursuers` is measured from actual promoted police bodies. A counting unit must be active, close to the player's physical vehicle, on a compatible vertical level, moving slowly and visible through a Rapier ray query. Capture additionally requires sustained low player speed in the existing difficulty state machine. Requested-unit counters, helicopters and budget-blocked logical units cannot capture the player.

Actual nearby patrols may observe sustained fictional race pressure. This is a game mechanic, with no real agency identity, communications, location-specific operational data or instructions for evading real police. No event rewards injury, collisions or harm to bystanders.

## Aircraft controller

The original fictional aircraft uses bounded continuous acceleration, horizontal speed, climb rate, rotor phase and finite fuel. It follows a target using motion, never a transform jump or a player catch-up multiplier. It previews verified terrain, brakes at unknown coverage and resolves an actual terrain contact along the current motion segment. Missing terrain does not fabricate a ground height or cause indefinite climbing. Departure returns the existing aircraft toward its origin; it is removed only outside visibility. A Rapier line-of-sight query determines tracking/searchlight eligibility. It has no ground-capture authority.

This is a cinematic aircraft motion controller, not a validated full helicopter aerodynamic simulation. Actual model proportions, animation, lighting and rotor/siren audio need in-browser audiovisual inspection before their gates can close.

## Replay

Recorded ground actors include model/role, full transform, paint, lights, steering and wheel state. Optional aircraft frames include position/velocity, heading/bank, rotor rate/angle, mission phase and searchlight/visibility. Interpolation preserves continuous rotor revolutions instead of choosing a misleading shortest-angle direction. Imported aircraft and model data are validated. Recorded frames are detached from the authoritative campaign.

The runtime recorder now collects only genuinely promoted rival/world bodies, preventing hidden logical actors from appearing as replay ghosts. Complete scene quality and photo output still require actual browser evidence.

## Executed evidence — 7 December 2026

`tests/world-actors.test.ts` executed **15 passing tests** using actual Rapier and explicitly synthetic closed geometry. Cases cover:

- Civilian conversion, ordinary-model identity and exactly-once physics/resource integration.
- Oncoming lane direction and absence of routine body transform writes.
- Actual near/far/near migration with bounded position continuity and persistent resources/damage.
- Full save/reload state and snapshot synchronization without advancing authority.
- Sustained reachable capture, blocked line of sight, different elevation, and absence of capture from requested counts/aircraft/budget-blocked units.
- Offscreen dispatch, finite response count, disabled-body retention and interrupted-tick cleanup.
- Strict corrupt actor/model/aircraft rejection.
- Continuous aircraft limits, finite fuel, unknown terrain, detached recorded poses and rotor interpolation.
- A bounded 32-body full-manager CPU fixture and complete cleanup.

Raw test results: `evidence/world-actors-tests.json`.

Raw measured CPU evidence: `evidence/world-actors-benchmark.json`. At recorded base commit `864e3ae6b712dba2989d264c5a6d3b8b1a35dc3a`, with the source hash retained in that artifact, the Node/AMD EPYC fixture measured 600 fixed ticks after warmup with 32 actual bodies:

| Metric | Observed fixed-step CPU time |
|---|---:|
| Median | 1.019 ms |
| p95 | 1.932 ms |
| p99 | 2.476 ms |
| Maximum | 6.309 ms |

This measurement includes the manager, navigation, campaign bookkeeping and actual Rapier. It excludes rendering, browser scheduling, a real terrain mesh, GPU work, streaming and a long memory soak. It does not establish desktop FPS or G16.

Executed command:

```sh
TCR_WRITE_WORLD_ACTOR_BENCHMARK=1 npx vitest run tests/world-actors.test.ts --reporter=json --outputFile=evidence/world-actors-tests.json
```

The broader regression command passed **86 tests across six files**, reported duration **2.41 seconds**:

```sh
npm run typecheck
npx vitest run tests/world-actors.test.ts tests/campaign-narrative.test.ts tests/campaign.test.ts tests/campaign-traffic.test.ts tests/storage.test.ts tests/runtime-ui.test.ts
```

Scoped ESLint also passed. Typecheck passed with the renderer's `setWorldActors` interface present. These observations describe development source during this increment; rerun the exact committed candidate in CI and in real browsers before changing release-gate status.

## Remaining defects and required follow-through

- Source-backed complete lane/intersection/town graphs and real overtake/merge behavior remain open; default two-way lanes are engineering assumptions.
- Far rival navigation still uses the older chainage planner and does not yet share the world actors' curvature-aware planar path integration. G09 remains open.
- Actual ordinary vehicle/helicopter scene implementation and browser captures are the renderer integrator's parallel work. Passing physical tests does not establish visual quality.
- The previous audio module emitted siren/rotor cues from heat rather than physical actor presence. The next audio increment must replace those cues with bounded positional actors, preserve independent controls and supply real audio capture/audition evidence.
- Browser software-rendering stalls are an independent observed failure. The 250 ms safety pause must not be weakened to disguise them, and this CPU-only fixture does not resolve that failure.
- Full-route streaming, traffic merge interactions, all-season behavior, extended memory/lifecycle runs and exact-candidate browser persistence remain mandatory unclosed checks.
