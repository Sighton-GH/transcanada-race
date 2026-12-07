# Final owner-approved experience and additional release tests — v3.0

All decisions below were explicitly approved on 7 December 2026. They augment, not replace, the non-negotiable full-scale highway, browser platform, physics, strict Cloudflare Free budget and quality requirements. When an earlier default conflicts, this document and the updated decision register prevail. Player-option features must actually exist and function. Remaining implementation choices are reversible defaults, not additional user approvals.

## Decisions
- **D28:** Highway plus fully explorable nearby towns; whole included town public-road networks are traversable at 1:1 scale. No arbitrary 2 km clipping of towns.
- **D29:** Checkpoint autosaves every 25 km of canonical route chainage, plus chapter/finale safety saves as needed.
- **D30:** Continuous race with regional objectives and events; no chapter teleportation or time/distance compression.
- **D31:** Player-selectable fictional police difficulty, without changing actual road or core vehicle physics.
- **D32:** Cosmetic customization and realistic in-game performance tuning.
- **D33:** Electric hypercars support both fictional mobile energy replenishment and stationary charging stations.
- **D34:** Cinematic story throughout campaign, not only start and finish.
- **D35:** Cinematic photorealism across the entire route, with scalable desktop graphics.
- **D36:** Optional original dynamic racing soundtrack: functioning music with player on/off and volume controls.
- **D37:** Living Canadian landscapes: moving trains, wildlife, flowing rivers, regional vegetation, recognizable architecture and seasonal scenery.
- **D38:** Authentic speed sensation through coherent wind audio, suspension motion, restrained camera vibration and credible physics.
- **D39:** Fifteen persistent opponents with individual cars, personalities, fuel/charge, damage and race history.
- **D40:** Immersive animated fictional support vehicles and functioning in-game replenishment encounter; no real-world operating instructions.
- **D41:** Atmospheric Horseshoe Bay opening, regional transitions and dramatic fictional aircraft finale.
- **D42:** Dynamic race director with varied fictional events throughout the full-scale continuous campaign.
- **D43:** Working replay and photo modes.
- **D44:** Dynamic vehicle-specific engine/motor, turbo where appropriate, shift, tyre, weather and environmental acoustic systems.

## Engineering and creative execution

### World completeness and town scope (G24, G29)
Build and version a nearby-town inventory from lawful public geographic sources. Include connected settlements along the authored corridor, not arbitrary disconnected scenic landmarks. Establish polygons and criteria, list included towns and disclose any coverage ambiguities; obtain owner approval for a reduction in the confirmed fully explorable-town requirement. For each included settlement verify all public drivable road segments within the adopted town boundary, junctions, road surfaces, collision and seamless transition to/from the highway. Use realistic exteriors; building interiors are not assumed. Preserve 1:1 horizontal and vertical scale. Checkpoints at chainage 25, 50, 75 km etc. within source accuracy; add chapter and finale gates without replacing scheduled checkpoints. Safe checkpoint recovery is a simulation state, not a real racing route guide.

Make landscape systems actual scene content: animated trains on source-supported or clearly reconstructed rail alignments; plausible animal models, animation, habitat and behavior; moving water with direction and shore transitions; climate-appropriate vegetation; distinctive local building typologies and seasonal variants. Use deterministic placement and budgets. Do not reward collisions with animals or people. No real-world evasion or traffic hazard instructions. Test visual realism, ground contact, animation, collisions where appropriate, distance transitions, memory cleanup and consistency in all regions.

### Narrative and race direction (G25, G30)
Design a fictional cast, 15 rival bios and a coherent narrative in 12 chapters. Present the opening, varied regional story beats, rival interactions, objectives, and an original fictional finale through cinematic sequences and in-world feedback. Preserve the uninterrupted race: no teleporting between story locations and no elapsed-time compression during active driving. Let players skip presentation while retaining objective state. Use deterministic seeded event selection constrained by region, weather, progression, cooldown, feasibility and gameplay state. Keep events fair, varied and fictional; no objectives to injure bystanders. Record event histories, prevent repeat spam, and verify restoration after reload. AI rivals keep the same individual identities and resources throughout the campaign; no convenient respawn, replacement or hidden catch-up cheating.

### Vehicle experience (G26–G28)
Implement a fully usable garage, cosmetic choices and bounded physical performance adjustments. Define unit-aware parameters and a stock configuration; show changes, reset, and distinguish estimated/tuned game values from verified stock benchmarks. Validate tuned performance through in-game test fixtures rather than real-road experiments. Distinct electric and combustion cars use compatible service types. Implement both EV mobile service and charging stations and petrol mobile refuelling, with animated fictional support vehicles, visible interaction state, abstract timed resource transfer, cancellation and safe recovery from depleted resources. Do not describe real refuelling techniques or equipment procedures. Implement three or more selectable fictional pursuit difficulty presets with documented gameplay effects and unchanged vehicle and road physics.

### Cinematic audiovisual design (G29, G32)
Aim for cinematic photorealism, not stylized rendering. Set a coherent material, lighting, camera, exposure and motion language; ensure natural scale, region-specific scenery, credible interiors and exterior vehicle details. Use speed-linked wind, restrained optional camera shake, suspension movement and coherent tyre/engine/shift feedback. Avoid excessive motion blur, unrealistic lens effects, flicker, jitter, clipping, distracting HUD or fake speed boosts. Implement original music and adaptive mixing driven by fictional game state; provide an off switch and separate volume settings. Build dynamic sound sources with proper spatialization, state transitions and cabin/exterior acoustics. Use original or lawfully distributable sound assets; verify rights. Review actual footage and audio rather than judging only static screenshots or file existence.

### Replay and photo (G31)
Record bounded, versioned replay data and sufficient snapshots/events to reconstruct the game scene, vehicles, weather and time; deterministic replay where feasible. Support playback, pause, scrub, camera selection and clear version errors. Photo mode freezes the single-player simulation, hides HUD on request, offers camera adjustments within game bounds and saves a rendered image locally. Neither feature changes authoritative race time, results or checkpoint data. Use retention limits, compression and graceful recovery when browser storage is full; verify output and restore behavior.

## Acceptance additions
- **G24 — Nearby towns and checkpoint coverage:** Published source-backed inventory, full public-road graph in each included town, boundary/navigation/streaming tests, every 25 km checkpoint plus recovery/reload; no arbitrary 2 km cut.
- **G25 — Continuous story and race director:** Original fictional story with intro, every regional chapter, events and finale; deterministic seeded tests of event diversity, fairness, cooldown, completion, skip and reload; actual chapter playback evidence.
- **G26 — Selectable pursuit difficulty:** At least three working fictional challenge presets, meaningful state differences, persistence, unchanged core simulation, no unfair spawns or real operational guidance.
- **G27 — Cosmetic and performance customization:** Working garage, original paint/cosmetic options, bounded in-game tuning with measurable physics effects, stock vs tuned telemetry, persistence and resets.
- **G28 — EV charging and animated service:** Working mobile fictional support plus stationary charging; petrol service also animated; actual interactions and resource accounting, visual evidence, cancellation, full/empty states and save/reload.
- **G29 — Living Canadian world and speed sensation:** Actual moving trains, wildlife, flowing rivers, regional vegetation/architecture and seasons; coverage and animation inspection; credible suspension/wind/motion, no clipping or unbounded entity growth.
- **G30 — Individual rival history:** All 15 stable fictional rivals have unique identity/traits/car and persistent energy, damage and event history, verified through migration, checkpoint restore and finish.
- **G31 — Replay and photo mode:** Replay from recorded data with camera/timeline; photo mode with capture and clean HUD; integrity checks, bounded storage, no change to authoritative gameplay state.
- **G32 — Original soundtrack and dynamic audio:** Working optional original adaptive soundtrack, distinct engine/motor/shift/turbo where relevant/tyre/weather/acoustics; actual sound evidence, music off and volume persistence, lifecycle and long-session tests.

Treat all these as hard release gates. Do not count a feature as PASS based on a button, placeholder mesh, menu description, isolated mock, or unexecuted test. Require exact release-candidate evidence. If browser audio output, GPU hardware or data rights cannot be verified, keep the affected gates open and continue other work. No paid fallback or compressed geography is authorized.
