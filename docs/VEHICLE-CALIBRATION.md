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

Full references, claim types and confidence are in `src/vehicles/definitions.ts`. A separate legality flag explicitly remains false where a jurisdiction-specific research dossier has not been established. Manufacturer claims are not independent certification records.

| Original archetype | Performance research reference | Material distinction |
|---|---|---|
| Atlas V16 | [Bugatti Chiron Super Sport](https://newsroom.bugatti.com/en/press-releases/the-bugatti-chiron-super-sport-the-quintessence-of-luxury-and-speed) | Customer 440 km/h reference; not the 300+ record configuration. |
| Northstar RS | [Koenigsegg Agera RS](https://www.koenigsegg.com/model/agera-rs), [technical specification](https://www.koenigsegg.com/technical-specifications-agera-rs) | Base petrol power distinct from optional 1 MW record car; source page has contradictory performance sub-sections, so exact acceleration target remains unset. |
| Boreal X | [Jesko Absolut](https://www.koenigsegg.com/model/jesko-absolut), [technical specification](https://www.koenigsegg.com/technical-specifications-jesko-absolut) | Gasoline and E85 power differ; no theoretical top speed is represented as a measurement. Configured 440 km/h stock game envelope is estimated. |
| Meridian H | [Regera](https://www.koenigsegg.com/model/regera), [technical specification](https://www.koenigsegg.com/technical-specifications-regera) | Direct drive and finite hybrid battery; game hybrid controller and speed envelope are estimated. |
| Aurora E | [Rimac Nevera](https://www.rimac-automobili.com/nevera/), [speed-test announcement](https://www.rimac-newsroom.com/press-releases/rimac-automobili/record-breaking-rimac-nevera-hits-412kph-to-become-world-s-fastest-production-ele) | Customer delivery limiter 352 km/h is distinct from manufacturer-supervised 412 km/h. |
| Longbow GT | [McLaren Speedtail](https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-speedtail) | Specification table and article prose contain different power figures; the implemented reference uses the table and records the discrepancy. |
| Monarch SS | [Bugatti Veyron Super Sport](https://newsroom.bugatti.com/en/press-releases/bugatti-presents-veyron-16-4-super-sport-to-public) | 415 km/h customer limiter distinct from 431.072 km/h record configuration. |
| Vector H | [McLaren P1](https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-p1), [manufacturer-issued US announcement](https://www.prnewswire.com/news-releases/mclaren-automotive-announces-performance-figures-for-the-mclaren-p1-193258031.html) | Less-than acceleration claims are bounds, not exact calibration targets. |
| Vesper E | [Pininfarina Battista](https://www.automobili-pininfarina.com/battista), [manufacturer road-car introduction](https://www.automobili-pininfarina.com/media-hub/press-releases/pininfarina-battista-worlds-first-pure-electric-luxury-hyper-gt-revealed) | Four-motor 120 kWh reference; precise comparable acceleration conditions still needed. |
| Kestrel H | [Porsche 918 Spyder](https://newsroom.porsche.com/en/products/918-spyder-10713.html), [manufacturer specification](https://newsroom.porsche.com/pdf/21392acf-a59b-431e-862e-025ce1c2e390?print=) | Manufacturer road-homologation statement; original tuning and hybrid control remain estimates. |

Sources were retrieved on 7 December 2026. The code records factual numeric research and URLs, not copied articles or copyrighted media. Manufacturer descriptions/records may change; recheck at candidate freeze.

## Executed verification

The source-controlled reproducible measurement artifact is `assets/vehicle-reference-data/calibration.json`. It includes the source-tree hash, baseline Git SHA, runtime, fixture, timestep, measured times/distances/resources, comparison labels and explicit limitations. Regenerate it after any physics/definition change:

```sh
TCR_WRITE_CALIBRATION=1 npm exec vitest run tests/vehicle-calibration.test.ts
npm exec vitest run tests/vehicle-physics.test.ts tests/physics-world.test.ts
```

The calibration fixture is an entirely fictional level straight. It measures 0–100, 0–200, peak attained velocity during 180 simulated seconds, braking distance, resource consumption and thermal maximum. These are model outputs, not real-car performance claims or a full-route traversal. The near-field suite actually instantiates Rapier and exercises drop settling, force-driven drive/steer/brake, grade holding, a thin-wall collision at 130 m/s, 30/60/120 display schedules, origin rebasing, checkpoint/car replacement and WASM disposal.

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

These closures concern the tested implementation scope, not entire release gates. Actual route contacts, sustained extreme-speed motion across real seams, all-car 3D handling calibration, full damage art, all support animations, human drive feel and representative GPU/browser footage remain required. No complete calibration or finished art sign-off has been made.

## Dynamic nearby actors

The physical world also supports up to 31 additional dynamic vehicle actors. `addAgent` preserves the supplied full state, rejects duplicate IDs and overlapping initial poses, and creates an actual CCD body. `setAgentInput` queues controls; all actors use the same suspension/resource/force implementation and one shared Rapier step. `removeAgent` returns the final complete state for far-field handoff. No per-frame transform placement is used for these actors.

The game integrator must promote/demote actors from authoritative campaign state, stop far-field advancement while near, copy physical state back before saving, and remove/recreate physical actors on checkpoint restore. The API alone does not establish correct campaign navigation, traffic or G09/G10 acceptance.

Additional tests verify dynamic movement without JavaScript transform writes, physical two-car collision/momentum/damage, full-state promotion/demotion, spawn/budget enforcement, and full checkpoint quaternion/velocity preservation. `tests/physics-world-benchmark.test.ts` measures 1, 9, 16 and 32 total bodies at fixed 120 Hz in a synthetic flat fixture. The machine-readable `physics-benchmark.json` records exact source hash, environment, median/p95/p99 times and RSS. This Node CPU microbenchmark does not establish GPU/browser FPS, representative geography cost, two-hour stability or G16.

```sh
TCR_WRITE_PHYSICS_BENCHMARK=1 npm exec vitest run tests/physics-world-benchmark.test.ts
```

A complete vehicle release remains blocked by missing source-specific homologation detail for several references, comparable all-car calibration conditions, finished art, actual road/terrain collision coverage and full integrated gameplay/visual/audio evidence.
