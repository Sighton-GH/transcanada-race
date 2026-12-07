# Mandatory acceptance gates

Every row requires actual evidence from the exact release candidate. Mark PASS, FAIL, BLOCKED, or NOT RUN; no implied PASS. The owner may revise requirements explicitly, never silently. Proposed numeric targets need measurement; mark unmet hardware validation pending.

| ID | Release gate | Minimum evidence |
|---|---|---|
| G01 | Reproducible browser app | clean install/build, pinned lockfile, launch and drive in production preview |
| G02 | Full 1:1 route | source-backed complete graph, geodesic vs generated lengths within 0.5% or explained source corrections, no scale factor, real-scale bridge check |
| G03 | Geographic integrity | full-route topology, no missing tiles/voids, representative bridge/tunnel/ramp collision, coverage/provenance report |
| G04 | Actual campaign completion | automated full-route simulation and verified end trigger; human-play coverage clearly documented |
| G05 | Vehicles | >=10 verified production road-car reference trims, including EVs; all immediately selectable; distinct calibrated physics; finished original approximate models accepted, with distributable rights and per-car art inspection |
| G06 | Physics | measured per-car calibration, stable high-speed CCD, timestep consistency, terrain/vehicle collision, real damage effects and restart |
| G07 | Energy and boost | fuel/EV logic, performance mode, regenerating nitro capable of exceeding stock top speed with bounded physical behaviour, limiter override, abstract moving service plus fallback, no softlocks, tests |
| G08 | Controls | working remappable keyboard, gamepad where supported, speed limiter/cruise, assist choices, manual/automatic gears, browser focus handling |
| G09 | Opponents | exactly 15 persistent AI, correct ranking, plausible resource usage, no teleport/rubber-band cheats, near/far consistency |
| G10 | Civilian traffic | variable regional traffic, correct directions, interaction/collisions, no spawn overlap, capped population |
| G11 | Fictional pursuit | escalation from simulated incidents, police and helicopters, fair state transitions, reset and finish; no real operational details |
| G12 | Persistence | checkpoint saves, destruction restart, reload, export/import, integrity and version compatibility, no lost progress on tested flows |
| G13 | World clock/weather | active-play real-time progression, day/night, selectable seasons, plausible regional weather, physics consistency |
| G14 | Ending | player-controlled fictional approach, cinematic, success/failure/skip/reload, final stats |
| G15 | Graphics | all presets plus Auto/Custom; WebGPU and WebGL2 capability-based behavior; verified scene/cockpit/damage/region visual evidence and no known material visual defect |
| G16 | Performance | actual benchmarks on declared hardware, stable frame pacing, bounded memory/cache, stress/soak and streaming tests; no fabricated results |
| G17 | UX/audio/accessibility | working menus/HUD/options, readable keyboard-accessible UI, functioning audio, appropriate motion/audio settings |
| G18 | Strict free hosting | static-first configs, budget audit <=18k files and <=24 MiB/file, no billing-enabled runtime dependencies, both deployment paths tested to extent authorized |
| G19 | Rights and reproducibility | source/data/asset license register, redistributability and attribution, deterministic pipeline; no restricted Google extracts or ripped assets |
| G20 | Release quality | exact revision test report, zero known actionable unresolved defects unless explicitly owner-waived and non-material, no unfinished core controls, honest unverified targets |
| G21 | Audit and instruction compliance | complete atomic requirement traceability, fresh-context adversarial review where supported or clearly identified self-review, defect log and closure evidence, independent-style release review on exact candidate |
| G22 | Full-route reconstruction | 100% connected source-backed route geometry, complete packages and collision surfaces, segment-level and global scale checks, full-route automated streamed traversal, no missing segments or fabricated shortcuts; audit evidence in document 23 |
| G23 | Finished visual quality | region-by-region screenshot and motion evidence, original vehicle art inspections, high-quality lighting/materials/scenery, no known visual realism defects; all preset transitions tested, document 23 checklist |
| G24 | Nearby towns and checkpoint coverage | Published source-backed inventory, full public-road graph in each included town, boundary/navigation/streaming tests, every 25 km checkpoint plus recovery/reload; no arbitrary 2 km cut. |
| G25 | Continuous story and race director | Original fictional story with intro, every regional chapter, events and finale; deterministic seeded tests of event diversity, fairness, cooldown, completion, skip and reload; actual chapter playback evidence. |
| G26 | Selectable pursuit difficulty | At least three working fictional challenge presets, meaningful state differences, persistence, unchanged core simulation, no unfair spawns or real operational guidance. |
| G27 | Cosmetic and performance customization | Working garage, original paint/cosmetic options, bounded in-game tuning with measurable physics effects, stock vs tuned telemetry, persistence and resets. |
| G28 | EV charging and animated service | Working mobile fictional support plus stationary charging; petrol service also animated; actual interactions and resource accounting, visual evidence, cancellation, full/empty states and save/reload. |
| G29 | Living Canadian world and speed sensation | Actual moving trains, wildlife, flowing rivers, regional vegetation/architecture and seasons; coverage and animation inspection; credible suspension/wind/motion, no clipping or unbounded entity growth. |
| G30 | Individual rival history | All 15 stable fictional rivals have unique identity/traits/car and persistent energy, damage and event history, verified through migration, checkpoint restore and finish. |
| G31 | Replay and photo mode | Replay from recorded data with camera/timeline; photo mode with capture and clean HUD; integrity checks, bounded storage, no change to authoritative gameplay state. |
| G32 | Original soundtrack and dynamic audio | Working optional original adaptive soundtrack, distinct engine/motor/shift/turbo where relevant/tyre/weather/acoustics; actual sound evidence, music off and volume persistence, lifecycle and long-session tests. |

Final delivery: provide runnable source and artifact, setup/deploy guide, controls, data and asset manifest, screenshots/recording evidence, raw tests/benchmarks, and gate matrix. Release only on demonstrated mandatory PASS; otherwise name the specific pre-release milestone and blockers. Cloud deployment may be pending owner authorization; do not claim it was deployed.
