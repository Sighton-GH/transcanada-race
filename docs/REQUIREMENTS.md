# Atomic requirements and release acceptance

**PRE-RELEASE. No complete hard gate is certified.** The locked scope remains all D01–D44 and G01–G32. The JSON register is authoritative for states, per-criterion implementation/test mappings and proof references. This document is its human-readable index.

The [owner's first-release update](DECISIONS.md) sets Horseshoe Bay to
Calgary Airport as the first playable trip and TransCanada Race as the
game name. The PEI, Confederation Bridge and full town exploration
obligations remain tracked for the later national campaign. The Calgary
route still needs its connecting roads and the checkpoint, recovery
and reload criteria of G24. The current excerpt does not pass.

A `NOT RUN` atomic state means that the whole acceptance clause has no accepted proof from a frozen clean release candidate; development tests may have exercised a narrower synthetic or dirty-worktree scope. `FAIL` means source-confirmed missing behavior or actual negative evidence. `BLOCKED` means a required capability/dependency is unavailable. No fixture, file, label, screenshot or test count implies gate completion.

Parent status is derived from every child: FAIL if any child fails, otherwise BLOCKED if any is blocked, otherwise NOT RUN until all children pass. A passing child is never promoted to an entire compound gate. All decision rows are split into atomic obligations corresponding to the gate criteria below; shared acceptance references mean the same complete proof obligation, not an alternative implementation.

## Parent index

| ID | Requirement | Atomic clauses | Status |
|---|---|---:|---|
| D01 | Native realistic 3D web game | 3 | FAIL |
| D02 | entire continuous 1:1 geographically reconstructed Trans-Canada corridor from Horseshoe Bay via Confederation Bridge to PEI | 4 | FAIL |
| D03 | 16 racers total | 2 | NOT RUN |
| D04 | single-player against AI | 3 | NOT RUN |
| D05 | full damage and vehicle destruction | 3 | BLOCKED |
| D06 | serious crash resets to checkpoint | 1 | NOT RUN |
| D07 | realistic variable traffic | 5 | FAIL |
| D08 | simulation with optional assists | 3 | NOT RUN |
| D09 | all cars unlocked immediately | 1 | NOT RUN |
| D10 | dynamic escalating fictional police pursuit and helicopters, with collisions increasing response | 5 | FAIL |
| D11 | player-controlled approach to fictional aircraft and cinematic escape | 2 | FAIL |
| D12 | real-time 24-hour cycle during play | 3 | NOT RUN |
| D13 | configurable seasons with regional weather | 3 | FAIL |
| D14 | strict Cloudflare Free hosting (Workers and Pages compatible) | 4 | BLOCKED |
| D15 | road-legal commercially offered hypercar performance references | 4 | FAIL |
| D16 | fuel, turbo/performance, on-demand fictional moving service | 3 | FAIL |
| D17 | regenerating nitro and speed control | 4 | NOT RUN |
| D18 | scalable graphics and hardware adaptation | 6 | BLOCKED |
| D19 | checkpoints and quality without known actionable defects | 3 | FAIL |
| D20 | Official game name **TransCanada Race** | 1 | NOT RUN |
| D21 | electric hypercars included | 3 | NOT RUN |
| D22 | nitro may exceed factory top speed (fictional enhancement, not a real performance claim) | 2 | NOT RUN |
| D23 | desktop browser focus | 3 | BLOCKED |
| D24 | polished original approximations of cars are approved for release, exact replicas unnecessary | 4 | FAIL |
| D25 | canonical public GitHub repo `Sighton-GH/transcanada-race`, default branch `main` | 1 | NOT RUN |
| D26 | mandatory repeated self-audit, review, repair and evidence-based acceptance | 5 | NOT RUN |
| D27 | complete full-scale highway reconstruction and desirable graphics are hard release requirements, not stretch goals. Only original vehicle art and documented limited-resolution geographic detail may be approximated; no route shortcuts or generic substitute environments | 5 | FAIL |
| D28 | Highway plus fully explorable nearby towns; whole included town public-road networks are traversable at 1:1 scale. No arbitrary 2 km clipping of towns. | 6 | FAIL |
| D29 | Checkpoint autosaves every 25 km of canonical route chainage, plus chapter/finale safety saves as needed. | 3 | FAIL |
| D30 | Continuous race with regional objectives and events; no chapter teleportation or time/distance compression. | 2 | FAIL |
| D31 | Player-selectable fictional police difficulty, without changing actual road or core vehicle physics. | 5 | FAIL |
| D32 | Cosmetic customization and realistic in-game performance tuning. | 6 | NOT RUN |
| D33 | Electric hypercars support both fictional mobile energy replenishment and stationary charging stations. | 6 | FAIL |
| D34 | Cinematic story throughout campaign, not only start and finish. | 5 | FAIL |
| D35 | Cinematic photorealism across the entire route, with scalable desktop graphics. | 7 | FAIL |
| D36 | Optional original dynamic racing soundtrack: functioning music with player on/off and volume controls. | 3 | NOT RUN |
| D37 | Living Canadian landscapes: moving trains, wildlife, flowing rivers, regional vegetation, recognizable architecture and seasonal scenery. | 6 | FAIL |
| D38 | Authentic speed sensation through coherent wind audio, suspension motion, restrained camera vibration and credible physics. | 3 | NOT RUN |
| D39 | Fifteen persistent opponents with individual cars, personalities, fuel/charge, damage and race history. | 8 | FAIL |
| D40 | Immersive animated fictional support vehicles and functioning in-game replenishment encounter; no real-world operating instructions. | 6 | FAIL |
| D41 | Atmospheric Horseshoe Bay opening, regional transitions and dramatic fictional aircraft finale. | 4 | FAIL |
| D42 | Dynamic race director with varied fictional events throughout the full-scale continuous campaign. | 5 | FAIL |
| D43 | Working replay and photo modes. | 8 | FAIL |
| D44 | Dynamic vehicle-specific engine/motor, turbo where appropriate, shift, tyre, weather and environmental acoustic systems. | 6 | FAIL |
| G01 | Reproducible browser app | 5 | FAIL |
| G02 | Full 1:1 route | 6 | FAIL |
| G03 | Geographic integrity | 8 | FAIL |
| G04 | Actual campaign completion | 5 | FAIL |
| G05 | Vehicles | 10 | FAIL |
| G06 | Physics | 10 | FAIL |
| G07 | Energy and boost | 11 | FAIL |
| G08 | Controls | 9 | BLOCKED |
| G09 | Opponents | 8 | FAIL |
| G10 | Civilian traffic | 8 | FAIL |
| G11 | Fictional pursuit | 10 | FAIL |
| G12 | Persistence | 10 | FAIL |
| G13 | World clock/weather | 7 | FAIL |
| G14 | Ending | 7 | FAIL |
| G15 | Graphics | 9 | FAIL |
| G16 | Performance | 12 | FAIL |
| G17 | UX/audio/accessibility | 9 | FAIL |
| G18 | Strict free hosting | 9 | BLOCKED |
| G19 | Rights and reproducibility | 6 | FAIL |
| G20 | Release quality | 5 | FAIL |
| G21 | Audit and instruction compliance | 8 | NOT RUN |
| G22 | Full-route reconstruction | 7 | FAIL |
| G23 | Finished visual quality | 10 | FAIL |
| G24 | Nearby towns and checkpoint coverage | 9 | FAIL |
| G25 | Continuous story and race director | 10 | FAIL |
| G26 | Selectable pursuit difficulty | 6 | FAIL |
| G27 | Cosmetic and performance customization | 7 | NOT RUN |
| G28 | EV charging and animated service | 10 | FAIL |
| G29 | Living Canadian world and speed sensation | 12 | FAIL |
| G30 | Individual rival history | 8 | FAIL |
| G31 | Replay and photo mode | 11 | FAIL |
| G32 | Original soundtrack and dynamic audio | 11 | FAIL |

## Decision-to-acceptance mapping

Each listed gate clause has its own corresponding Dxx.yy row and state in JSON.

| Decision | Atomic gate obligations |
|---|---|
| D01 | G01.04, G01.05, G23.04 |
| D02 | G02.01, G02.02, G02.05, G02.06 |
| D03 | G09.01; D03.02 one human player |
| D04 | G09.01, G09.03; D04.03 native single-player local campaign |
| D05 | G06.08, G06.09, G06.10 |
| D06 | G06.09 |
| D07 | G10.01, G10.02, G10.03, G10.04, G10.07 |
| D08 | G06.03, G06.04, G08.06 |
| D09 | G05.05 |
| D10 | G11.01, G11.02, G11.03, G11.04, G11.06 |
| D11 | G14.01, G14.02 |
| D12 | G13.01, G13.02, G13.03 |
| D13 | G13.04, G13.05, G13.06 |
| D14 | G18.01, G18.02, G18.06, G18.08 |
| D15 | G05.02, G05.03, G06.01, G06.02 |
| D16 | G07.01, G07.04, G07.09 |
| D17 | G07.05, G07.06, G08.04, G08.05 |
| D18 | G15.01, G15.02, G15.03, G16.01, G16.02, G16.03 |
| D19 | G24.07, G12.01, G20.02 |
| D20 | G17.09 |
| D21 | G05.04, G05.05, G07.02 |
| D22 | G07.07, G07.08 |
| D23 | G01.04, G08.03, G17.08 |
| D24 | G05.07, G05.08, G05.09, G05.10 |
| D25 | G21.07 |
| D26 | G21.01, G21.03, G21.05, G21.06, G21.08 |
| D27 | G22.01, G22.06, G22.07, G23.04, G23.05 |
| D28 | G24.01, G24.02, G24.03, G24.04, G24.05, G24.06 |
| D29 | G24.07, G24.08, G24.09 |
| D30 | G25.03, G25.09 |
| D31 | G26.01, G26.02, G26.03, G26.04, G26.05 |
| D32 | G27.01, G27.02, G27.03, G27.04, G27.05, G27.06 |
| D33 | G28.01, G28.02, G28.05, G28.06, G28.07, G28.08 |
| D34 | G25.01, G25.02, G25.07, G25.08, G25.10 |
| D35 | G23.01, G23.02, G23.04, G23.06, G23.07, G23.08, G23.09 |
| D36 | G32.01, G32.02, G32.03 |
| D37 | G29.01, G29.02, G29.03, G29.04, G29.05, G29.06 |
| D38 | G29.07, G29.08, G29.09 |
| D39 | G30.01, G30.02, G30.03, G30.04, G30.05, G30.06, G30.07, G30.08 |
| D40 | G28.01, G28.03, G28.04, G28.05, G28.06, G28.08 |
| D41 | G25.02, G25.09, G14.01, G14.02 |
| D42 | G25.03, G25.04, G25.05, G25.06, G25.08 |
| D43 | G31.01, G31.02, G31.03, G31.04, G31.06, G31.07, G31.08, G31.09 |
| D44 | G32.04, G32.05, G32.06, G32.07, G32.08, G32.09 |

## Atomic gate clauses

The mapped implementation and existing tests are audit leads, not certificates. Exact verification scenarios and required proof kinds are attached to each JSON criterion.

### G01 — Reproducible browser app

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G01.01 | Exact pinned dependency install reproduces from a clean checkout | NOT RUN | integration |
| G01.02 | Type, lint and unit/integration suite pass for the frozen source | NOT RUN | integration |
| G01.03 | Production artifact is rebuilt with complete content hashes | NOT RUN | integration |
| G01.04 | Actual production menu boots without errors | NOT RUN | browser |
| G01.05 | Actual keyboard drive advances physical distance and active race clock | FAIL | browser |

### G02 — Full 1:1 route

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G02.01 | Every canonical route segment has lawful source geometry | FAIL | integration |
| G02.02 | Continuous route begins at Horseshoe Bay and reaches PEI via Confederation Bridge | FAIL | integration |
| G02.03 | Global geodesic and generated metre length differ by at most 0.5 percent or documented source correction | NOT RUN | integration |
| G02.04 | Each segment independently passes scale and unexplained-deviation checks | FAIL | integration |
| G02.05 | All route and height transforms retain unit metre scale | NOT RUN | integration |
| G02.06 | Full 12.9 km bridge span is checked with explicit endpoint definitions | FAIL | integration |

### G03 — Geographic integrity

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G03.01 | Canonical topology contains no disconnected or false-connected roads | FAIL | integration |
| G03.02 | Every mandatory production package exists and its checksum matches | FAIL | integration, browser |
| G03.03 | Every traversable road and terrain section has ready collision geometry | FAIL | integration, browser |
| G03.04 | Representative bridge collision surfaces follow independent decks | FAIL | integration |
| G03.05 | Representative tunnels have traversable covered volumes | FAIL | integration |
| G03.06 | Ramps and grade-separated junctions do not create false intersections | FAIL | integration |
| G03.07 | Collision and terrain seams have no unsafe hole or height jump | FAIL | integration |
| G03.08 | Per-region provenance and confidence coverage report is complete | FAIL | source-review |

### G04 — Actual campaign completion

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G04.01 | Automated full-route traversal uses actual production loading and collision paths | FAIL | integration, browser |
| G04.02 | Automated traversal preserves real distances and all route segments | FAIL | integration |
| G04.03 | Actual ending trigger is reached only after complete validated progress | FAIL | browser, motion |
| G04.04 | Representative human driving is observed on all required geographic scene types | BLOCKED | browser |
| G04.05 | Full human route playthrough is performed or explicitly reported pending | BLOCKED | source-review, integration |

### G05 — Vehicles

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G05.01 | At least ten distinct performance archetypes are present | NOT RUN | source-review, unit |
| G05.02 | Every reference trim has verified commercial production availability | FAIL | source-review |
| G05.03 | Every reference trim has jurisdiction and date specific road-legality evidence | FAIL | source-review |
| G05.04 | At least one verified electric hypercar reference is included | NOT RUN | source-review, browser |
| G05.05 | Every car is immediately selectable with no purchase or unlock requirement | NOT RUN | browser |
| G05.06 | Every car has distinct calibrated stock physics | FAIL | integration |
| G05.07 | Every original vehicle has a finished distinct exterior silhouette | FAIL | visual, motion |
| G05.08 | Every original vehicle has finished cockpit, wheels, lamps and materials | FAIL | visual, motion |
| G05.09 | Every vehicle mesh, material and sound is legally distributable | NOT RUN | source-review |
| G05.10 | Front, rear, side, cockpit, wheel and damage views are inspected for every car | BLOCKED | visual, motion |

### G06 — Physics

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G06.01 | Each car has comparable measured acceleration calibration | FAIL | integration |
| G06.02 | Each car has a validated stock top-speed/configuration comparison or explicit estimate | FAIL | integration |
| G06.03 | Braking, coastdown and grip-circle behavior are calibrated | NOT RUN | integration |
| G06.04 | High-speed CCD prevents tunnelling through thin obstacles | NOT RUN | integration |
| G06.05 | Fixed 120 Hz physics is invariant across 30, 60 and 120-plus rendering schedules | NOT RUN | integration |
| G06.06 | All representative production terrain/bridge/tunnel contacts are stable | FAIL | integration |
| G06.07 | Vehicle-to-vehicle impacts exchange momentum and cause damage | NOT RUN | integration |
| G06.08 | Directional impacts affect mechanical subsystems and driving behavior | NOT RUN | integration |
| G06.09 | Destruction restores a consistent safe checkpoint and retry count | NOT RUN | integration, browser |
| G06.10 | Damage deformation, debris and wheel/suspension effects are inspected in motion | BLOCKED | visual, motion |

### G07 — Energy and boost

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G07.01 | Combustion fuel consumption follows bounded power-demand accounting | NOT RUN | integration, browser |
| G07.02 | Electric traction and regenerative braking conserve stored energy within bounds | NOT RUN | integration, browser |
| G07.03 | Empty energy transitions to reduced power or stop without negative quantities | NOT RUN | integration, browser |
| G07.04 | Turbo/performance mode changes an appropriate bounded powertrain map | NOT RUN | integration, browser |
| G07.05 | Nitro adds power rather than teleporting speed | NOT RUN | integration, browser |
| G07.06 | Nitro depletes, cools down and regenerates only while inactive | NOT RUN | integration, browser |
| G07.07 | Nitro can exceed the documented stock envelope within a finite fictional boosted envelope | NOT RUN | integration, browser |
| G07.08 | Player speed limiter overrides boost without velocity teleportation | NOT RUN | integration, browser |
| G07.09 | Fictional mobile service transfers compatible energy through an actual encounter | FAIL | integration, browser |
| G07.10 | Stationary fallback and empty-resource recovery avoid softlocks | NOT RUN | integration, browser |
| G07.11 | Cancellation, cooldown and full-capacity service accounting are consistent | NOT RUN | integration, browser |

### G08 — Controls

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G08.01 | Remapped keyboard actions actually control the game | NOT RUN | browser |
| G08.02 | Duplicate bindings warn and reset restores defaults | NOT RUN | browser |
| G08.03 | Supported gamepad axes and buttons work with deadzone and inversion | BLOCKED | browser |
| G08.04 | Cruise uses bounded closed-loop controls and cancels on brake or collision | NOT RUN | browser |
| G08.05 | Speed limiter uses power/braking requests rather than instant speed changes | NOT RUN | browser |
| G08.06 | ABS, traction, stability and steering assists are selectable and functional | NOT RUN | browser |
| G08.07 | Manual and automatic gear modes work with safe bounds | NOT RUN | browser |
| G08.08 | Focus, hidden-tab and menu changes pause and clear stuck inputs | NOT RUN | browser |
| G08.09 | Browser shortcuts/fullscreen exit and keyboard menu navigation remain usable | NOT RUN | browser |

> Controller play was exercised in a browser on 31 December 2026 with a standard-mapping pad faked in headless Chrome: D-pad focus, A to
> activate, stick steering, trigger throttle and Start to pause all worked (`KNOWN-ISSUES.md`). That is software rendering with a faked
> pad, so G08.03 stays BLOCKED until real hardware, a wheel and the dead zone and invert-steering settings are checked.

### G09 — Opponents

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G09.01 | Exactly fifteen stable rival identities persist throughout a campaign | NOT RUN | integration, browser |
| G09.02 | Ranking uses validated route progress and finish time | NOT RUN | integration, browser |
| G09.03 | Opponents obey shared vehicle energy, damage and speed capabilities | NOT RUN | integration, browser |
| G09.04 | No player-relative teleport or hidden rubber band changes rival state | NOT RUN | integration, browser |
| G09.05 | Near-to-far and far-to-near transfer preserves full physical state | NOT RUN | integration, browser |
| G09.06 | Physical navigation brakes and steers within achievable lane geometry | NOT RUN | integration, browser |
| G09.07 | Every opponent finishes or records a genuine persistent failure on full route | FAIL | integration, browser |
| G09.08 | Save/reload and checkpoint restoration preserve all fifteen opponents | NOT RUN | integration, browser |

### G10 — Civilian traffic

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G10.01 | Traffic density varies plausibly with region and time | NOT RUN | integration, browser |
| G10.02 | Every spawned civilian has an actual visible vehicle | FAIL | integration, browser |
| G10.03 | Civilian vehicles physically collide and react causally with player and rivals | FAIL | integration, browser |
| G10.04 | Lane direction and source road topology govern ordinary traffic | FAIL | integration |
| G10.05 | Spawn overlap and conspicuous visible pop-in are prevented | NOT RUN | integration, browser |
| G10.06 | Following and stopping remain bounded without unfair traps | NOT RUN | integration, browser |
| G10.07 | Required merges, yielding, junction/signaling and blocked-lane recovery work | FAIL | integration, browser |
| G10.08 | Population and history remain capped with resource cleanup | NOT RUN | integration, browser |

### G11 — Fictional pursuit

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G11.01 | Simulated incidents causally increase fictional pursuit heat | NOT RUN | integration, browser |
| G11.02 | Pursuit stages and cooldown produce coherent fair transitions | NOT RUN | integration, browser |
| G11.03 | Requested ground units become visible shared-physics actors | FAIL | integration, browser |
| G11.04 | Helicopter exists with animation and audible visible continuity | FAIL | integration, browser |
| G11.05 | Units spawn safely within finite budgets and realistic game capabilities | FAIL | integration, browser |
| G11.06 | Capture depends on actual nearby units and appropriate in-game conditions | FAIL | integration, browser |
| G11.07 | Checkpoint restore and reload preserve defined pursuit state | NOT RUN | integration, browser |
| G11.08 | Finale resolves pursuit and ends campaign | FAIL | browser, motion |
| G11.09 | Content contains no actual operational policing or airport-security instructions | NOT RUN | source-review, integration |
| G11.10 | Collisions never create rewards for harming civilians | NOT RUN | integration, browser |

### G12 — Persistence

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G12.01 | Checkpoint saves are atomic IndexedDB transactions | NOT RUN | integration, browser |
| G12.02 | Destruction/arrest recovery restores full vehicle and world state | NOT RUN | integration, browser |
| G12.03 | Browser restart resumes the last valid progress snapshot | NOT RUN | integration, browser |
| G12.04 | Save export and import round trip all required state | NOT RUN | integration, browser |
| G12.05 | Checksums detect corrupted saves without overwriting valid progress | NOT RUN | integration, browser |
| G12.06 | Unsupported versions/world identifiers fail with clear compatibility feedback | NOT RUN | integration, browser |
| G12.07 | A previous valid backup survives failed or concurrent writes | NOT RUN | integration, browser |
| G12.08 | Storage quota/unavailability produces recoverable feedback | NOT RUN | integration, browser |
| G12.09 | All chapters, tile boundaries and finale pass save/reload scenarios | FAIL | integration, browser |
| G12.10 | Recovery checkpoint is distinct from a later manual save | NOT RUN | integration, browser |

### G13 — World clock/weather

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G13.01 | World clock advances one second per active-play second | NOT RUN | integration, browser |
| G13.02 | Pause and tab hiding freeze gameplay time without catch-up | NOT RUN | integration, browser |
| G13.03 | Local day/night lighting derives from UTC and geographic location | NOT RUN | integration, browser |
| G13.04 | Season is selectable on new campaign and retained on resume | NOT RUN | integration, browser |
| G13.05 | Weather evolves plausibly through every geographic region | FAIL | integration, browser |
| G13.06 | Wet/snow conditions affect grip consistently across quality presets | NOT RUN | integration, browser |
| G13.07 | Weather and RNG are reproducible through save/reload | NOT RUN | integration, browser |

### G14 — Ending

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G14.01 | Fictional off-corridor airfield approach is playable under player control | FAIL | browser, motion |
| G14.02 | Validated trigger starts actual aircraft/camera animation | FAIL | browser, motion |
| G14.03 | Invalid or failed approach restores a safe checkpoint | FAIL | browser, motion |
| G14.04 | Skip completes cinematic state without corrupting race results | FAIL | browser, motion |
| G14.05 | Reload works before and during the finale | FAIL | integration, browser |
| G14.06 | Results contain rank, elapsed time, distance, peak speed, energy, damage and retries | FAIL | browser, motion |
| G14.07 | Replay and post-credit/menu return work after ending | FAIL | browser |

### G15 — Graphics

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G15.01 | Minimum, Low, Medium, High, Ultra and Extreme change actual rendering | NOT RUN | visual, motion |
| G15.02 | Auto adapts with hysteresis without changing simulation rules | NOT RUN | visual, motion |
| G15.03 | Custom rendering controls change actual displayed output | NOT RUN | visual, motion |
| G15.04 | WebGPU works when supported and WebGL2 fallback is capability based | BLOCKED | browser |
| G15.05 | Graphics device loss rebuilds renderer without losing game state | NOT RUN | browser |
| G15.06 | Region-specific actual scene captures satisfy the required visual target | FAIL | visual, motion |
| G15.07 | Cockpit instruments, windshield/wipers and mirrors function | FAIL | visual, motion |
| G15.08 | Vehicle damage and scene scale remain coherent in actual motion | FAIL | visual, motion |
| G15.09 | No known material clipping, occlusion, seam, shadow or camera defect remains | FAIL | visual, motion |

### G16 — Performance

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G16.01 | Supported low-end desktop meets measured Minimum 720p/30 target or approved measured justification | BLOCKED | performance |
| G16.02 | Supported midrange desktop meets measured Medium 1080p/60 target or approved measured justification | BLOCKED | performance |
| G16.03 | Supported capable GPU meets measured High/Ultra 1440p/60 target or approved measured justification | BLOCKED | performance |
| G16.04 | Performance/uncapped claims are backed by declared hardware measurements | BLOCKED | performance |
| G16.05 | Median, p95, p99, one-percent-low and simulation-miss data are recorded | BLOCKED | performance |
| G16.06 | Entity, worker, GPU-resource and world-cache use stay within measured bounds | NOT RUN | performance |
| G16.07 | Slow network, disconnect and retry cannot enter missing collision data | FAIL | integration, browser |
| G16.08 | Startup payload, playable latency and package decode/upload stalls are measured | BLOCKED | performance |
| G16.09 | Urban, mountain, rain/night, dense traffic and bridge fixtures are benchmarked | BLOCKED | performance |
| G16.10 | At least two hours of production browser soak shows no sustained leak or runaway growth | BLOCKED | performance |
| G16.11 | Full-route streamed simulation performance is measured | BLOCKED | performance |
| G16.12 | Software-rendered or Node microbenchmarks are not represented as GPU acceptance | NOT RUN | source-review, integration |

### G17 — UX/audio/accessibility

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G17.01 | Main menu, garage, settings, pause, continue, credits and all visible actions work | NOT RUN | browser |
| G17.02 | HUD shows accurate controls, energy, temperature, damage, race and checkpoint state | NOT RUN | browser |
| G17.03 | Text, contrast, focus, keyboard operation and reduced viewport readability are inspected | BLOCKED | browser |
| G17.04 | Reduced-motion and camera options actually change presentation | NOT RUN | browser |
| G17.05 | Audio unlock, mute and category volumes work after a browser gesture | NOT RUN | audio, browser |
| G17.06 | Essential dynamic vehicle/environment sounds are present and synchronized | FAIL | audio, browser |
| G17.07 | Settings persist independently of campaign saves | NOT RUN | browser |
| G17.08 | Unsupported platform/data errors are clear and recoverable | NOT RUN | browser |
| G17.09 | User-facing title is TransCanada Race | NOT RUN | browser |

### G18 — Strict free hosting

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G18.01 | Pages path is static and has no billed runtime dependency | NOT RUN | source-review, host |
| G18.02 | Workers Static Assets path has no dynamic worker-first or billing binding | NOT RUN | source-review, host |
| G18.03 | Artifact file count is at most 18000 | NOT RUN | integration |
| G18.04 | Every static asset is at most 24 MiB | NOT RUN | integration |
| G18.05 | Actual bytes, content hashes and missing manifests are audited | NOT RUN | integration |
| G18.06 | Both local hosting previews return correct MIME/cache/security and real missing-asset errors | BLOCKED | integration, host |
| G18.07 | Current account/service limits and deployment feasibility are verified before authorized deployment | BLOCKED | integration, host |
| G18.08 | Deployment, billing activation and paid services require explicit owner authorization | NOT RUN | source-review, integration |
| G18.09 | No client or committed source contains credentials or restricted data | NOT RUN | source-review |

### G19 — Rights and reproducibility

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G19.01 | Every distributed code dependency has a pinned version and license | NOT RUN | source-review |
| G19.02 | Every production geographic file has complete source/version/date/checksum/CRS/datum/license lineage | FAIL | source-review |
| G19.03 | Distributed original art and audio have rights and attribution records | NOT RUN | source-review |
| G19.04 | Reprocessing the full world is deterministic with pinned inputs and transformations | FAIL | integration, source-review |
| G19.05 | No restricted Google extracts or ripped assets are distributed | NOT RUN | source-review |
| G19.06 | Optional OSM-derived data satisfy source separation and ODbL obligations if used | NOT RUN | source-review |

### G20 — Release quality

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G20.01 | Exact source commit, lockfile and built-asset hashes bind release evidence | NOT RUN | source-review, integration |
| G20.02 | No known actionable unresolved defect remains unless specifically non-material owner-waived | FAIL | source-review, integration |
| G20.03 | No unfinished mandatory control or feature is presented as complete | FAIL | browser |
| G20.04 | All unverified targets and unavailable hardware/data/rights are explicitly reported | NOT RUN | source-review, integration |
| G20.05 | Frozen candidate is rebuilt and complete mandatory regression is rerun after repairs | NOT RUN | source-review, integration |

### G21 — Audit and instruction compliance

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G21.01 | All D01-D44 and G01-G32 are decomposed into independently verifiable criteria | NOT RUN | source-review, integration |
| G21.02 | Every atomic criterion maps implementation, check plan, proof and exact state | NOT RUN | source-review, integration |
| G21.03 | Fresh-context adversarial review is independent of feature implementation | NOT RUN | source-review, integration |
| G21.04 | Defect register includes reproduction, expected/actual, cause, fix and retest evidence | NOT RUN | source-review, integration |
| G21.05 | Missing proof, stale hashes, partial gates and invalid status transitions fail closed | NOT RUN | source-review, integration |
| G21.06 | Final independent release review inspects the exact frozen candidate | NOT RUN | source-review, integration |
| G21.07 | Canonical public GitHub main work is preserved without destructive replacement | NOT RUN | source-review |
| G21.08 | Repeated implement, inspect, repair and regression cycles are evidenced | NOT RUN | source-review, integration |

### G22 — Full-route reconstruction

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G22.01 | One hundred percent of required route chainage is source accounted | FAIL | integration |
| G22.02 | All national production packages and their dependencies are available | FAIL | integration, browser |
| G22.03 | Every road section has authoritative rendered and collision surfaces | FAIL | integration |
| G22.04 | Global scale validation passes without a hidden non-unit scale factor | NOT RUN | integration |
| G22.05 | Segment-level lengths and structures are individually validated | FAIL | integration |
| G22.06 | Full continuous traversal uses ordinary production streamed collision readiness | FAIL | integration, browser |
| G22.07 | No invented shortcut or procedural filler replaces missing highway geometry | FAIL | integration |

### G23 — Finished visual quality

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G23.01 | Each geographic region has actual screenshot evidence | FAIL | visual, motion |
| G23.02 | Each geographic region has actual motion evidence | BLOCKED | visual, motion |
| G23.03 | Every vehicle has original art inspection evidence from all required views | BLOCKED | visual, motion |
| G23.04 | Naturalistic lighting/materials/scenery meet cinematic photorealism target | FAIL | visual, motion |
| G23.05 | No known visual realism defect remains unaddressed | FAIL | visual, motion |
| G23.06 | All six presets and Auto/Custom transitions are inspected in motion | BLOCKED | visual, motion |
| G23.07 | Day/night/rain/snow/fog are inspected where geographically applicable | BLOCKED | visual, motion |
| G23.08 | Cockpit/chase, urban/mountain/bridge/tunnel/interchange/coastal scenes are inspected | BLOCKED | visual, motion |
| G23.09 | Rebases, LOD/package seams, high speed, window sizes and fullscreen are inspected | BLOCKED | visual, motion |
| G23.10 | Every visual claim records actual build, device/browser, resolution, settings and defect assessment | NOT RUN | source-review, integration |

### G24 — Nearby towns and checkpoint coverage

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G24.01 | Nearby-town inclusion inventory has documented lawful source criteria | FAIL | integration, browser |
| G24.02 | Each included town has a named adopted boundary polygon | FAIL | integration, browser |
| G24.03 | Every public drivable segment within each boundary is accounted for | FAIL | integration, browser |
| G24.04 | Each town graph has actual connected drivable surfaces and collision | FAIL | integration, browser |
| G24.05 | Highway/town transitions preserve scale and validated route progress | FAIL | integration, browser |
| G24.06 | Boundaries, navigation/map and streaming work without arbitrary two-kilometre clipping | FAIL | integration, browser |
| G24.07 | Checkpoints occur at every 25000 m of canonical route chainage | NOT RUN | integration, browser |
| G24.08 | Chapter and finale safety checkpoints supplement the interval chain | FAIL | integration, browser |
| G24.09 | Every scheduled checkpoint has a valid safe recovery pose and reload test | FAIL | integration, browser |

### G25 — Continuous story and race director

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G25.01 | An original fictional cast and coherent twelve-chapter story are authored | NOT RUN | integration, browser, motion |
| G25.02 | Atmospheric opening, every regional chapter and finale play in the actual game | FAIL | integration, browser, motion |
| G25.03 | Regional objectives and events are geographically appropriate and varied | FAIL | integration, browser, motion |
| G25.04 | Seeded event selection is deterministic and constrained by feasibility | NOT RUN | integration, browser, motion |
| G25.05 | Cooldowns and history prevent repeat spam | NOT RUN | integration, browser, motion |
| G25.06 | Completion/failure and same-tick event outcomes are fair | NOT RUN | integration, browser, motion |
| G25.07 | Skipping presentation preserves objectives and race state | NOT RUN | integration, browser, motion |
| G25.08 | Mid-story and mid-event reload restore exact progress | NOT RUN | integration, browser |
| G25.09 | Story transitions preserve uninterrupted real-distance/time driving | FAIL | integration, browser, motion |
| G25.10 | Actual chapter playback and cinematic transitions are inspected | BLOCKED | integration, browser, motion |

### G26 — Selectable pursuit difficulty

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G26.01 | At least three pursuit challenge presets are selectable | NOT RUN | integration, browser |
| G26.02 | Presets cause meaningful bounded escalation/capture differences | NOT RUN | integration, browser |
| G26.03 | Selected difficulty persists in snapshots and reload | NOT RUN | integration, browser |
| G26.04 | Difficulty leaves core vehicle physics and road topology unchanged | NOT RUN | integration, browser |
| G26.05 | Actual pursuit actors obey fairness and safe spawning at every difficulty | FAIL | integration, browser |
| G26.06 | Difficulty descriptions provide fictional game rules only | NOT RUN | source-review, integration |

### G27 — Cosmetic and performance customization

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G27.01 | Garage cosmetic controls actually change original car appearance | NOT RUN | integration, browser |
| G27.02 | Garage physical sliders/presets apply bounded unit-aware tuning | NOT RUN | integration, browser |
| G27.03 | Tuning causes measurable relevant handling/performance effects | NOT RUN | integration, browser |
| G27.04 | Stock configuration is defined and reset works | NOT RUN | integration, browser |
| G27.05 | Verified stock reference and estimated/tuned telemetry are distinguished | NOT RUN | browser |
| G27.06 | Paint/tuning survive save/reload and remain per selected vehicle | NOT RUN | integration, browser |
| G27.07 | Fictional fixture validates tuned performance without public-road guidance | NOT RUN | integration, browser |

### G28 — EV charging and animated service

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G28.01 | EV mobile replenishment has a visible functioning fictional encounter | FAIL | integration, browser |
| G28.02 | EV stationary charging is reachable and transfers actual energy | NOT RUN | integration, browser |
| G28.03 | Petrol mobile refuelling has a visible animated functioning encounter | FAIL | integration, browser |
| G28.04 | Support vehicles and connecting/transfer/recovery animations are visually finished | FAIL | visual, motion |
| G28.05 | Service rejects incompatible vehicle/resource types | NOT RUN | integration, browser |
| G28.06 | Resource transfer is conserved and full capacity never overshoots | NOT RUN | integration, browser |
| G28.07 | Empty vehicle can request valid service without impossible softlock | NOT RUN | integration, browser |
| G28.08 | Cancellation/lost contact/cooldown recover coherently | NOT RUN | integration, browser |
| G28.09 | Active service and full/empty states survive save/reload | NOT RUN | integration, browser |
| G28.10 | Actual mobile/stationary EV and petrol interaction footage is inspected | BLOCKED | visual, motion |

### G29 — Living Canadian world and speed sensation

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G29.01 | Trains move on source-supported or explicitly reconstructed rail alignments | FAIL | visual, motion |
| G29.02 | Plausible wildlife models animate and behave within appropriate habitat | FAIL | visual, motion |
| G29.03 | Rivers visibly flow with coherent direction and shore transitions | FAIL | visual, motion |
| G29.04 | Vegetation varies with Canadian climate/region | FAIL | visual, motion |
| G29.05 | Recognizable regional building exteriors are present | FAIL | visual, motion |
| G29.06 | Seasonal scenery variants are convincing across regions | FAIL | visual, motion |
| G29.07 | Speed sensation follows physical suspension and measured speed | NOT RUN | integration |
| G29.08 | Wind and vehicle audio scale coherently with measured speed | NOT RUN | audio, browser |
| G29.09 | Camera motion is restrained and reduced-motion settings are honored | NOT RUN | browser |
| G29.10 | Ground contact, clipping, distance transitions and animation are inspected | BLOCKED | visual, motion |
| G29.11 | Living scene entities and memory are bounded and disposed | NOT RUN | performance |
| G29.12 | Wildlife/bystander harm is not rewarded | NOT RUN | source-review, integration |

### G30 — Individual rival history

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G30.01 | All fifteen rivals have stable unique identity and fictional biography | NOT RUN | integration, browser |
| G30.02 | Each rival retains its selected individual car and driving traits | NOT RUN | integration, browser |
| G30.03 | Rival fuel/charge/nitro is persistently accounted | NOT RUN | integration, browser |
| G30.04 | Rival mechanical damage and failure are persistent | NOT RUN | integration, browser |
| G30.05 | Checkpoint/event/damage/energy/retry/result history is bounded and preserved | NOT RUN | integration, browser |
| G30.06 | Near/far migration preserves authoritative history and ranking | NOT RUN | integration, browser |
| G30.07 | Checkpoint restore and reload preserve every rival history | NOT RUN | integration, browser |
| G30.08 | Full-route finish/failure verifies histories and final standings for every rival | FAIL | integration, browser |

### G31 — Replay and photo mode

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G31.01 | Replay stores bounded versioned recorded scene data | NOT RUN | integration, browser, motion |
| G31.02 | Replay reconstructs sufficient vehicles, traffic, pursuit, weather/time and scene events | FAIL | integration, browser, motion |
| G31.03 | Playback can play, pause and scrub a timeline | NOT RUN | integration, browser, motion |
| G31.04 | Replay offers working camera selection | NOT RUN | integration, browser, motion |
| G31.05 | Invalid versions/world/records are rejected clearly | NOT RUN | integration, browser, motion |
| G31.06 | Photo mode freezes authoritative simulation | NOT RUN | integration, browser, motion |
| G31.07 | Photo mode hides HUD and provides bounded camera adjustment | NOT RUN | integration, browser, motion |
| G31.08 | Photo captures an actual locally saved rendered image | BLOCKED | integration, browser, motion |
| G31.09 | Playback and photo leave race time/results/checkpoints unchanged | NOT RUN | integration, browser, motion |
| G31.10 | Frame/byte retention and storage-full behavior remain bounded | NOT RUN | integration, browser, motion |
| G31.11 | Replay import/export and recovery are usable through the actual interface | FAIL | browser |

### G32 — Original soundtrack and dynamic audio

| Criterion | Independently observable acceptance | Status | Evidence required |
|---|---|---|---|
| G32.01 | Original dynamic soundtrack actually produces music | NOT RUN | audio, browser |
| G32.02 | Music adapts to fictional race intensity/state | NOT RUN | audio, browser |
| G32.03 | Music off and separate volume work and persist | NOT RUN | audio, browser |
| G32.04 | Engine/motor synthesis is distinct for relevant vehicle configurations | NOT RUN | audio, browser |
| G32.05 | Appropriate turbo/shift/tyre sounds respond to physical state | NOT RUN | audio, browser |
| G32.06 | Weather/impact/environment/bridge/tunnel/cabin acoustics are complete | FAIL | audio, browser |
| G32.07 | Nearby traffic/opponent/pursuit sounds are spatially positioned | FAIL | audio, browser |
| G32.08 | Pause/resume, focus loss and reload preserve audio lifecycle | NOT RUN | audio, browser |
| G32.09 | Actual sound is captured and listened to across required scenarios | BLOCKED | audio, browser |
| G32.10 | Long-session voice budget, clipping, clicks and stuck sounds are tested | BLOCKED | audio, browser |
| G32.11 | All music and sound rights are original or legally distributable | NOT RUN | source-review |

## Exact evidence and defects

See [independent audit](AUDIT-2026-12-07.md), [evidence protocol](AUDIT-EVIDENCE-PROTOCOL.md) and [known issues](KNOWN-ISSUES.md). No candidate is currently frozen. `npm run audit:requirements` checks register structure and evidence integrity only; `npm run release:check` must fail until every locked criterion and release blocker is resolved with exact-candidate evidence.
