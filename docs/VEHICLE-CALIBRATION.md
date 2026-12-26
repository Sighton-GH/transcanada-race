# Vehicle simulation and calibration record

**PRE-RELEASE: G05, G06, G07, G08, G27 and G28 are not accepted as complete release gates.**

The implementation uses original fictional vehicles. Reference names identify research inputs, not endorsed recreations. No manufacturer image, logo, model or sound file has been copied. All mechanical parameters absent from `sourcedParameters` are engineering estimates. A manufacturer's acceleration claim is not automatically comparable to a measurement with different tyres, rollout, surface or weather.

## Runtime implementation

`src/vehicles` contains ten immediately selectable archetypes, including two battery-electric cars. The force model uses SI units, four suspension contacts, dampers, estimated anti-roll bars, load transfer, combined longitudinal/lateral friction, a bicycle lateral model, drivetrain/gear ratios, power and torque limits, aero drag/downforce, engine braking, brake fade and tyre heat/wear. Assists affect traction, brake lock, stability, shift and steering controllers. Cruise is a bounded controller; the independent speed limiter removes torque and applies bounded brakes when overspeeding. Neither teleports speed.

Fuel, hybrid and electric energy are accounted separately. Regeneration uses bounded braking work. Fictional nitro increases available power and torque, has a higher explicit envelope than stock, drains reserve, waits after depletion and recovers only while inactive. Its small-reserve restart hysteresis prevents a held boost button from repeatedly delivering boost on almost zero reserve. Tuning values are bounded, have measurable force effects, and preserve a stock configuration.

Damage separates chassis, body, suspension, wheels, aero, engine, cooling and brakes. Collision delta-v drives damage; deformation and detached visual pieces remain separate art work. Destruction requires checkpoint recovery. A stationary repair requires an actual station and a stopped, recoverable vehicle. Compatible mobile and stationary service states transfer real resource amounts with interruption, completion and cooldown handling; presentation/vehicle animations require integrated visual inspection.

### Authoritative near-field physics

`src/app/physics-world.ts` uses the pinned Rapier WASM backend. Chassis and cabin colliders are dynamic, have the configured mass/inertia, and use CCD. Each wheel casts a suspension ray excluding its own rigid body. Forces act at actual contact points; drag/downforce and stability torque are applied separately. Rapier applies gravity exactly once. The renderer must use the body's position/quaternion; no normal-driving transform writes occur. State retains quaternion, vertical velocity and angular velocity after 3D integration for checkpoint restoration. Global positions survive atomic origin shifts. Physical road and terrain triangles are the same arrays produced by the renderer.

`PhysicsWorld.setVehicle` is reserved for explicit spawn/checkpoint/car changes. All normal driving advances at 120 Hz. `PhysicsWorld.rebase` shifts every registered body/surface and uses collider-local ray queries until the broad phase is refreshed, preventing one airborne frame at a rebase.

## Reference data and unresolved research

The ten-car reference dossiers are in `assets/vehicle-reference-data/reference-dossiers.json`, with 33 inspected primary documents and explicit commercial, jurisdiction, configuration and timing limits. `simulation-parameters.json` accounts for all 321 current `VehicleDefinition` mechanical properties: 43 published reference adoptions and 278 estimated values/configurations. This matrix covers the definition schema, not every controller constant in the force implementation. The six ordinary NPC definitions remain explicitly estimated. The runtime legality flag verifies the stated manufacturer or government evidence scope; it does not assert individual registration in every jurisdiction. Manufacturer claims are not independent certification records. See `docs/VEHICLE-REFERENCES.md` for the recovery audit and exact provenance tests.

| Original archetype | Performance research reference | Material distinction |
|---|---|---|
| Atlas V16 | [Bugatti Chiron Super Sport](https://newsroom.bugatti.com/en/press-releases/the-bugatti-chiron-super-sport-the-quintessence-of-luxury-and-speed) | Customer 440 km/h reference; not the 300+ record configuration. |
| Northstar RS | [Koenigsegg Agera RS](https://www.koenigsegg.com/model/agera-rs), [technical specification](https://www.koenigsegg.com/technical-specifications-agera-rs) | Base petrol power differs from optional 1 MW package. The current page does not establish all record-car options; contradictory performance sections leave acceleration targets unset. |
| Boreal X | [Jesko Absolut](https://www.koenigsegg.com/model/jesko-absolut), [technical specification](https://www.koenigsegg.com/technical-specifications-jesko-absolut) | Gasoline and E85 power differ; no theoretical top speed is represented as a measurement. Configured 440 km/h stock game envelope is estimated. |
| Meridian H | [Regera](https://www.koenigsegg.com/model/regera), [technical specification](https://www.koenigsegg.com/technical-specifications-regera), [archived manufacturer release](https://device.report/m/8e1eb0d5c8c770787b795bcc5c4db845c43e1096dcce5dde8b24e7d9f9806f56.pdf) | March 2016 claims are 2.8/6.6 s with timing undisclosed. The manufacturer document is on a third-party host; current hardware figures and later record conditions remain distinct. |
| Aurora E | [Rimac Nevera](https://www.rimac-automobili.com/nevera/), [speed-test announcement](https://www.rimac-newsroom.com/press-releases/rimac-automobili/record-breaking-rimac-nevera-hits-412kph-to-become-world-s-fastest-production-ele) | Customer delivery limiter 352 km/h is distinct from manufacturer-supervised 412 km/h. |
| Longbow GT | [McLaren Speedtail](https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-speedtail), [final manufacturer powertrain release reproduced by Daytona](https://daytona.co.za/blogs/news/secrets-of-the-speedtail-the-race-bred-electric-drive-and-ground-breaking-battery-technology-in-mclaren-s-hybrid-hyper-gt) | Final 1070 PS/1150 Nm/1.647 kWh supersede launch figures. US 2020 Show or Display eligibility is restricted and does not confer unrestricted FMVSS certification. |
| Monarch SS | [Bugatti Veyron Super Sport](https://newsroom.bugatti.com/en/press-releases/bugatti-presents-veyron-16-4-super-sport-to-public), [2020 history](https://newsroom.bugatti.com/en/press-releases/15-years-of-the-bugatti-veyron-164-six-personal-favorites), [2021 Super Sport history](https://newsroom.bugatti.com/en/press-releases/bugatti-super-sport-legends) | Customer 415 km/h differs from 431.072 km/h record. Later manufacturer documents supply the 2.5/6.7 s claims; timing remains undisclosed. |
| Vector H | [McLaren P1](https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-p1), [manufacturer-issued US announcement](https://www.prnewswire.com/news-releases/mclaren-automotive-announces-performance-figures-for-the-mclaren-p1-193258031.html), [labelled final manufacturer release reprint](https://windingroad.com/articles/news/mclaren-delivers-first-p1-confirms-performance-specs/) | Final 2.8/6.8 s replace prototype bounds. Current maker table confirms 1490 kg DIN, 916 PS and 900 Nm. Exact rollout/test mass remain undisclosed. |
| Vesper E | [production performance release](https://www.automobili-pininfarina.com/media-hub/press-releases/automobili-pininfarina-confirms-record-breaking-battista-performance-uae), [later common-Battista performance confirmation](https://www.automobili-pininfarina.com/media-hub/press-releases/new-battista-edizione-nino-farina-tribute-racing-legend-set-world-dynamic) | Production 2340 Nm replaces show-car torque; later 4.75 s claim resolves the initial 4.75/4.79 conflict. Exact rollout remains undisclosed. |
| Kestrel H | [Porsche 918 Spyder](https://newsroom.porsche.com/en/products/918-spyder-10713.html), [manufacturer specification](https://newsroom.porsche.com/pdf/21392acf-a59b-431e-862e-025ce1c2e390?print=) | Manufacturer road-homologation statement; original tuning and hybrid control remain estimates. |

Sources were retrieved on 7 December 2026. The code records factual numeric research and URLs, not copied articles or copyrighted media. Manufacturer descriptions/records may change; recheck at candidate freeze.

## Executed verification

The source-controlled reproducible measurement artifact is `assets/vehicle-reference-data/calibration.json`. It includes the source-tree hash, baseline Git SHA, runtime, fixture, timestep, measured times/distances/resources, comparison labels and explicit limitations. Regenerate it after any physics/definition change:

```sh
TCR_WRITE_CALIBRATION=1 npm exec vitest run tests/vehicle-calibration.test.ts
npm exec vitest run tests/vehicle-physics.test.ts tests/physics-world.test.ts
```

The calibration fixture is an entirely fictional level straight. It measures 0–100, 0–200 and 0–300, both standing and measured one-foot rollout clocks, peak attained velocity during 180 simulated seconds, braking distance, resource consumption and thermal maximum. Only the standard Nevera target has a disclosed rollout protocol in this research set. Unknown timing remains `TEST PROTOCOL UNDISCLOSED`, irrespective of whether either simulation clock happens to fall within ten percent. Top-speed comparisons use only the stated customer limiter or selected stock claim; the Agera, Jesko and Regera estimated envelopes have no comparable top-speed gate target. These are model outputs, not real-car performance claims or a full-route traversal. The near-field suite actually instantiates Rapier and exercises drop settling, force-driven drive/steer/brake, grade holding, a thin-wall collision at 130 m/s, 30/60/120 display schedules, origin rebasing, checkpoint/car replacement and WASM disposal.

### Defects found and corrected in this increment

| ID | Finding | Correction and regression |
|---|---|---|
| V-001 | Axle force averaged onto an airborne wheel could produce phantom grip. | Forces distributed by actual contact load; unloaded-wheel force and chassis force-balance test. |
| V-002 | Static AWD split wasted drive force after weight transfer, slowing EV launch incorrectly. | Estimated adaptive torque distribution follows available axle load; measured calibration rerun. |
| V-003 | Held nitro could pulse repeatedly after reserve depletion. | Minimum restart reserve plus depletion cooldown; held-button regression. |
| V-004 | Incomplete imported nested state could pass validation and later produce NaN. | Required wheel/assist/service fields, finite numbers, bounds, cosmetic format and quaternion checks; malformed-save regressions. |
| V-005 | Newly recreated Rapier chassis reported zero mass until the next simulation step. | Explicit mass-property recomputation after collider creation; immediate replacement-mass regression. |
| V-006 | Resting brakes on a grade risked numerical direction flips/creep. | Force-based static brake hold with actual body slope and single gravity application; physical inclined-surface regression. |
| V-007 | Origin shifts could miss wheel contacts until broad-phase update. | Direct collider BVH queries for the refresh tick; immediate post-rebase contact assertion. |
| V-008 | Visual axles were centred while physical wheelbase was located relative to centre of mass. | Visual axles now share the physical front/rear positions and actual suspension compression. |

These closures concern the tested implementation scope, not entire release gates. Complete-route contacts, sustained extreme-speed motion across all real seams, comprehensive all-car 3D handling calibration, full damage art, all support animations, human drive feel and representative GPU/browser footage remain required. No complete calibration or finished art sign-off has been made.

## Dynamic nearby actors

The physical world also supports up to 31 additional dynamic vehicle actors. `addAgent` preserves the supplied full state, rejects duplicate IDs and overlapping initial poses, and creates an actual CCD body. `setAgentInput` queues controls; all actors use the same suspension/resource/force implementation and one shared Rapier step. `removeAgent` returns the final complete state for far-field handoff. No per-frame transform placement is used for these actors.

The game integrator must promote/demote actors from authoritative campaign state, stop far-field advancement while near, copy physical state back before saving, and remove/recreate physical actors on checkpoint restore. The API alone does not establish correct campaign navigation, traffic or G09/G10 acceptance.

Additional tests verify dynamic movement without JavaScript transform writes, physical two-car collision/momentum/damage, full-state promotion/demotion, spawn/budget enforcement, and full checkpoint quaternion/velocity preservation. `tests/physics-world-benchmark.test.ts` measures 1, 9, 16 and 32 total bodies at fixed 120 Hz in a synthetic flat fixture. The machine-readable `physics-benchmark.json` records exact source hash, environment, median/p95/p99 times and RSS. This Node CPU microbenchmark does not establish GPU/browser FPS, representative geography cost, two-hour stability or G16.

```sh
TCR_WRITE_PHYSICS_BENCHMARK=1 npm exec vitest run tests/physics-world-benchmark.test.ts
```

A complete vehicle release remains blocked by comparable all-car calibration conditions, physical-model audit findings, finished art, complete road/terrain collision coverage and full integrated gameplay/visual/audio evidence. The ten reference dossiers establish their explicitly scoped manufacturer/government road-car provenance; they do not waive any release requirement.

### Persistent near/far coordinator

`src/ai/physical-agents.ts` now provides the integration layer for persistent race opponents. Its fixed-tick lifecycle is:

1. `prepare(rivals, context)` promotes eligible actors without overlap (a rival that was out of sight only once it is on the road and has room to brake behind a slower body in its lane), demotes settled actors outside the hysteresis radius, and supplies steering/throttle/brake commands.
2. The application calls `PhysicsWorld.step` exactly once.
3. `finish(rivals, context)` copies the full authoritative state and projects the physically traversed position onto the route.
4. `stepCampaign` receives `physicalRivalIds` in transient route metadata. Those rivals still receive history/finish/resource bookkeeping, but their powertrain/position integrator is excluded.
5. `synchronizeFar(rivals)` transports far-state pose along the actual route while preserving damage, resources and local motion state, and eases it into the rival's lane (the shoulder at a fuel stop), straight along the road, within a few hundred metres: the far step does not steer, so a kept heading error of 1.6 degrees put a rival 28 m further off the road every kilometre. No near rigid-body transform is changed.

The stable `states` map contains authoritative render states. The current promotion/demotion radii are 900/1250 m with a 700 m visibility budget; the renderer's draw range must remain inside that visibility budget. A spawn blocked by overlap or budget must remain hidden until the physical actor exists. Rendering a kinematic fallback inside the collision range would create a vehicle with no physical collision response. Every saved/migrated pose is retained; only a pristine, never-driven default state receives explicit initial grid placement. `synchronize` runs before a snapshot, and `clear` releases all managed actors before a checkpoint/campaign replacement. These operations preserve energy, nitro, drivetrain, damage, suspension, cosmetics, quaternion and velocity state.

Navigation uses pure pursuit with yaw/slip feedback, stopping-distance preview of road curvature, reduced target speed for low grip, and finite lead-vehicle headway. Commands run through the same vehicle force model; there are no opponent-only velocity boosts or movement writes. Generic registered actors can use the same physical coordinator, including opposite route direction. Dedicated civilian vehicle definitions, traffic dispatch, and physical police pursuit behavior are still separate integration work; the generic API does not certify those features.

`tests/physical-agents.test.ts` executes actual Rapier integration on explicitly synthetic road fixtures. Thirteen tests currently cover exactly-once advancement, state snapshots, lossless demotion/re-promotion, all ten vehicle archetypes negotiating a curved fixture (maximum lane-error bound 1.3 m), rejection and population budgets, far route-pose continuity, lifecycle misuse detection and safe failed-tick teardown, generic oncoming motion, lead-vehicle braking without collision, full cleanup, weather-aware bend-speed planning, and rejection of an implausible branch-projection progress jump. These tests establish the listed behaviors under their fixtures only. They do not establish verified Canadian road traversal, subjective racing quality, overtake tactics, human playtest results or complete G09/G10 acceptance.

```sh
npm exec vitest run tests/physical-agents.test.ts
```


## Source-excerpt collision audit and repaired runtime blockers

The headless collision audit now loads the actual packaged route and terrain rather than substituting a flat track. `src/world/road-surface.ts` and `src/world/terrain-surface.ts` produce the same geometry consumed by the renderer and Rapier. A passing audit of this development excerpt does **not** accept the complete Horseshoe Bay–PEI route, the geographic datum, town completeness, final graphics, human handling quality or a mandatory release gate.

The road fixture covers the packaged 7.914 km section from chainage 8 m to within 4 m of its endpoint. The separate start-boundary suite uses the exact runtime pose at canonical chainage 0, including its real source-backed 16 m upstream approach. It does not move the race start forward. The approach comes from the contiguous NRN road edge and sampled HRDEM ground profile; its provenance and remaining reconstruction caveats are recorded by the geography pipeline.

Three previously hidden problems were exposed and repaired:

| ID | Observed defect | Repair and unchanged verification target |
|---|---|---|
| V-009 | Five of ten cars left the real road under the original speed-error controller despite passing the synthetic curve fixture. Four RWD cars failed near 69–76 m; Kestrel H failed around 3.844 km. | The driver reserves per-axle longitudinal/lateral grip, uses bounded powertrain/brake commands and previews achievable braking. All ten cars now complete the same measured source-road section with no road-footprint exit. The failing measurements remain in `packaged-road-physics-before-controller-fix.json`. |
| V-010 | Chainage-0 spawns placed rear wheels beyond the road mesh. All cars had zero to two initial contacts. | Actual upstream NRN/HRDEM approach geometry provides support behind the unchanged start. The start suite requires four settled contacts and a real force-driven launch for every car. |
| V-011 | The original partial terrain cut on roughly 74×79 m cells left terrain triangles above the road. The real browser screenshot showed a buried car; collider probes found 3,155 violations and up to 7.504 m of penetration. | Refine only the near-road terrain cells to at most 7.90 m spacing, retain unchanged coarse geometry outside the corridor, and lower intersecting terrain below the source road. Render and collision use the exact same arrays. The repaired fixture has zero violations across 9,915 actual collider-BVH probes. The old measurements remain in `terrain-road-clearance-before-refinement.json`. |
| V-012 | Cleanup could throw after an actor tick was prepared but the physics step failed. | Teardown now preserves surviving authoritative poses/resources and releases all managed bodies without claiming that a failed tick completed. A failed-step/reset regression exercises the recovery path. |

The terrain reconstruction initially produces 96,270 vertices and 180,342 triangles; 254 cells are locally refined. Source HRDEM samples can replace the local coarse-ground estimate before the cut; this source patch fades back to the unchanged coarse mesh before the refinement boundary so it cannot create a hard height seam. A reconstructed road corridor remains distinct from a surveyed finished road/terrain asset.

`packaged-road-physics.json` records all ten actual Rapier traversals, source and geometry hashes, elapsed time, energy use, lane deviation, edge clearance, wheel-contact interruptions, impacts and destruction. Each run also applies the production floating-origin policy (2048 m local radius, shifts rounded to 256 m) and verifies global position continuity, unchanged resources/distance/time, and preserved contacts at every recorded shift. This remains a Node CPU/collision audit, not a GPU benchmark or visual sign-off.

`packaged-start-physics.json` records the exact settled spawn state and subsequent ten-second launch for each vehicle, plus actual world-creation and fixed-tick CPU measurements. `terrain-road-clearance.json` records the actual rendered/collision mesh hashes, probe count and worst clearance. The evidence is regenerated by:

```sh
TCR_WRITE_ROAD_PHYSICS=1 npm exec vitest run tests/packaged-road-physics.test.ts
TCR_WRITE_START_PHYSICS=1 npm exec vitest run tests/packaged-start-physics.test.ts
TCR_WRITE_TERRAIN_CLEARANCE=1 npm exec vitest run tests/terrain-road-clearance.test.ts
```

### Exact grounding and ordinary world vehicles

`SurfaceSampler` samples the highest rendered triangle by barycentric coordinates from the exact Float32 geometry. Trees and sign posts use it rather than the unmodified coarse raster. Service plinths have a level top and four bottom corners fitted to the sampled ground, so their bases do not float on a grade. The existing visible gravel shoulder strip is now included in the returned ground collision triangles; it is no longer a surface the car can pass through before hitting the lower terrain. `tests/surface-grounding.test.ts` independently compares the sampler with actual Rapier ray intersections at vegetation locations, shoulder probes and all service-pad corners. This establishes surface alignment, not final vegetation/building art quality.

Six original, non-player archetypes now live in `NPC_VEHICLES`, separate from the ten-car `VEHICLES` garage roster: an ordinary sedan, estate, cargo van, rigid truck, fictional police sedan and fictional electric police sedan. Their registry identifiers are `traffic-sedan`, `traffic-estate`, `traffic-van`, `traffic-truck`, `police-sedan` and `police-electric`. Dimensions, mass, drivetrain, tires and performance are explicitly engineering estimates; they do not borrow a manufacturer's certification or calibration claim. `bodyStyle` and `emergencyRole` let the renderer use dedicated ordinary-vehicle designs rather than displaying a hypercar as a truck.

All six archetypes are tested with the same actual Rapier suspension, tire, powertrain and resource model. `maxAccelerationMps2` in the generic actor plan limits the driver's requested force for ordinary civilian comfort; it does not alter velocity or grant different physics. An external far-actor manager can set `transportFarPose:false` when it already integrates the world pose, preventing a second route transformation. The far step must use the physical membership set **after** that tick's promotions/demotions to avoid advancing an actor twice.

The source corridor has since acquired 26,823 actual HRDEM samples. The terrain source package hash and the count of supplied refined-vertex heights are recorded by the regenerated clearance/launch/traversal artifacts. All source, visual, traffic behavior and pursuit release gates still require their broader evidence.

The physical rival coordinator now applies the same per-tick projection plausibility bound as the player. A near-branch projection cannot award an untraversed 40 m jump, and rejection does not alter the rigid body. This local guard is not a complete lane-graph or alternative-route validation system.
