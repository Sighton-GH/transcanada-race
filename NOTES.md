# Pack 2 • handoff

Source starts at 295e8ffd. The no-drive brief permits TypeScript only. Tests are written and unrun. Use a fresh page for each comparison. The original settings remain the default. Clear the query for old recordings. Choose one letter per feature in src/trials/pack-2.ts.

    ?try=traffic:f,contact:b,damage:a,shape:b,props:c,rescue:a,police:a,walls:b,haul:a,handling:c,cabin:a,people:a

Add cinema:a to skip wreck slow motion. Earlier checkpoint notes are historical. Checkpoint 32 had a variable shadowing error fixed in the next revision.

| Job | Code and switches | Status and first review |
|---|---|---|
| 1 Traffic | ai/far-traffic, physical-agents, world-actors, world/carriageway. a exact memo, b table, c 15 Hz, d 10 Hz with table, e adds bend cache, f shares vertical curvature for grade-limited drivers | Implemented. Measure 60 vehicles against 1.5 ms and compare lane tapers. |
| 2 Contact | app/physics-world, barrier-run, vehicles/contact, damage. contact a friction, b rounded and joined, c damped. damage a energy, b impulse | Implemented trials. Check repeat hits and 10°/30° transitions. Trial b joins mixed and independent barrier surfaces across streaming anchors within 3 mm. Destructible facades keep separate identities. |
| 3 Damage | render/car, damage-shape, crash-effects, vehicles/garage-damage, race/replay, app/game and crash-sequence. shape a corners, b grid | Implemented. Check saves and garage after repair. Player and physical agent wheels and bumpers use independent bodies within 600 m of the physics origin. Saved poses resume asleep. Detached wheels lose ground support. Far vehicles keep saved poses until promotion. |
| 4 Props | scene-body, scene-impact, road-scenes, tree-landing, tree-colliders, land-solids. a bodies, b supported tipping, c pinned signs and tree hinges | Implemented trials. Check tile eviction and slopes. Trial c uses solver joints for trunks and posts. Trial b uses oriented box contacts with roll locked. Check slopes and oblique hits. |
| 5 Rescue | ai/incident, pursuit, physical-agents, world-actors, car-winch, vehicle fleet. rescue a | Implemented. Check response in blocked lanes, hit-and-run, visibility and tow tension. Dispatch retries both approaches. Blocked access triggers a roadside winch. Shoulder retirement requires clearance and distance. Enclosed wrecks use screened recovery. |
| 6 Pursuit | ai/police-driving, roadblock, world-actors, pursuit, car-strip, road-models, road-vehicles. a coordinated, b local | Implemented. Heat 75/85/95 calls van, tactical and armoured units. Strip at 80 lasts up to 65 s. Check escape gap and tyre repair. |
| 7 Walls | world/wall-cut, roadside-damage, physics-world, land-solids, car-wall-contact, wall-scars. a dent, b opening | Implemented. Check dent-to-opening transitions, colliders and recessed interiors after reload, including posts that fall next to a cut. Facade hits keep cladding across distance changes. The land-things generator assigns a physical material and vertex range per distant wall, including gables. |
| 8 Rigs | vehicles/traffic-rigs, ai/haul, autopilot, physical-agents, road-rigs, replay-vehicle. haul a | Implemented guards and recovery. Each trailer integrates yaw and contributes to lane clearance. Trial a gives each trailer a rigid body, spherical coupling and independent axle contacts. Relative poses and wheel travel feed rendering, saves, replays and clearance. Check loaded doubles at crests and shoulder merges, stalled recovery at 60–75 s. |
| 9 Handling | vehicles/handling, dynamics and renderer. a values, b tyre, c combined | Implemented trials. Measure Kestrel stopping, Meridian launch, cabin dive and roll. Estimates only. |
| 10 Interior | car-cockpit, cabin-style, instrument-panel, renderer. cabin a | Implemented. Check gauge placement, lamp sweep, glass and seat-view cost. |
| 11 People | render/people and scripts/people/sites.py. people a | Implemented. Check gait and bicycle alignment. Paste sites.py into one Colab cell. Mount Drive first for persistent caching. It includes compact route windows from all seven packages and downloads people-sites.ts after collection. |

Shared hooks for other packs are in renderer, world, land-things, road-scenes, instrument-panel, world-streaming-pilot, carriageway and the people script. Keep these when merging. No existing tests were edited. Check tests/pack-legs.test.ts first. It walks the route manifest in both directions. Performance, allocation behaviour, visible clearance and runtime compatibility have not been measured.
The archive includes all checkpoints, source, original brief, and standalone Colab script.
Checkpoint 37 reuses rig and fragment transforms. Tests are included for the next session, including pose snapshots, wall and post geometry, and articulated clearance.
Checkpoint 43 also updates the shared actor-visual renderer for independent debris, including batched traffic and police.

Checkpoints 38–58 include the follow-up work on jobs 2, 3, 4, 5, 7 and 8. The selected comparison URL above enables all six changes. Shared edits also include land-things material records, both traffic renderers, replay presentation and the winch renderer. No new external assets.

Known check conflict — tests/pack-incident.test.ts from an earlier checkpoint expects a stopped responder to accelerate at 110 s. The clearance rule supersedes that expectation. See tests/pack-access.test.ts. Leave the old check for integration review.

Review the comparison on a narrow shoulder where the anchor may be obstructed. Checkpoint 47 probes nine directions at three offsets and redirects a stalled winch. After 18 s without net progress or 60 s of pulling, an enclosed wreck enters 18 s of screened on-site recovery. Removal unregisters the vehicle and traffic record. The work behind the screen is simulated. The anchor is a simulated roadside winch. Distant wall skins are procedural assignments. Trailer masses use length shares, suspension and friction use estimated constants, and distant vehicles leave live physics while coasting. No runtime or performance guarantees.
Checkpoint 50 separates vehicle contact loads by side and accumulates short wall impulses per patch. Check side-to-corner scrapes and repeated wall strikes.
Checkpoint 51 stores metal damage separately for punctured wheels. Tyre failure reduces contact grip and rolling radius, and full damage repair clears it.
Checkpoint 52 updates road-scene-solids and scene-body. Active props retain spin and velocity when streamed out. Selected trials allow every reachable prop to wake even in a dense scene. Measure large pile-ups.
Checkpoint 53 restores the velocity of each trailer from its own coupling after coasting. Unstable rigs stay in physical simulation near traffic.
Checkpoint 54 isolates longitudinal brake response from cornering grip. The Meridian launch estimate assumes additional dry rear traction with the assist on. Confirm reference times and stopping distances in the integration session.
Checkpoint 55 gives each cabin its own instrument layout and adds a tyre warning to the existing panel update cadence.
Checkpoint 56 bounds pedestrian retreat, tracks foot phase by distance and pauses at crossings. Colab verifies cached rows before resuming and rebuilds damaged sections from intact tiles.
Checkpoint 57 preserves salvage through secondary impacts, keeps retracting screens aligned across origin shifts and adds visual cone tapers behind stopped response units.
Checkpoint 58 allows a strong second impact to open a dented panel. The previous fracture marker is removed when the panel gives way.
