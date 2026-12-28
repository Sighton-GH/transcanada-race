# Civilian traffic and fictional pursuit actors

## Scope and status

This increment connects ordinary civilian cars, vans and trucks and original fictional police sedans to the same Rapier world, suspension, tyres, drivetrain, damage and resource integrator used by the player. It adds persistent aircraft motion and complete ground/aircraft replay poses. The source route, lane inventory, ordinary vehicle art, audio and browser performance retain their separate mandatory release gates. No G09/G10/G11/G16/G26/G30/G31/G32 completion is claimed by these unit results.

The eight NPC definitions are separate from the ten-car player garage: `traffic-sedan`, `traffic-estate`, `traffic-van`, `traffic-truck`, `police-sedan`, `police-electric`, `police-interceptor` and `police-motorcycle`. Their dimensions and engineering parameters are explicitly original estimates, not manufacturer or real-agency specifications. They are not hypercars disguised as ordinary traffic.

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

Police IDs and aircraft IDs never recycle within a run. Ambient fictional patrols and requested responses enter only when an unobstructed source-road position exists beyond visibility. There are no hidden player-distance acceleration multipliers. Response demand has no difficulty cap. The shared physics body budget applies to everyone. A deferred actor is not treated as physically present. Disabled visible vehicles remain where physics left them. Withdrawal and retirement happen through continuous motion and outside the local visible region, with history records.

The save validator checks finite values, known model/role pairs, supported vehicle definitions, unique actor IDs, lane/direction, histories, motion/resource bounds and aircraft state. A world actor cannot reuse a racer/player identity. The renderer map and Rapier handles are never serialized. Snapshot synchronization does not advance actor time or stopped-time counters. Reset releases every registered body before the campaign is replaced and also works after an interrupted tick.

## How busy the road is

`src/ai/traffic-density.ts` gives vehicles per kilometre each way by place (32 to km 70, 18 on the rest of the Fraser Valley freeway, 2.5 in the canyon and the mountains, up to 10 within 9 km of the larger towns), times the share for the hour (1.15 and 1.25 in the two rush hours, .22 to .3 at night), times a share for the device (1 with twelve processor cores or more, .8 with fewer, .5 with four or fewer, .4 on a phone), times a share for the graphics level (.5 at Minimum, .7 at Low). Engineering estimates, not counts. `stepTraffic` brings in as many vehicles a second as the player's speed and that density ask for, so the road is as full at 400 km/h as at 100. Nobody appears within the view, right in front of a racer or beside one. Ordinary traffic leaves up to six physics bodies free for racers and police that are on their way.

A new drive finds the road as full as that, within view too and on both sides (`fillRoad`), clear of the grid and the player by 60 m. After that nobody appears within view.

No more vehicles come in than would find a body among the 31 (52 with twelve processor cores or more, `deviceBodies`), after the racers and police round the player. When fewer than 8 are left, those driving away from the player give theirs up as soon as they are out of sight (700 m), or 300 m behind a moving player; one that has none by then leaves unseen. Oncoming cars on a divided road stand on the other carriageway's own surface, which the leaning race frame puts up to 1.1 m above or below ours (`levelAcross`).

## Far traffic without bodies

`src/ai/far-traffic.ts`. A civilian vehicle that `needsPhysics` says nobody can touch or look at closely has its Rapier body switched off (`PhysicsWorld.coastAgent`) and a `Coaster` moves its state along the road: the same lane, headway, bend and stop rules (`routeFollowingControl`, asked ten times a second), speed and place across the road worked out 120 times a second, and the height and tilt it had on its wheels kept to the millimetre. The road's direction and slope change in one step at each surveyed point, so the `Coaster` eases them over 8 m on either side, and drives its own lane's length in a bend rather than the middle's. It reads the road every two metres or so and glides between, within a centimetre, and never across a surveyed point, so its height stays exact. `wakeAgent` puts the body back there at its speed. Fuel, distance and wheel turn go on. Unseen civilians without a place move the same way. Rivals, police, wrecks and cars off their lane always have bodies, with one exception: an oncoming vehicle going over to or from its own carriageway where a two-way road opens into a divided one (`crossesOver`).

## Closed lanes

`chooseRacingLane` (`src/ai/rival-lanes.ts`) takes `closed`: stretches that are shut, from and to along the road and the strip across it. A rival leaves such a lane as soon as there is room, never moves into one, never borrows an oncoming lane that is shut, and otherwise waits 12 m before it.

## Wanted level

A moving patrol remembers speeding it saw, even when sight is lost during its reaction. Both moving and parked units use the limit at their position plus a tolerance of 3, 0.5 or 0 km/h (Relaxed, Balanced, Relentless). Reports from other drivers build a record more slowly. The first dispatch needs 4, 3 or 2 offences respectively. Each additional 3, 2 or 2 requests another unit, up to 6, 9 or 12. The physical and save budgets remain in force. The last responding unit leaving ends the active chase. The HUD counts responding units separately from requests.

A witnessed impact caused by the player counts from 2 m/s change in speed, with three seconds between counts. At 13.75 m/s it counts as ramming. Leaving by over 100 m without stopping can add hit and run. Other reports cover wrong-way driving, evasion, a close merge that forces braking or a swerve, passing outside the road or in opposing lanes, entering a closure and sustained close following. For vehicle pairs the approach speeds along the contact normal before collision resolution determine responsibility. This is a physical approximation, particularly for side swipes. Older inputs without that information use contact side.

## Who answers, how soon and what each unit does

`src/ai/police-driving.ts`. Every unit has its own engine, tyres and brakes; none is ever faster than its own car.

| | Relaxed | Balanced | Relentless |
| --- | --- | --- | --- |
| First extra unit after the call (2 s for a car slower than 90 km/h) | 10 s | 6 s | 3.5 s |
| Between later ones | 12 s | 7 s | 5 s |

Later intervals scale up on open roads and down to 60% under helicopter guidance. Ambient patrol spacing averages 3 km in the city and town centres, 8 km in the valley and 32 km on open road before placement checks. Each unit has a seeded deadline within 10% of 60, 120 or 200 seconds. After first sight the search lasts up to 18, 28 or 45 seconds. Withdrawing units wait 20–35 seconds before responding again. Relaxed uses ordinary cars and earlier braking. Relentless asks for fast cars from the first call.

- **Which car.** Patrol cars (230 to 245 km/h) for an ordinary chase; the interceptor (345 km/h, as fast as the slowest player car) once the player passes 187 km/h or the heat passes 50. A motorcycle (290 km/h) for one unit in three at most, and only with road grip of .65 or more.
- **How they stop a car.** See the next section.
- **Riders** follow and watch, may use the gaps between lanes, and never put themselves in front of a car.
- **Lost.** A unit more than 900 m behind a car it cannot match drops out, and one further along takes over.

## How they stop a car

`src/ai/police-tactics.ts` holds the parts, speeds and values; `world-actors.ts` places the units. The **response level** (`responseLevel`, 1 to 5) follows the pressure of the chase, which the offences on record hold up. The status line shows it.

| Level | From heat | What comes | Units: Relaxed, Balanced, Relentless |
| --- | --- | --- | --- |
| 1 | 25 | patrol cars | 1, 1, 1 |
| 2 | 40 | more of them, motorcycles; one slows down in front | 2, 2, 3 |
| 3 | 55 | fast cars, the helicopter; two in front (Relentless three) | 3, 4, 5 |
| 4 | 70 | vans in blockades, spike strips | 4, 6, 8 |
| 5 | 85 | tactical trucks and armoured carriers in blockades | 6, 9, 12 |

While nobody sees the car the level comes down in steps, one every quarter of the escape time, to 1; at the end of it they give up.

- **From both sides.** Units come by turns from behind and from further along the road, 830 m away or more and never in view. The first comes from behind.
- **Behind** (`behindMps`): one on the tail, .4 to .8 s back, the next two beside the car, the others queued. With nobody in front that the car reaches within eight seconds, and two or more behind, the nearest drives past to get there.
- **In front** (`aheadMps`): a unit waits on the shoulder until the car is near (`meetM`), pulls out, lets it come up and then slows down with it (.9, 1.5 or 2.2 m/s²), never faster than the car behind could brake at half its grip. The one in the car's own lane leads; the next takes the lane beside it, 34, 26 or 17 m further on, which is the way through. No more than all lanes but one.
- **Stopped.** Units in front back up to the car and shut it in; after 8 to 14 s it is caught.
- **Blockades** stand 1 km ahead or 13 s of driving, on open, straight and level road that is loaded: a heavy vehicle in every lane but one, turned a little, and a patrol car on the shoulder. On a two-way road only their own side is shut. Neither the player nor a racer is ever nearer to a new one than the distance it needs to stop (`warningDistance`, by speed and grip). Racers brake for it and go through the open lane at 50 km/h, one behind the other (`passage`). **Strips** are 2.7 m wide, lie across one lane and are pulled in once the car has passed. Heavy vehicles do not race: once passed they clear the road.
- **Way out.** Another lane, the gap between two cars side by side, speed, or getting out of sight. Tests hold that no moment shuts the whole road.

## Crash scenes

`src/ai/incident.ts`, `crew-motion.ts`. A driver whose car is damaged, or who feels a knock that changes the player's speed by 1.2 m/s, stops for it: hazard lights on, on to the shoulder at walking pace if the car still drives, where it stands if it does not.

- **Who comes.** A patrol car always; an ambulance from 8% damage, a fire engine from 23%, a tow truck when the car is hurt by more than 12%. They set off 850 m away or more, never in view, and take about 50 s.
- **Where they stand.** Ambulance, fire engine and patrol car behind the wreck, 20, 33 and 46 m back, on the shoulder. Whoever is parked there already, the player too, is passed in the lane at 36 km/h; where that leaves no 30 m to pull in, police and firefighters stop behind the parked car.
- **What they do.** Out of the door, to the wreck, 9 s of work, back. Two medics bring the patient to the rear doors on a stretcher; a firefighter pulls a hose; the driver who was hit waits beside the car. They step back from a car that comes too near. An officer farther than 58 m away stays at the patrol car.
- **The tow truck** goes past, stops 27 m in front of the wreck, and waits until the patient is in the ambulance. The bed tilts and a winch draws the car on to it (14 s and more by the distance); the load is part of the truck's body, with its weight. It drives off when nobody is coming. A wreck stands until then, up to four minutes. Lorries are still winched to the shoulder, and one that will not move is taken apart behind screens.
- **A car hurt less** drives on once the police are done.
- **Other drivers** (`chain.ts`) pass a scene beside their lane at 60% of their usual speed, 70 km/h at most. In a queue a lorry leaves 15 m, and they start again one after another. Stuck behind something that stands, a driver takes a smaller gap in the next lane after 3 to 9 s.

The player who drives on for 100 m gets a hit and run on record: the driver who was hit has seen it and reports it, with no police about too. A lorry that hits something hard at more than 60 km/h loses up to four pieces of its load, which stay on the road and in a save.

## Fictional pursuit causality

`nearbyPursuers` is measured from actual promoted police bodies. A counting unit must be active, close to the player's physical vehicle, on a compatible vertical level, moving slowly and visible through a Rapier ray query. Capture additionally requires sustained low player speed in the existing difficulty state machine. Requested-unit counters, helicopters and budget-blocked logical units cannot capture the player.

Actual nearby patrols may observe sustained fictional race pressure. This is a game mechanic, with no real agency identity, communications, location-specific operational data or instructions for evading real police. No event rewards injury, collisions or harm to bystanders.

## Aircraft controller

The original fictional aircraft uses bounded continuous acceleration, horizontal speed, climb rate, rotor phase and finite fuel. It follows a target using motion, never a transform jump or a player catch-up multiplier. It previews verified terrain, brakes at unknown coverage and resolves an actual terrain contact along the current motion segment. Missing terrain does not fabricate a ground height or cause indefinite climbing. Departure returns the existing aircraft toward its origin; it is removed only outside visibility. A Rapier line-of-sight query determines tracking/searchlight eligibility. It has no ground-capture authority. Limits: 92 m/s, 6 m/s2, 11 m/s of climb, a view of 900 m. It arrives already flying, keeps a car at 250 km/h in view and loses one at 430. Its ground comes from the mapped terrain, then a ray at the loaded ground, then the valley's shape, because the terrain grid covers only the start. A tunnel hides the player from it. The next one comes 45 s after one is lost.

### Lamps

For anything that lights the road from them, in metres from the ground under the middle of the vehicle (x right, y up, z forward):

- police car: light bar at (-.16 w, h + .13, -.1) blue and (.16 w, h + .13, -.1) red, for its width w and height h;
- motorcycle, before its lean: headlamp (0, .86, .92), blue and red at (-.2 and .2, .98, .72) and (-.07 and .07, 1.24, -1.0), tail lamp (0, .82, -1.1);
- helicopter: searchlight from .8 m under its centre. Its beam in the air is drawn only when it is dark.

Tail lamps and flashing lamps are drawn at any distance; other small parts are left out from 35 m.

This is a cinematic aircraft motion controller, not a validated full helicopter aerodynamic simulation. Actual model proportions, animation, lighting and rotor/siren audio need in-browser audiovisual inspection before their gates can close.

## Replay

Recorded ground actors include model/role, full transform, paint, lights, steering and wheel state. Ordinary traffic and police with nothing broken are recorded without damage and service state (`braking` keeps the brake lamps), and numbers are kept to a tenth of a millimetre, so a busy road leaves about twice the seconds in the 8 MB a replay may take. Optional aircraft frames include position/velocity, heading/bank, rotor rate/angle, mission phase and searchlight/visibility. Interpolation preserves continuous rotor revolutions instead of choosing a misleading shortest-angle direction. Imported aircraft and model data are validated. Recorded frames are detached from the authoritative campaign.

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

### Roadside speed checks

Half the seeded ambient draws try to park ahead. Only a full outside shoulder with room for the car and clearance from the lane qualifies. The patrol avoids ramps, decks, closures, steep grades and median transitions. Otherwise the car drives on patrol. The map and autopilot omit parked units, though the car is visible in the world.

A parked unit with a clear view checks the forward crossing of its position between two physics samples, interpolating the speed at the line. A clear approach within the last 0.15 seconds can cover momentary masking at the line. Speed above the local threshold activates that same car and its lights on the crossing step. The driver sees both speeds in km/h. A legal pass leaves the patrol parked. A separate incident or radio call can still draw a response.

An officer standing beside a check needs 1.8 seconds to board. The unit yields before merging. Speeding civilian vehicles and rivals can also be pursued. A driver in the outside lane can pull onto a clear, wide paved shoulder with an officer close behind and stop for three seconds. These orders are recomputed during driving. Each observed serious impact can extend a unit’s deadline by five seconds up to 110% of nominal duration.

An oncoming responder has six seconds after reacting to find a safe turn once passed. It can brake, cross, reverse and pull into the player's direction after the pass. This requires a clear gap, a wide undivided road away from structures, junctions and closures, adequate grip and a promoted body. The tyres turn the car. Its route direction changes once the heading is aligned. On a divided or obstructed road the unit continues away.
