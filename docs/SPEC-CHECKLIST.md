# Planning and specification checklist

Audit date 12 December 2026, branch `r4-specs` on top of `d57f171`
(development branch `fix-driving-and-hope-road`). **PRE-RELEASE: this
checklist is a development audit, not release evidence.** It does not
change any status in `docs/requirements.json`; only a frozen clean
candidate with bound evidence can do that (`scripts/check-requirements.mjs`).

## How each item was checked

- **done**: what the item asks for is in the code on this branch and is
  covered by automated tests that pass here. Release-grade proof
  (physical GPU browser, human play, listening, hosting) can still be
  missing and is noted.
- **partly done**: some of it is implemented and tested; the missing part
  is named.
- **not done**: absent, or only source inventories or offline candidates.

Evidence was taken from the code and from `npx vitest run` on this branch
(82 files: 75 passed, 7 opt-in files skipped; 743 tests passed, 56 skipped,
0 failed, before this branch's additions; with them `npm run verify` passes
with 752 tests passed and 56 skipped). Test counts below are passing
tests in that run. Browser specs (`tests/browser/*`, `tests/storage-browser.mjs`)
could not run here: there is no GPU or WebGL and the Playwright Chromium
download is blocked. On-screen checks therefore rely on the software
rasteriser renders made by the area helpers (`tests/corridor-snapshots.test.ts`),
which check geometry only.

Sources read: `AGENTS.md`, `README.md`, `docs/REQUIREMENTS.md`,
`docs/requirements.json` (76 requirements, 448 atomic criteria),
`docs/issues.json`, `docs/ACTIVE-WORK.md`, `docs/STATUS.md`,
`docs/KNOWN-ISSUES.md`, `docs/CAMPAIGN.md`, `docs/DECISIONS.md`,
`docs/CODEX-HANDOVER.md`, `docs/prompt-pack/16-DEVELOPMENT-PLAN.md` and
the time-zone clause of `08-GRAPHICS.md`, `scripts/check-requirements.mjs`.
A search of `src`, `tests`, `scripts` and `tools` found no TODO, FIXME,
XXX or HACK comments. The GitHub issue list for the public repository was
not readable from this session (the API answered that repository access
is not enabled), so open GitHub issues are not included.

Scope note: the owner's 9 December decision (`docs/DECISIONS.md`) makes
Horseshoe Bay to Hope the first public build, with Calgary, the aircraft
finale and the route to PEI as later milestones. Statuses below are judged
against each requirement as written; the note says where the Hope scope is
met.

## Summary

| Status | Requirements (D01–D44, G01–G32) |
| --- | --- |
| done | 9 |
| partly done | 58 |
| not done | 9 |

Areas of the 67 unfinished requirements (primary owner; many also touch
other areas):

| Area | Unfinished requirements |
| --- | --- |
| route extension to Calgary | D02, D11, D27, D41, G02, G04, G14, G22 |
| interchanges/overpasses | G03 |
| trees/vegetation | D37, G29 |
| road markings | (none primary; G23, D35, G15.06 visual quality share it) |
| median/water/bridges/colours | (none primary; G03.04, G23, D35, D37 rivers share it) |
| opponents/traffic/police/fuel | D07, D10, D16, D31, D33, D39, D40, G07, G09, G10, G11, G26, G28, G30 |
| controls/nitro | G08 |
| other | D01, D05, D12, D13, D14, D15, D18, D19, D23, D24, D25, D26, D28, D29, D30, D32, D34, D35, D36, D38, D42, D43, D44, G01, G05, G06, G12, G13, G15, G16, G17, G18, G19, G20, G21, G23, G24, G25, G27, G31, G32 |

## Member's round-4 requests

| ID | Source | Request | Status | Evidence checked | Owner |
| --- | --- | --- | --- | --- | --- |
| R4-01 | timeline | Keep extending the game to Calgary | not done | Drivable data ends at Hope, km 171.36 (`src/world/route.ts`, `HOPE_SCORING_CHAINAGE_M`). Calgary data exists only as source inventories and opt-in pilots: `assets/geodata/calgary-*`, `src/race/calgary-boarding.ts` (6 tests pass), `tests/calgary-exposed-pilot.test.ts` (12 skipped, opt-in). | route extension to Calgary |
| R4-02 | timeline | Audit carefully for realism | partly done | Corridor lanes, shoulders and opposite carriageway from OSM-checked data (`tools/corridor/hope-highway-1.json`); software renders only. Each area helper re-renders its own spots. | all areas |
| R4-03 | timeline | Keyboard controls are good | partly done | WASD plus arrows, Q/E gears, F service, R recovery, remapping with unique-key validation (`src/app/input.ts`, `src/app/settings.ts`; `tests/driver-input.test.ts` 7, `tests/runtime-ui.test.ts` 68). Not checked in a real browser here. | controls/nitro |
| R4-04 | timeline | Police actually chase | partly done | Police units dispatch with lights and shared physics (`src/ai/world-actors.ts`, 16 + 4 tests). Responding units drive at no more than 1.4 times the road speed (about 140 km/h on Highway 1) and withdraw once 80 m ahead of the player, so they cannot keep up with a hypercar. Capture only counts stopped units. | opponents/traffic/police/fuel |
| R4-05 | timeline | Fuelling works | partly done | Fuel, battery and service state machine with mobile (F) and stationary service (`src/vehicles/service.ts`, `tests/vehicle-physics.test.ts` 26, `tests/energy-ledger.test.ts`). Stationary service points are hard-coded at km 0, 2, 4 and 6 only (`src/app/game.ts`, `servicePointsM`); none are source-backed on the 171 km Hope route. | opponents/traffic/police/fuel |
| R4-06 | timeline | Shift for nitro works | partly done | Nitro is bound to left Shift (`DEFAULT_BINDINGS.nitro = 'ShiftLeft'`); right Shift does nothing. Boost physics tested (`tests/vehicle-physics.test.ts`). | controls/nitro |
| R4-07 | timeline | Everything in the repo for planning and specs is done | not done | This checklist: 9 of 76 mandatory requirements done in code, none release-verified. | this audit |

## Mandatory requirements

| ID | Source | Requirement | Status | Evidence checked (code; tests passing here) | Area |
| --- | --- | --- | --- | --- | --- |
| D01 | requirements.json | Native realistic 3D web game | partly done | Babylon 9.38 + Rapier app builds (`src/app/game.ts`, `src/render/renderer.ts`). Physical GPU boot failed (TCR-021); realism not accepted (TCR-007). | other |
| D02 | requirements.json | Continuous 1:1 corridor Horseshoe Bay to PEI | partly done | 78 tiles to Hope drive end to end in the opt-in through-drive test (STATUS 12 Dec). National path is an offline candidate (`assets/geodata/national-*`). No Calgary or PEI drivable data. | route extension to Calgary |
| D03 | requirements.json | 16 racers | done | `createCampaign` builds 15 rivals plus the player (`src/race/campaign.ts`; `campaign.test.ts` 31, `campaign-standings.test.ts` 5). Browser grid run still open (TCR-024). | opponents/traffic/police/fuel |
| D04 | requirements.json | Single player against AI | done | Shared Rapier rival coordinator (`src/ai/physical-agents.ts`; `physical-agents.test.ts` 15). | opponents/traffic/police/fuel |
| D05 | requirements.json | Full damage and destruction | partly done | Subsystem damage and destroyed state (`src/vehicles/damage.ts`; `vehicle-contact-reaction.test.ts` 10). No visible deformation or debris in the renderer. | other |
| D06 | requirements.json | Serious crash resets to checkpoint | done | `restoreCheckpoint` and recovery flow (`src/race/campaign.ts`, `src/app/game.ts`; `runtime-ui.test.ts`, `storage.test.ts`). Browser check pending. | other |
| D07 | requirements.json | Realistic variable traffic | partly done | Seeded civilians as physical actors (`src/ai/traffic.ts`, `src/ai/world-actors.ts`; `campaign-traffic.test.ts` 7). No junctions, merges or source-backed density (TCR-004, TCR-023). | opponents/traffic/police/fuel |
| D08 | requirements.json | Simulation with optional assists | done | ABS, traction, stability, steering help and automatic gearbox reach `stepVehicle` (`src/app/game.ts`, `src/vehicles/dynamics.ts`; `vehicle-physics.test.ts` 26, `vehicle-handling.test.ts`). | controls/nitro |
| D09 | requirements.json | All cars unlocked | done | Garage lists all ten cars with no unlock state (`src/ui/interface.ts`, `src/vehicles/definitions.ts`; `runtime-ui.test.ts`). | other |
| D10 | requirements.json | Escalating fictional police and helicopters | partly done | Heat stages, unit requests and helicopter actor exist (`src/ai/pursuit.ts`, `src/ai/helicopter.ts`). Units cannot keep pace with the player (R4-04); release route acceptance open (TCR-005). | opponents/traffic/police/fuel |
| D11 | requirements.json | Player-controlled approach to fictional aircraft | partly done | State machine and Calgary boarding helpers (`src/race/campaign.ts`, `src/race/calgary-boarding.ts`, `src/render/boarding-aircraft.ts`). No airfield in drivable data (TCR-006). | route extension to Calgary |
| D12 | requirements.json | Real-time 24-hour cycle | partly done | Clock advances with active play only; sun from UTC and coordinates (`src/render/solar.ts`). The HUD clock is fixed to `America/Vancouver` and labelled PT (`src/ui/interface.ts`), so it will be wrong east of the Pacific/Mountain boundary; 08-GRAPHICS asks for time-zone labels. | other (shared with Calgary) |
| D13 | requirements.json | Configurable seasons with regional weather | partly done | Season and weather selectable at start, seeded weather (`src/race/weather.ts`; `campaign.test.ts`). No regional climate across the route; seasonal scenery missing. | other |
| D14 | requirements.json | Cloudflare Free hosting | partly done | Static build and budget audit pass (`scripts/check-deploy-budget.mjs`, `wrangler.jsonc`; `deploy-audit.test.ts` 2). Deployment needs the member's authorisation (TCR-018). | other |
| D15 | requirements.json | Road-legal hypercar performance references | partly done | Reference and provenance records (`src/vehicles/provenance.ts`; `vehicle-reference.test.ts` 4). Ten dossiers not verified (TCR-009). | other |
| D16 | requirements.json | Fuel, turbo/performance, mobile service | partly done | Implemented and tested (`src/vehicles/service.ts`, `powertrain.ts`). Stationary points only in the first 6 km (R4-05); service encounter acceptance open (TCR-013). | opponents/traffic/police/fuel |
| D17 | requirements.json | Regenerating nitro and speed control | done | Nitro depletes, cools down and regenerates; cruise and limiter use power and brake requests (`src/vehicles/dynamics.ts`; `vehicle-physics.test.ts` 26). Left Shift only (R4-06). | controls/nitro |
| D18 | requirements.json | Scalable graphics and hardware adaptation | partly done | Presets and Auto render scale (`src/render/quality.ts`, `renderer.ts`). Hardware measurements blocked (TCR-008). | other |
| D19 | requirements.json | Checkpoints and quality without known defects | partly done | 25 km checkpoints work in the headless drive; 25 open issues remain. | other |
| D20 | requirements.json | Official name TransCanada Race | done | `index.html` title, menu wordmark (`runtime-ui.test.ts`). | other |
| D21 | requirements.json | Electric hypercars included | done | `aurora-e` and `vesper-e` are electric (`src/vehicles/definitions.ts`; `vehicle-calibration.test.ts`). | other |
| D22 | requirements.json | Nitro may exceed factory top speed | done | Finite boosted envelope above stock (`src/vehicles/dynamics.ts`; `vehicle-physics.test.ts`). | controls/nitro |
| D23 | requirements.json | Desktop browser focus | partly done | Desktop layout, small-screen notice, gamepad deadzone/inversion in code (`src/app/input.ts`, `style.css`). GPU boot failure (TCR-021); gamepad hardware not tested. | other |
| D24 | requirements.json | Polished original car approximations | partly done | Ten original procedural cars (`src/render/car*.ts`; `car-art.test.ts` 16, `car-lamps.test.ts` 10). Finished art and damage views not accepted (TCR-010). | other |
| D25 | requirements.json | Canonical public repo | partly done | README and credits link `Sighton-GH/transcanada-race`. That the public repository's default branch is `main` could not be checked (no GitHub access here). | other |
| D26 | requirements.json | Repeated self-audit and evidence-based acceptance | partly done | Register validator (`scripts/check-requirements.mjs`; `requirements-audit.test.ts` 22). No frozen candidate. This checklist plus its generator add a drift check. | other |
| D27 | requirements.json | Complete full-scale highway and desirable graphics | partly done | Hope corridor only; lane counts, shoulders, opposite carriageway; graphics not accepted. | route extension to Calgary (plus all road areas) |
| D28 | requirements.json | Explorable nearby towns | not done | Offline town inventories only (`docs/TOWN-BUILDINGS.md`); owner deferred town exploration past the first release (DECISIONS). | other |
| D29 | requirements.json | 25 km checkpoint autosaves | partly done | Exact 25,000 m events and serialized saves in the through drive (six checkpoints); browser autosave across the joined route open (TCR-025). | other |
| D30 | requirements.json | Continuous race, no teleport or compression | partly done | No chapter teleport in code; continuous only to Hope. | other |
| D31 | requirements.json | Selectable police difficulty | partly done | Three presets, physics unchanged (`src/ai/pursuit.ts`; `campaign-narrative.test.ts` 14). Actor acceptance open (TCR-005). | opponents/traffic/police/fuel |
| D32 | requirements.json | Cosmetic customisation and tuning | partly done | Paint, stripe, metallic, wheel colour and bounded tuning (`src/vehicles/tuning.ts`, garage UI; `runtime-ui.test.ts`, `vehicle-physics.test.ts`). Tuning ranges are not calibrated against references, so "realistic" is unproven; browser check pending. | other |
| D33 | requirements.json | EV mobile replenishment and charging stations | partly done | EV service path shared with fuel; no source-backed charging stations on the route. | opponents/traffic/police/fuel |
| D34 | requirements.json | Story throughout the campaign | partly done | Twelve chapters authored (`src/race/story.ts`); placement over the real route open (TCR-015). | other |
| D35 | requirements.json | Cinematic photorealism along the route | not done | No GPU captures; software renders only; TCR-007 open. | other (graphics; all visual areas) |
| D36 | requirements.json | Original dynamic soundtrack with on/off and volume | partly done | Procedural music bus, tempo follows pursuit, separate on/off and volume persisted (`src/audio/engine.ts`, `settings.ts`; `audio-engine.test.ts` 8). Not listened to in a browser. | other |
| D37 | requirements.json | Trains, wildlife, rivers, vegetation, architecture | not done | Roadside foliage only (`src/render/coastal-foliage.ts`); no trains, wildlife or flowing rivers in `src` (TCR-012). | trees/vegetation (water: median/water) |
| D38 | requirements.json | Speed sensation | partly done | Wind audio, speed-linked camera, suspension (`src/audio/engine.ts`, `renderer.ts`; `audio-camera.test.ts` 4). Not judged in motion. | other |
| D39 | requirements.json | Fifteen persistent opponents with history | partly done | Identities, resources, histories persist through saves (`src/ai/rivals.ts`; `campaign.test.ts`, `storage.test.ts`). Full-route finishes open. | opponents/traffic/police/fuel |
| D40 | requirements.json | Animated support vehicles and replenishment | partly done | Service phases exist; animated encounter acceptance open (TCR-013). | opponents/traffic/police/fuel |
| D41 | requirements.json | Horseshoe Bay opening, transitions, aircraft finale | partly done | Opening and Hope arrival exist; finale missing (TCR-006). | route extension to Calgary |
| D42 | requirements.json | Race director with varied events | partly done | Seeded director with cooldowns (`src/race/director.ts`; `campaign-narrative.test.ts`). Full-route integration open (TCR-015). | other |
| D43 | requirements.json | Replay and photo modes | partly done | Recorder, scrub, cameras, import/export, photo freeze (`src/race/replay.ts`; `replay-*.test.ts` 90). Scene reconstruction incomplete (TCR-014). | other |
| D44 | requirements.json | Vehicle-specific engine, turbo, shift, tyre, weather acoustics | partly done | Synthesis per cylinder count, electric whine, turbo, shift, tyres, rain (`src/audio/engine.ts`, `spatial-mixer.ts`). Bridge/cabin/impact acoustics and listening open (TCR-011). | other |
| G01 | requirements.json | Reproducible browser app | partly done | Pinned lockfile; typecheck, lint, tests and build pass (`npm run verify`). Production browser boot unproven (TCR-016, TCR-021). | other |
| G02 | requirements.json | Full 1:1 route | partly done | Hope route at metre scale; rest of the national path offline. | route extension to Calgary |
| G03 | requirements.json | Geographic integrity | partly done | Hope packages checksum-bound with collision; bridges/tunnels/ramps not independently accepted (TCR-003, TCR-025). | interchanges/overpasses (bridges: median/water) |
| G04 | requirements.json | Actual campaign completion | not done | Completion needs the whole route and finale. Hope finish works headless. | route extension to Calgary |
| G05 | requirements.json | Vehicles | partly done | Ten archetypes, two electric, all selectable; dossiers and finished art open (TCR-009, TCR-010). | other |
| G06 | requirements.json | Physics | partly done | Fixed 120 Hz, CCD, contacts and damage tested (`physics-world.test.ts` 15, `vehicle-*` tests). Damage visuals and full calibration open. | other |
| G07 | requirements.json | Energy and boost | partly done | Ten of eleven criteria implemented and tested; mobile service encounter (G07.09) open. | opponents/traffic/police/fuel (nitro: controls) |
| G08 | requirements.json | Controls | partly done | Remap, duplicate check, reset, cruise, limiter, assists, gears, focus loss clearing (`input.ts`; `driver-input.test.ts` 7). Gamepad hardware and in-browser checks open. | controls/nitro |
| G09 | requirements.json | Opponents | partly done | Fifteen identities ranked by validated progress, shared vehicle model, near/far transfer (`src/ai/rivals.ts`, `physical-agents.ts`; `campaign-standings.test.ts` 5, `physical-agents.test.ts` 15). Full-route finishes (G09.07) open. | opponents/traffic/police/fuel |
| G10 | requirements.json | Civilian traffic | partly done | Seeded civilians with lanes, following and capped history (`src/ai/traffic.ts`, `world-actors.ts`; `campaign-traffic.test.ts` 7, `world-actors.test.ts` 16). Visible-actor, merge and junction criteria open (TCR-004, TCR-023). | opponents/traffic/police/fuel |
| G11 | requirements.json | Fictional pursuit | partly done | Heat from collisions, stages and cooldown, unit and helicopter requests (`src/ai/pursuit.ts`; `campaign.test.ts`). Units too slow to chase (R4-04); capture and finale resolution open. | opponents/traffic/police/fuel |
| G12 | requirements.json | Persistence | partly done | Checksummed IndexedDB saves, backup, import/export, quota errors (`src/storage/*`; `storage.test.ts` 8). All-chapter save/reload open. | other |
| G13 | requirements.json | World clock and weather | partly done | Clock, pause freeze, sun position, grip by weather. Regional weather and time-zone labels open (D12). | other |
| G14 | requirements.json | Ending | partly done | Finale states exist; airfield missing. This branch adds G14.06 result fields to the Hope arrival screen (see below). | route extension to Calgary |
| G15 | requirements.json | Graphics | partly done | Presets, Auto, Custom, WebGPU option with WebGL2 fallback, device-loss handling in `renderer.ts`. Mirrors/wipers incomplete (TCR-019); regional captures missing. | other |
| G16 | requirements.json | Performance | not done | Only a Node physics microbenchmark exists (`physics-world-benchmark.test.ts`); GPU measurements, soak and full-route streaming benchmarks blocked (TCR-008, TCR-020). | other |
| G17 | requirements.json | UX, audio, accessibility | partly done | Menus, focus trap, focus outlines, reduced motion, text scale, captions, category volumes (`src/ui/*`; `runtime-ui.test.ts` 68). Real-browser inspection blocked. | other |
| G18 | requirements.json | Strict free hosting | partly done | Static budget audit only; preview deploys need the member's authorisation (TCR-018). | other |
| G19 | requirements.json | Rights and reproducibility | partly done | CC0 material credits, OSM ODbL notice, provenance docs; full rights audit open. | other |
| G20 | requirements.json | Release quality | not done | No frozen candidate, 25 open or blocked issues (all P1 except TCR-017), `npm run release:check` cannot pass. | other |
| G21 | requirements.json | Audit and instruction compliance | partly done | Register and validator present; candidate audit not run. | other |
| G22 | requirements.json | Full-route reconstruction | not done | Only Horseshoe Bay to Hope is reconstructed (78 tiles); the rest of the national route is offline candidates. | route extension to Calgary |
| G23 | requirements.json | Finished visual quality | not done | No accepted GPU captures; software renders only. | other (all visual areas) |
| G24 | requirements.json | Nearby towns and checkpoint coverage | partly done | 25 km checkpoints to Hope pass headless; towns deferred. | other |
| G25 | requirements.json | Continuous story and race director | partly done | Story chapters, skip state and seeded director (`src/race/story.ts`, `director.ts`; `campaign-narrative.test.ts` 14). Chapter placement on the real route and cinematics open (TCR-015). | other |
| G26 | requirements.json | Selectable pursuit difficulty | partly done | Relaxed, balanced and relentless presets change only pursuit tuning (`src/ai/pursuit.ts` `PURSUIT_PRESETS`; `campaign-narrative.test.ts`). Actor behaviour on the route open (TCR-005). | opponents/traffic/police/fuel |
| G27 | requirements.json | Cosmetic and performance customisation | partly done | Cosmetics and bounded tuning persist with the save (`src/vehicles/tuning.ts`, garage UI; `runtime-ui.test.ts`). Tuning realism and in-browser proof open. | other |
| G28 | requirements.json | EV charging and animated service | partly done | Shared service state machine for fuel and charge (`src/vehicles/service.ts`; `vehicle-physics.test.ts`). No route charging stations; animated encounter acceptance open (TCR-013). | opponents/traffic/police/fuel |
| G29 | requirements.json | Living world and speed sensation | not done | Roadside trees only (`src/render/coastal-foliage.ts`, `vegetation-selection.ts`; `vegetation-selection.test.ts` 4). No trains, wildlife or flowing rivers (TCR-012). | trees/vegetation |
| G30 | requirements.json | Individual rival history | partly done | Per-rival bounded histories saved and restored (`src/ai/rivals.ts`, `src/storage/save.ts`; `campaign.test.ts`, `storage.test.ts`). Full-route outcomes open. | opponents/traffic/police/fuel |
| G31 | requirements.json | Replay and photo mode | partly done | Bounded recorder, play/pause/scrub, three cameras, import/export, photo freeze and frame save (`src/race/replay.ts`, `replay-file.ts`; `replay-numeric-audit.test.ts` 68, `replay-file.test.ts` 11, `replay-presentation.test.ts` 11). Full scene reconstruction open (TCR-014). | other |
| G32 | requirements.json | Original soundtrack and dynamic audio | partly done | Procedural music and engine/turbo/shift/tyre/rain voices; positional siren and rotor voices (`src/audio/*`; `audio-*.test.ts` 23). Listening and long-session checks blocked (TCR-011). | other |

## Issue register

All 25 issues are open or blocked; none can be closed without executed
passing evidence on a candidate. Before this audit `docs/issues.json` held
only TCR-001 to TCR-023, while `docs/KNOWN-ISSUES.md` also describes
TCR-024 (eastbound Cypress handoff safety pause) and TCR-025 (estimated
grade at km 25 above the source surface). Both are now in the register,
taken from the text and evidence links already in the repository, and a
test keeps the two lists in step.

| Issue | Status | Owning area |
| --- | --- | --- |
| TCR-001 full continuous world | open | route extension to Calgary |
| TCR-002 towns | open | other (deferred by owner) |
| TCR-003 lanes, elevation, structures | open | interchanges/overpasses; median/water/bridges |
| TCR-004 civilian actors | open | opponents/traffic/police/fuel |
| TCR-005 pursuit actors | open | opponents/traffic/police/fuel |
| TCR-006 aircraft finale | open | route extension to Calgary |
| TCR-007 terrain occludes car in Chromium | open | other (rendering) |
| TCR-008 GPU performance and soak | blocked (hardware) | other |
| TCR-009 road-legality dossiers | open | other (needs research and sources) |
| TCR-010 calibration and damage art | open | other |
| TCR-011 spatial audio acceptance | open | other (needs listening) |
| TCR-012 living landscape | open | trees/vegetation |
| TCR-013 energy-service encounter | open | opponents/traffic/police/fuel |
| TCR-014 replay scene reconstruction | open | other |
| TCR-015 story and director on the route | open | other |
| TCR-016 Chromium drive pauses before movement | open | other |
| TCR-017 evidence validator verification | open | other |
| TCR-018 free-host preview | blocked (member's authorisation) | other |
| TCR-019 mirrors and wipers | open | other |
| TCR-020 frame timing | open | other |
| TCR-021 NVIDIA Chromium warm-up | open | other (hardware) |
| TCR-022 replay stops the Cypress drive | open | other |
| TCR-023 traffic queue at the Cypress stop | open | opponents/traffic/police/fuel |
| TCR-024 eastbound Cypress handoff pause | open | other |
| TCR-025 km 25 grade above source | open | interchanges/overpasses |

## Planning documents

| ID | Source | Item | Status | Evidence | Area |
| --- | --- | --- | --- | --- | --- |
| P-01 | DECISIONS (9 Dec) | First public build: continuous Horseshoe Bay to Hope at real scale | partly done | Headless through drive passes; continuous browser drive and frame pacing open. | other |
| P-02 | DECISIONS | 25 km checkpoints, recovery and reload on the first release | partly done | Six serialized checkpoints in the headless drive; browser runs at km 75/100 isolated only. | other |
| P-03 | DECISIONS | Calgary route and aircraft finale as later milestones | not done | See R4-01. | route extension to Calgary |
| P-04 | ACTIVE-WORK "Next two checks" 1 | Reproduce and fix the opening traffic queue (TCR-023) | not done | Open in the register. | opponents/traffic/police/fuel |
| P-05 | ACTIVE-WORK detailed opening | Independent deck support for km 15.446–15.551 and east re-anchor | not done | Recorded as next action; LiDAR returns not in this checkout. | interchanges/overpasses |
| P-06 | ACTIVE-WORK first-release priority | Replace the km 25 grade with the measured alignment and connect approaches | not done | TCR-025. | interchanges/overpasses |
| P-07 | ACTIVE-WORK first-release priority | Connect the first-release finish trigger through the real renderer | partly done | Finish logic and headless stop pass (`hope-preview-finish.test.ts` 14); renderer run blocked here. | other |
| P-08 | ACTIVE-WORK | Supply actor heights and road markings from installed source tiles | partly done | Markings laid on pavement in round 3; actor height sampler from tiles not verified here. | road markings; opponents/traffic |
| P-09 | CODEX-HANDOVER | Resume the world compiler two-tile pilot and Cypress crossing | not done | Needs licensed lower-road and structure profile. | interchanges/overpasses |
| P-10 | 16-DEVELOPMENT-PLAN phases 5–7 | Finale, full regions, optimisation, deployment, final acceptance | not done | Depend on the full route, hardware and the member's authorisation. | various |
| P-11 | 08-GRAPHICS | Day/night with time-zone labels along the route | not done | HUD fixed to PT (see D12). The British Columbia time-zone change reported for 2026 and Golden staying on Mountain time need a sourced decision before a route-wide label table is written. | other (with Calgary) |

## Finished on this branch

- **G14.06 result fields.** The Hope arrival dialog now reports place,
  finish time (h:mm:ss), distance driven, top speed, energy used, damage,
  collisions and retries from the campaign ledger, instead of place,
  time in seconds and retries only. `src/race/results.ts`,
  `src/app/hope-preview-finish.ts`, one call in `src/app/game.ts`;
  tests `tests/race-results.test.ts` and an added assertion in
  `tests/hope-preview-finish.test.ts`.
- **Issue register sync.** TCR-024 and TCR-025 added to `docs/issues.json`
  from `docs/KNOWN-ISSUES.md`.
- **Checklist drift check.** `scripts/spec-checklist.mjs` regenerates the
  register appendix below; `tests/spec-checklist.test.ts` fails when the
  appendix is stale, when a mandatory ID is missing from this checklist,
  or when the issue register and KNOWN-ISSUES disagree.

## Not done and why (other area)

| Item | Reason |
| --- | --- |
| GPU, frame-time, soak and two-hour tests (G16, TCR-008/020/021) | Need physical desktop hardware and a working Chromium; none here. |
| Listening review of music and sound (G32.09/10) | Needs audio capture and a person listening. |
| Cloudflare preview deploys (D14, G18, TCR-018) | Need the member's authorisation; no deploys allowed. |
| Road-legality dossiers (D15, TCR-009) | Need sourced manufacturer and jurisdiction documents. |
| Visible damage deformation and debris (D05, G06.10) | Needs new art and in-motion inspection. |
| Explorable towns (D28) | Deferred by the owner past the first release. |
| Time-zone labels along the route (D12, P-11) | Needs a sourced boundary and the 2026 BC change confirmed. |
| Release candidate, evidence binding, closure of issues (G20, G21) | Only after all areas merge and a clean candidate is frozen. |

## Register appendix

<!-- spec-checklist:register:start -->

_Generated by `node scripts/spec-checklist.mjs` from `docs/requirements.json` and `docs/issues.json`. Do not edit by hand._

Register verdict: **PRE-RELEASE**. Mandatory requirements by register status: FAIL 54, NOT RUN 17, BLOCKED 5. Atomic criteria (448): FAIL 153, NOT RUN 250, BLOCKED 45. Issues: 25 open or blocked of 25.

| Criterion | Register status | Area | Issues | Requirement |
| --- | --- | --- | --- | --- |
| D01.01 | FAIL | other | TCR-021 | Actual production menu boots without errors |
| D01.02 | FAIL | other | TCR-016, TCR-020 | Actual keyboard drive advances physical distance and active race clock |
| D01.03 | FAIL | other | TCR-007, TCR-019 | Naturalistic lighting/materials/scenery meet cinematic photorealism target |
| D02.01 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Every canonical route segment has lawful source geometry |
| D02.02 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Continuous route begins at Horseshoe Bay and reaches PEI via Confederation Bridge |
| D02.03 | NOT RUN | route extension to Calgary | - | All route and height transforms retain unit metre scale |
| D02.04 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Full 12.9 km bridge span is checked with explicit endpoint definitions |
| D03.01 | NOT RUN | opponents/traffic/police/fuel | - | Exactly fifteen stable rival identities persist throughout a campaign |
| D03.02 | NOT RUN | opponents/traffic/police/fuel | - | Exactly one human-controlled player participates alongside the fifteen persistent AI racers |
| D04.01 | NOT RUN | opponents/traffic/police/fuel | - | Exactly fifteen stable rival identities persist throughout a campaign |
| D04.02 | NOT RUN | opponents/traffic/police/fuel | - | Opponents obey shared vehicle energy, damage and speed capabilities |
| D04.03 | NOT RUN | opponents/traffic/police/fuel | - | Campaign is single-player against AI and requires no multiplayer or remote game server |
| D05.01 | NOT RUN | other | - | Directional impacts affect mechanical subsystems and driving behavior |
| D05.02 | NOT RUN | other | - | Destruction restores a consistent safe checkpoint and retry count |
| D05.03 | BLOCKED | other | TCR-007, TCR-019 | Damage deformation, debris and wheel/suspension effects are inspected in motion |
| D06.01 | NOT RUN | other | - | Destruction restores a consistent safe checkpoint and retry count |
| D07.01 | NOT RUN | opponents/traffic/police/fuel | - | Traffic density varies plausibly with region and time |
| D07.02 | FAIL | opponents/traffic/police/fuel | TCR-004 | Every spawned civilian has an actual visible vehicle |
| D07.03 | FAIL | opponents/traffic/police/fuel | TCR-004 | Civilian vehicles physically collide and react causally with player and rivals |
| D07.04 | FAIL | opponents/traffic/police/fuel | TCR-001, TCR-003 | Lane direction and source road topology govern ordinary traffic |
| D07.05 | FAIL | opponents/traffic/police/fuel | TCR-004 | Required merges, yielding, junction/signaling and blocked-lane recovery work |
| D08.01 | NOT RUN | controls/nitro | - | Braking, coastdown and grip-circle behavior are calibrated |
| D08.02 | NOT RUN | controls/nitro | - | High-speed CCD prevents tunnelling through thin obstacles |
| D08.03 | NOT RUN | controls/nitro | - | ABS, traction, stability and steering assists are selectable and functional |
| D09.01 | NOT RUN | other | - | Every car is immediately selectable with no purchase or unlock requirement |
| D10.01 | NOT RUN | opponents/traffic/police/fuel | - | Simulated incidents causally increase fictional pursuit heat |
| D10.02 | NOT RUN | opponents/traffic/police/fuel | - | Pursuit stages and cooldown produce coherent fair transitions |
| D10.03 | FAIL | opponents/traffic/police/fuel | TCR-005 | Requested ground units become visible shared-physics actors |
| D10.04 | FAIL | opponents/traffic/police/fuel | TCR-005 | Helicopter exists with animation and audible visible continuity |
| D10.05 | FAIL | opponents/traffic/police/fuel | TCR-005 | Capture depends on actual nearby units and appropriate in-game conditions |
| D11.01 | FAIL | route extension to Calgary | TCR-006 | Fictional off-corridor airfield approach is playable under player control |
| D11.02 | FAIL | route extension to Calgary | TCR-006 | Validated trigger starts actual aircraft/camera animation |
| D12.01 | NOT RUN | other | - | World clock advances one second per active-play second |
| D12.02 | NOT RUN | other | - | Pause and tab hiding freeze gameplay time without catch-up |
| D12.03 | NOT RUN | other | - | Local day/night lighting derives from UTC and geographic location |
| D13.01 | NOT RUN | other | - | Season is selectable on new campaign and retained on resume |
| D13.02 | FAIL | other | TCR-001 | Weather evolves plausibly through every geographic region |
| D13.03 | NOT RUN | other | - | Wet/snow conditions affect grip consistently across quality presets |
| D14.01 | NOT RUN | other | - | Pages path is static and has no billed runtime dependency |
| D14.02 | NOT RUN | other | - | Workers Static Assets path has no dynamic worker-first or billing binding |
| D14.03 | BLOCKED | other | TCR-018 | Both local hosting previews return correct MIME/cache/security and real missing-asset errors |
| D14.04 | NOT RUN | other | - | Deployment, billing activation and paid services require explicit owner authorization |
| D15.01 | FAIL | other | TCR-009 | Every reference trim has verified commercial production availability |
| D15.02 | FAIL | other | TCR-009 | Every reference trim has jurisdiction and date specific road-legality evidence |
| D15.03 | FAIL | other | TCR-010 | Each car has comparable measured acceleration calibration |
| D15.04 | FAIL | other | TCR-010 | Each car has a validated stock top-speed/configuration comparison or explicit estimate |
| D16.01 | NOT RUN | opponents/traffic/police/fuel | - | Combustion fuel consumption follows bounded power-demand accounting |
| D16.02 | NOT RUN | opponents/traffic/police/fuel | - | Turbo/performance mode changes an appropriate bounded powertrain map |
| D16.03 | FAIL | opponents/traffic/police/fuel | TCR-013 | Fictional mobile service transfers compatible energy through an actual encounter |
| D17.01 | NOT RUN | controls/nitro | - | Nitro adds power rather than teleporting speed |
| D17.02 | NOT RUN | controls/nitro | - | Nitro depletes, cools down and regenerates only while inactive |
| D17.03 | NOT RUN | controls/nitro | - | Cruise uses bounded closed-loop controls and cancels on brake or collision |
| D17.04 | NOT RUN | controls/nitro | - | Speed limiter uses power/braking requests rather than instant speed changes |
| D18.01 | NOT RUN | other | - | Minimum, Low, Medium, High, Ultra and Extreme change actual rendering |
| D18.02 | NOT RUN | other | - | Auto adapts with hysteresis without changing simulation rules |
| D18.03 | NOT RUN | other | - | Custom rendering controls change actual displayed output |
| D18.04 | BLOCKED | other | TCR-008 | Supported low-end desktop meets measured Minimum 720p/30 target or approved measured justification |
| D18.05 | BLOCKED | other | TCR-008 | Supported midrange desktop meets measured Medium 1080p/60 target or approved measured justification |
| D18.06 | BLOCKED | other | TCR-008 | Supported capable GPU meets measured High/Ultra 1440p/60 target or approved measured justification |
| D19.01 | NOT RUN | other | - | Checkpoints occur at every 25000 m of canonical route chainage |
| D19.02 | NOT RUN | other | - | Checkpoint saves are atomic IndexedDB transactions |
| D19.03 | FAIL | other | TCR-017 | No known actionable unresolved defect remains unless specifically non-material owner-waived |
| D20.01 | NOT RUN | other | - | User-facing title is TransCanada Race |
| D21.01 | NOT RUN | other | - | At least one verified electric hypercar reference is included |
| D21.02 | NOT RUN | other | - | Every car is immediately selectable with no purchase or unlock requirement |
| D21.03 | NOT RUN | other | - | Electric traction and regenerative braking conserve stored energy within bounds |
| D22.01 | NOT RUN | controls/nitro | - | Nitro can exceed the documented stock envelope within a finite fictional boosted envelope |
| D22.02 | NOT RUN | controls/nitro | - | Player speed limiter overrides boost without velocity teleportation |
| D23.01 | FAIL | other | TCR-021 | Actual production menu boots without errors |
| D23.02 | BLOCKED | other | TCR-016 | Supported gamepad axes and buttons work with deadzone and inversion |
| D23.03 | NOT RUN | other | - | Unsupported platform/data errors are clear and recoverable |
| D24.01 | FAIL | other | TCR-007, TCR-019 | Every original vehicle has a finished distinct exterior silhouette |
| D24.02 | FAIL | other | TCR-007, TCR-019 | Every original vehicle has finished cockpit, wheels, lamps and materials |
| D24.03 | NOT RUN | other | - | Every vehicle mesh, material and sound is legally distributable |
| D24.04 | BLOCKED | other | TCR-007, TCR-019 | Front, rear, side, cockpit, wheel and damage views are inspected for every car |
| D25.01 | NOT RUN | other | - | Canonical public GitHub main work is preserved without destructive replacement |
| D26.01 | NOT RUN | other | - | All D01-D44 and G01-G32 are decomposed into independently verifiable criteria |
| D26.02 | NOT RUN | other | - | Fresh-context adversarial review is independent of feature implementation |
| D26.03 | NOT RUN | other | - | Missing proof, stale hashes, partial gates and invalid status transitions fail closed |
| D26.04 | NOT RUN | other | - | Final independent release review inspects the exact frozen candidate |
| D26.05 | NOT RUN | other | - | Repeated implement, inspect, repair and regression cycles are evidenced |
| D27.01 | FAIL | route extension to Calgary | TCR-001, TCR-003 | One hundred percent of required route chainage is source accounted |
| D27.02 | FAIL | route extension to Calgary | TCR-001 | Full continuous traversal uses ordinary production streamed collision readiness |
| D27.03 | FAIL | route extension to Calgary | TCR-001, TCR-003 | No invented shortcut or procedural filler replaces missing highway geometry |
| D27.04 | FAIL | route extension to Calgary | TCR-007, TCR-019 | Naturalistic lighting/materials/scenery meet cinematic photorealism target |
| D27.05 | FAIL | route extension to Calgary | TCR-007, TCR-019 | No known visual realism defect remains unaddressed |
| D28.01 | FAIL | other | TCR-002 | Nearby-town inclusion inventory has documented lawful source criteria |
| D28.02 | FAIL | other | TCR-002 | Each included town has a named adopted boundary polygon |
| D28.03 | FAIL | other | TCR-002 | Every public drivable segment within each boundary is accounted for |
| D28.04 | FAIL | other | TCR-002 | Each town graph has actual connected drivable surfaces and collision |
| D28.05 | FAIL | other | TCR-002 | Highway/town transitions preserve scale and validated route progress |
| D28.06 | FAIL | other | TCR-002 | Boundaries, navigation/map and streaming work without arbitrary two-kilometre clipping |
| D29.01 | NOT RUN | other | - | Checkpoints occur at every 25000 m of canonical route chainage |
| D29.02 | FAIL | other | TCR-001 | Chapter and finale safety checkpoints supplement the interval chain |
| D29.03 | FAIL | other | TCR-001 | Every scheduled checkpoint has a valid safe recovery pose and reload test |
| D30.01 | FAIL | other | TCR-015 | Regional objectives and events are geographically appropriate and varied |
| D30.02 | FAIL | other | TCR-015 | Story transitions preserve uninterrupted real-distance/time driving |
| D31.01 | NOT RUN | opponents/traffic/police/fuel | - | At least three pursuit challenge presets are selectable |
| D31.02 | NOT RUN | opponents/traffic/police/fuel | - | Presets cause meaningful bounded escalation/capture differences |
| D31.03 | NOT RUN | opponents/traffic/police/fuel | - | Selected difficulty persists in snapshots and reload |
| D31.04 | NOT RUN | opponents/traffic/police/fuel | - | Difficulty leaves core vehicle physics and road topology unchanged |
| D31.05 | FAIL | opponents/traffic/police/fuel | TCR-005 | Actual pursuit actors obey fairness and safe spawning at every difficulty |
| D32.01 | NOT RUN | other | - | Garage cosmetic controls actually change original car appearance |
| D32.02 | NOT RUN | other | - | Garage physical sliders/presets apply bounded unit-aware tuning |
| D32.03 | NOT RUN | other | - | Tuning causes measurable relevant handling/performance effects |
| D32.04 | NOT RUN | other | - | Stock configuration is defined and reset works |
| D32.05 | NOT RUN | other | - | Verified stock reference and estimated/tuned telemetry are distinguished |
| D32.06 | NOT RUN | other | - | Paint/tuning survive save/reload and remain per selected vehicle |
| D33.01 | FAIL | opponents/traffic/police/fuel | TCR-013 | EV mobile replenishment has a visible functioning fictional encounter |
| D33.02 | NOT RUN | opponents/traffic/police/fuel | - | EV stationary charging is reachable and transfers actual energy |
| D33.03 | NOT RUN | opponents/traffic/police/fuel | - | Service rejects incompatible vehicle/resource types |
| D33.04 | NOT RUN | opponents/traffic/police/fuel | - | Resource transfer is conserved and full capacity never overshoots |
| D33.05 | NOT RUN | opponents/traffic/police/fuel | - | Empty vehicle can request valid service without impossible softlock |
| D33.06 | NOT RUN | opponents/traffic/police/fuel | - | Cancellation/lost contact/cooldown recover coherently |
| D34.01 | NOT RUN | other | - | An original fictional cast and coherent twelve-chapter story are authored |
| D34.02 | FAIL | other | TCR-015 | Atmospheric opening, every regional chapter and finale play in the actual game |
| D34.03 | NOT RUN | other | - | Skipping presentation preserves objectives and race state |
| D34.04 | NOT RUN | other | - | Mid-story and mid-event reload restore exact progress |
| D34.05 | BLOCKED | other | TCR-015 | Actual chapter playback and cinematic transitions are inspected |
| D35.01 | FAIL | other | TCR-007, TCR-019 | Each geographic region has actual screenshot evidence |
| D35.02 | BLOCKED | other | TCR-007, TCR-019 | Each geographic region has actual motion evidence |
| D35.03 | FAIL | other | TCR-007, TCR-019 | Naturalistic lighting/materials/scenery meet cinematic photorealism target |
| D35.04 | BLOCKED | other | TCR-007, TCR-019 | All six presets and Auto/Custom transitions are inspected in motion |
| D35.05 | BLOCKED | other | TCR-007, TCR-019 | Day/night/rain/snow/fog are inspected where geographically applicable |
| D35.06 | BLOCKED | other | TCR-007, TCR-019 | Cockpit/chase, urban/mountain/bridge/tunnel/interchange/coastal scenes are inspected |
| D35.07 | BLOCKED | other | TCR-007, TCR-019 | Rebases, LOD/package seams, high speed, window sizes and fullscreen are inspected |
| D36.01 | NOT RUN | other | - | Original dynamic soundtrack actually produces music |
| D36.02 | NOT RUN | other | - | Music adapts to fictional race intensity/state |
| D36.03 | NOT RUN | other | - | Music off and separate volume work and persist |
| D37.01 | FAIL | trees/vegetation | TCR-012 | Trains move on source-supported or explicitly reconstructed rail alignments |
| D37.02 | FAIL | trees/vegetation | TCR-012 | Plausible wildlife models animate and behave within appropriate habitat |
| D37.03 | FAIL | trees/vegetation | TCR-012 | Rivers visibly flow with coherent direction and shore transitions |
| D37.04 | FAIL | trees/vegetation | TCR-012 | Vegetation varies with Canadian climate/region |
| D37.05 | FAIL | trees/vegetation | TCR-012 | Recognizable regional building exteriors are present |
| D37.06 | FAIL | trees/vegetation | TCR-012 | Seasonal scenery variants are convincing across regions |
| D38.01 | NOT RUN | other | - | Speed sensation follows physical suspension and measured speed |
| D38.02 | NOT RUN | other | - | Wind and vehicle audio scale coherently with measured speed |
| D38.03 | NOT RUN | other | - | Camera motion is restrained and reduced-motion settings are honored |
| D39.01 | NOT RUN | opponents/traffic/police/fuel | - | All fifteen rivals have stable unique identity and fictional biography |
| D39.02 | NOT RUN | opponents/traffic/police/fuel | - | Each rival retains its selected individual car and driving traits |
| D39.03 | NOT RUN | opponents/traffic/police/fuel | - | Rival fuel/charge/nitro is persistently accounted |
| D39.04 | NOT RUN | opponents/traffic/police/fuel | - | Rival mechanical damage and failure are persistent |
| D39.05 | NOT RUN | opponents/traffic/police/fuel | - | Checkpoint/event/damage/energy/retry/result history is bounded and preserved |
| D39.06 | NOT RUN | opponents/traffic/police/fuel | - | Near/far migration preserves authoritative history and ranking |
| D39.07 | NOT RUN | opponents/traffic/police/fuel | - | Checkpoint restore and reload preserve every rival history |
| D39.08 | FAIL | opponents/traffic/police/fuel | TCR-001 | Full-route finish/failure verifies histories and final standings for every rival |
| D40.01 | FAIL | opponents/traffic/police/fuel | TCR-013 | EV mobile replenishment has a visible functioning fictional encounter |
| D40.02 | FAIL | opponents/traffic/police/fuel | TCR-013 | Petrol mobile refuelling has a visible animated functioning encounter |
| D40.03 | FAIL | opponents/traffic/police/fuel | TCR-007, TCR-019 | Support vehicles and connecting/transfer/recovery animations are visually finished |
| D40.04 | NOT RUN | opponents/traffic/police/fuel | - | Service rejects incompatible vehicle/resource types |
| D40.05 | NOT RUN | opponents/traffic/police/fuel | - | Resource transfer is conserved and full capacity never overshoots |
| D40.06 | NOT RUN | opponents/traffic/police/fuel | - | Cancellation/lost contact/cooldown recover coherently |
| D41.01 | FAIL | route extension to Calgary | TCR-015 | Atmospheric opening, every regional chapter and finale play in the actual game |
| D41.02 | FAIL | route extension to Calgary | TCR-015 | Story transitions preserve uninterrupted real-distance/time driving |
| D41.03 | FAIL | route extension to Calgary | TCR-006 | Fictional off-corridor airfield approach is playable under player control |
| D41.04 | FAIL | route extension to Calgary | TCR-006 | Validated trigger starts actual aircraft/camera animation |
| D42.01 | FAIL | other | TCR-015 | Regional objectives and events are geographically appropriate and varied |
| D42.02 | NOT RUN | other | - | Seeded event selection is deterministic and constrained by feasibility |
| D42.03 | NOT RUN | other | - | Cooldowns and history prevent repeat spam |
| D42.04 | NOT RUN | other | - | Completion/failure and same-tick event outcomes are fair |
| D42.05 | NOT RUN | other | - | Mid-story and mid-event reload restore exact progress |
| D43.01 | NOT RUN | other | - | Replay stores bounded versioned recorded scene data |
| D43.02 | FAIL | other | TCR-014 | Replay reconstructs sufficient vehicles, traffic, pursuit, weather/time and scene events |
| D43.03 | NOT RUN | other | - | Playback can play, pause and scrub a timeline |
| D43.04 | NOT RUN | other | - | Replay offers working camera selection |
| D43.05 | NOT RUN | other | - | Photo mode freezes authoritative simulation |
| D43.06 | NOT RUN | other | - | Photo mode hides HUD and provides bounded camera adjustment |
| D43.07 | BLOCKED | other | TCR-014 | Photo captures an actual locally saved rendered image |
| D43.08 | NOT RUN | other | - | Playback and photo leave race time/results/checkpoints unchanged |
| D44.01 | NOT RUN | other | - | Engine/motor synthesis is distinct for relevant vehicle configurations |
| D44.02 | NOT RUN | other | - | Appropriate turbo/shift/tyre sounds respond to physical state |
| D44.03 | FAIL | other | TCR-011 | Weather/impact/environment/bridge/tunnel/cabin acoustics are complete |
| D44.04 | FAIL | other | TCR-011 | Nearby traffic/opponent/pursuit sounds are spatially positioned |
| D44.05 | NOT RUN | other | - | Pause/resume, focus loss and reload preserve audio lifecycle |
| D44.06 | BLOCKED | other | TCR-011 | Actual sound is captured and listened to across required scenarios |
| G01.01 | NOT RUN | other | - | Exact pinned dependency install reproduces from a clean checkout |
| G01.02 | NOT RUN | other | - | Type, lint and unit/integration suite pass for the frozen source |
| G01.03 | NOT RUN | other | - | Production artifact is rebuilt with complete content hashes |
| G01.04 | FAIL | other | TCR-021 | Actual production menu boots without errors |
| G01.05 | FAIL | other | TCR-016, TCR-020 | Actual keyboard drive advances physical distance and active race clock |
| G02.01 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Every canonical route segment has lawful source geometry |
| G02.02 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Continuous route begins at Horseshoe Bay and reaches PEI via Confederation Bridge |
| G02.03 | NOT RUN | route extension to Calgary | - | Global geodesic and generated metre length differ by at most 0.5 percent or documented source correction |
| G02.04 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Each segment independently passes scale and unexplained-deviation checks |
| G02.05 | NOT RUN | route extension to Calgary | - | All route and height transforms retain unit metre scale |
| G02.06 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Full 12.9 km bridge span is checked with explicit endpoint definitions |
| G03.01 | FAIL | interchanges/overpasses | TCR-001, TCR-003 | Canonical topology contains no disconnected or false-connected roads |
| G03.02 | FAIL | interchanges/overpasses | TCR-001 | Every mandatory production package exists and its checksum matches |
| G03.03 | FAIL | interchanges/overpasses | TCR-001 | Every traversable road and terrain section has ready collision geometry |
| G03.04 | FAIL | interchanges/overpasses | TCR-001, TCR-003 | Representative bridge collision surfaces follow independent decks |
| G03.05 | FAIL | interchanges/overpasses | TCR-001, TCR-003 | Representative tunnels have traversable covered volumes |
| G03.06 | FAIL | interchanges/overpasses | TCR-001, TCR-003 | Ramps and grade-separated junctions do not create false intersections |
| G03.07 | FAIL | interchanges/overpasses | TCR-001, TCR-003 | Collision and terrain seams have no unsafe hole or height jump |
| G03.08 | FAIL | interchanges/overpasses | TCR-009 | Per-region provenance and confidence coverage report is complete |
| G04.01 | FAIL | route extension to Calgary | TCR-001 | Automated full-route traversal uses actual production loading and collision paths |
| G04.02 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Automated traversal preserves real distances and all route segments |
| G04.03 | FAIL | route extension to Calgary | TCR-006 | Actual ending trigger is reached only after complete validated progress |
| G04.04 | BLOCKED | route extension to Calgary | TCR-016 | Representative human driving is observed on all required geographic scene types |
| G04.05 | BLOCKED | route extension to Calgary | TCR-017 | Full human route playthrough is performed or explicitly reported pending |
| G05.01 | NOT RUN | other | - | At least ten distinct performance archetypes are present |
| G05.02 | FAIL | other | TCR-009 | Every reference trim has verified commercial production availability |
| G05.03 | FAIL | other | TCR-009 | Every reference trim has jurisdiction and date specific road-legality evidence |
| G05.04 | NOT RUN | other | - | At least one verified electric hypercar reference is included |
| G05.05 | NOT RUN | other | - | Every car is immediately selectable with no purchase or unlock requirement |
| G05.06 | FAIL | other | TCR-010 | Every car has distinct calibrated stock physics |
| G05.07 | FAIL | other | TCR-007, TCR-019 | Every original vehicle has a finished distinct exterior silhouette |
| G05.08 | FAIL | other | TCR-007, TCR-019 | Every original vehicle has finished cockpit, wheels, lamps and materials |
| G05.09 | NOT RUN | other | - | Every vehicle mesh, material and sound is legally distributable |
| G05.10 | BLOCKED | other | TCR-007, TCR-019 | Front, rear, side, cockpit, wheel and damage views are inspected for every car |
| G06.01 | FAIL | other | TCR-010 | Each car has comparable measured acceleration calibration |
| G06.02 | FAIL | other | TCR-010 | Each car has a validated stock top-speed/configuration comparison or explicit estimate |
| G06.03 | NOT RUN | other | - | Braking, coastdown and grip-circle behavior are calibrated |
| G06.04 | NOT RUN | other | - | High-speed CCD prevents tunnelling through thin obstacles |
| G06.05 | NOT RUN | other | - | Fixed 120 Hz physics is invariant across 30, 60 and 120-plus rendering schedules |
| G06.06 | FAIL | other | TCR-010 | All representative production terrain/bridge/tunnel contacts are stable |
| G06.07 | NOT RUN | other | - | Vehicle-to-vehicle impacts exchange momentum and cause damage |
| G06.08 | NOT RUN | other | - | Directional impacts affect mechanical subsystems and driving behavior |
| G06.09 | NOT RUN | other | - | Destruction restores a consistent safe checkpoint and retry count |
| G06.10 | BLOCKED | other | TCR-007, TCR-019 | Damage deformation, debris and wheel/suspension effects are inspected in motion |
| G07.01 | NOT RUN | opponents/traffic/police/fuel | - | Combustion fuel consumption follows bounded power-demand accounting |
| G07.02 | NOT RUN | opponents/traffic/police/fuel | - | Electric traction and regenerative braking conserve stored energy within bounds |
| G07.03 | NOT RUN | opponents/traffic/police/fuel | - | Empty energy transitions to reduced power or stop without negative quantities |
| G07.04 | NOT RUN | opponents/traffic/police/fuel | - | Turbo/performance mode changes an appropriate bounded powertrain map |
| G07.05 | NOT RUN | opponents/traffic/police/fuel | - | Nitro adds power rather than teleporting speed |
| G07.06 | NOT RUN | opponents/traffic/police/fuel | - | Nitro depletes, cools down and regenerates only while inactive |
| G07.07 | NOT RUN | opponents/traffic/police/fuel | - | Nitro can exceed the documented stock envelope within a finite fictional boosted envelope |
| G07.08 | NOT RUN | opponents/traffic/police/fuel | - | Player speed limiter overrides boost without velocity teleportation |
| G07.09 | FAIL | opponents/traffic/police/fuel | TCR-013 | Fictional mobile service transfers compatible energy through an actual encounter |
| G07.10 | NOT RUN | opponents/traffic/police/fuel | - | Stationary fallback and empty-resource recovery avoid softlocks |
| G07.11 | NOT RUN | opponents/traffic/police/fuel | - | Cancellation, cooldown and full-capacity service accounting are consistent |
| G08.01 | NOT RUN | controls/nitro | - | Remapped keyboard actions actually control the game |
| G08.02 | NOT RUN | controls/nitro | - | Duplicate bindings warn and reset restores defaults |
| G08.03 | BLOCKED | controls/nitro | TCR-016 | Supported gamepad axes and buttons work with deadzone and inversion |
| G08.04 | NOT RUN | controls/nitro | - | Cruise uses bounded closed-loop controls and cancels on brake or collision |
| G08.05 | NOT RUN | controls/nitro | - | Speed limiter uses power/braking requests rather than instant speed changes |
| G08.06 | NOT RUN | controls/nitro | - | ABS, traction, stability and steering assists are selectable and functional |
| G08.07 | NOT RUN | controls/nitro | - | Manual and automatic gear modes work with safe bounds |
| G08.08 | NOT RUN | controls/nitro | - | Focus, hidden-tab and menu changes pause and clear stuck inputs |
| G08.09 | NOT RUN | controls/nitro | - | Browser shortcuts/fullscreen exit and keyboard menu navigation remain usable |
| G09.01 | NOT RUN | opponents/traffic/police/fuel | - | Exactly fifteen stable rival identities persist throughout a campaign |
| G09.02 | NOT RUN | opponents/traffic/police/fuel | - | Ranking uses validated route progress and finish time |
| G09.03 | NOT RUN | opponents/traffic/police/fuel | - | Opponents obey shared vehicle energy, damage and speed capabilities |
| G09.04 | NOT RUN | opponents/traffic/police/fuel | - | No player-relative teleport or hidden rubber band changes rival state |
| G09.05 | NOT RUN | opponents/traffic/police/fuel | - | Near-to-far and far-to-near transfer preserves full physical state |
| G09.06 | NOT RUN | opponents/traffic/police/fuel | - | Physical navigation brakes and steers within achievable lane geometry |
| G09.07 | FAIL | opponents/traffic/police/fuel | TCR-001 | Every opponent finishes or records a genuine persistent failure on full route |
| G09.08 | NOT RUN | opponents/traffic/police/fuel | - | Save/reload and checkpoint restoration preserve all fifteen opponents |
| G10.01 | NOT RUN | opponents/traffic/police/fuel | - | Traffic density varies plausibly with region and time |
| G10.02 | FAIL | opponents/traffic/police/fuel | TCR-004 | Every spawned civilian has an actual visible vehicle |
| G10.03 | FAIL | opponents/traffic/police/fuel | TCR-004 | Civilian vehicles physically collide and react causally with player and rivals |
| G10.04 | FAIL | opponents/traffic/police/fuel | TCR-001, TCR-003 | Lane direction and source road topology govern ordinary traffic |
| G10.05 | NOT RUN | opponents/traffic/police/fuel | - | Spawn overlap and conspicuous visible pop-in are prevented |
| G10.06 | NOT RUN | opponents/traffic/police/fuel | - | Following and stopping remain bounded without unfair traps |
| G10.07 | FAIL | opponents/traffic/police/fuel | TCR-004 | Required merges, yielding, junction/signaling and blocked-lane recovery work |
| G10.08 | NOT RUN | opponents/traffic/police/fuel | - | Population and history remain capped with resource cleanup |
| G11.01 | NOT RUN | opponents/traffic/police/fuel | - | Simulated incidents causally increase fictional pursuit heat |
| G11.02 | NOT RUN | opponents/traffic/police/fuel | - | Pursuit stages and cooldown produce coherent fair transitions |
| G11.03 | FAIL | opponents/traffic/police/fuel | TCR-005 | Requested ground units become visible shared-physics actors |
| G11.04 | FAIL | opponents/traffic/police/fuel | TCR-005 | Helicopter exists with animation and audible visible continuity |
| G11.05 | FAIL | opponents/traffic/police/fuel | TCR-005 | Units spawn safely within finite budgets and realistic game capabilities |
| G11.06 | FAIL | opponents/traffic/police/fuel | TCR-005 | Capture depends on actual nearby units and appropriate in-game conditions |
| G11.07 | NOT RUN | opponents/traffic/police/fuel | - | Checkpoint restore and reload preserve defined pursuit state |
| G11.08 | FAIL | opponents/traffic/police/fuel | TCR-006 | Finale resolves pursuit and ends campaign |
| G11.09 | NOT RUN | opponents/traffic/police/fuel | - | Content contains no actual operational policing or airport-security instructions |
| G11.10 | NOT RUN | opponents/traffic/police/fuel | - | Collisions never create rewards for harming civilians |
| G12.01 | NOT RUN | other | - | Checkpoint saves are atomic IndexedDB transactions |
| G12.02 | NOT RUN | other | - | Destruction/arrest recovery restores full vehicle and world state |
| G12.03 | NOT RUN | other | - | Browser restart resumes the last valid progress snapshot |
| G12.04 | NOT RUN | other | - | Save export and import round trip all required state |
| G12.05 | NOT RUN | other | - | Checksums detect corrupted saves without overwriting valid progress |
| G12.06 | NOT RUN | other | - | Unsupported versions/world identifiers fail with clear compatibility feedback |
| G12.07 | NOT RUN | other | - | A previous valid backup survives failed or concurrent writes |
| G12.08 | NOT RUN | other | - | Storage quota/unavailability produces recoverable feedback |
| G12.09 | FAIL | other | TCR-001 | All chapters, tile boundaries and finale pass save/reload scenarios |
| G12.10 | NOT RUN | other | - | Recovery checkpoint is distinct from a later manual save |
| G13.01 | NOT RUN | other | - | World clock advances one second per active-play second |
| G13.02 | NOT RUN | other | - | Pause and tab hiding freeze gameplay time without catch-up |
| G13.03 | NOT RUN | other | - | Local day/night lighting derives from UTC and geographic location |
| G13.04 | NOT RUN | other | - | Season is selectable on new campaign and retained on resume |
| G13.05 | FAIL | other | TCR-001 | Weather evolves plausibly through every geographic region |
| G13.06 | NOT RUN | other | - | Wet/snow conditions affect grip consistently across quality presets |
| G13.07 | NOT RUN | other | - | Weather and RNG are reproducible through save/reload |
| G14.01 | FAIL | route extension to Calgary | TCR-006 | Fictional off-corridor airfield approach is playable under player control |
| G14.02 | FAIL | route extension to Calgary | TCR-006 | Validated trigger starts actual aircraft/camera animation |
| G14.03 | FAIL | route extension to Calgary | TCR-006 | Invalid or failed approach restores a safe checkpoint |
| G14.04 | FAIL | route extension to Calgary | TCR-006 | Skip completes cinematic state without corrupting race results |
| G14.05 | FAIL | route extension to Calgary | TCR-001 | Reload works before and during the finale |
| G14.06 | FAIL | route extension to Calgary | TCR-006 | Results contain rank, elapsed time, distance, peak speed, energy, damage and retries |
| G14.07 | FAIL | route extension to Calgary | TCR-014 | Replay and post-credit/menu return work after ending |
| G15.01 | NOT RUN | other | - | Minimum, Low, Medium, High, Ultra and Extreme change actual rendering |
| G15.02 | NOT RUN | other | - | Auto adapts with hysteresis without changing simulation rules |
| G15.03 | NOT RUN | other | - | Custom rendering controls change actual displayed output |
| G15.04 | BLOCKED | other | TCR-016, TCR-020 | WebGPU works when supported and WebGL2 fallback is capability based |
| G15.05 | NOT RUN | other | - | Graphics device loss rebuilds renderer without losing game state |
| G15.06 | FAIL | other | TCR-007, TCR-019 | Region-specific actual scene captures satisfy the required visual target |
| G15.07 | FAIL | other | TCR-007, TCR-019 | Cockpit instruments, windshield/wipers and mirrors function |
| G15.08 | FAIL | other | TCR-007, TCR-019 | Vehicle damage and scene scale remain coherent in actual motion |
| G15.09 | FAIL | other | TCR-007, TCR-019 | No known material clipping, occlusion, seam, shadow or camera defect remains |
| G16.01 | BLOCKED | other | TCR-008 | Supported low-end desktop meets measured Minimum 720p/30 target or approved measured justification |
| G16.02 | BLOCKED | other | TCR-008 | Supported midrange desktop meets measured Medium 1080p/60 target or approved measured justification |
| G16.03 | BLOCKED | other | TCR-008 | Supported capable GPU meets measured High/Ultra 1440p/60 target or approved measured justification |
| G16.04 | BLOCKED | other | TCR-008 | Performance/uncapped claims are backed by declared hardware measurements |
| G16.05 | BLOCKED | other | TCR-008, TCR-020 | Median, p95, p99, one-percent-low and simulation-miss data are recorded |
| G16.06 | NOT RUN | other | - | Entity, worker, GPU-resource and world-cache use stay within measured bounds |
| G16.07 | FAIL | other | TCR-001 | Slow network, disconnect and retry cannot enter missing collision data |
| G16.08 | BLOCKED | other | TCR-008 | Startup payload, playable latency and package decode/upload stalls are measured |
| G16.09 | BLOCKED | other | TCR-008 | Urban, mountain, rain/night, dense traffic and bridge fixtures are benchmarked |
| G16.10 | BLOCKED | other | TCR-008 | At least two hours of production browser soak shows no sustained leak or runaway growth |
| G16.11 | BLOCKED | other | TCR-008 | Full-route streamed simulation performance is measured |
| G16.12 | NOT RUN | other | - | Software-rendered or Node microbenchmarks are not represented as GPU acceptance |
| G17.01 | NOT RUN | other | - | Main menu, garage, settings, pause, continue, credits and all visible actions work |
| G17.02 | NOT RUN | other | - | HUD shows accurate controls, energy, temperature, damage, race and checkpoint state |
| G17.03 | BLOCKED | other | TCR-014 | Text, contrast, focus, keyboard operation and reduced viewport readability are inspected |
| G17.04 | NOT RUN | other | - | Reduced-motion and camera options actually change presentation |
| G17.05 | NOT RUN | other | - | Audio unlock, mute and category volumes work after a browser gesture |
| G17.06 | FAIL | other | TCR-011 | Essential dynamic vehicle/environment sounds are present and synchronized |
| G17.07 | NOT RUN | other | - | Settings persist independently of campaign saves |
| G17.08 | NOT RUN | other | - | Unsupported platform/data errors are clear and recoverable |
| G17.09 | NOT RUN | other | - | User-facing title is TransCanada Race |
| G18.01 | NOT RUN | other | - | Pages path is static and has no billed runtime dependency |
| G18.02 | NOT RUN | other | - | Workers Static Assets path has no dynamic worker-first or billing binding |
| G18.03 | NOT RUN | other | - | Artifact file count is at most 18000 |
| G18.04 | NOT RUN | other | - | Every static asset is at most 24 MiB |
| G18.05 | NOT RUN | other | - | Actual bytes, content hashes and missing manifests are audited |
| G18.06 | BLOCKED | other | TCR-018 | Both local hosting previews return correct MIME/cache/security and real missing-asset errors |
| G18.07 | BLOCKED | other | TCR-018 | Current account/service limits and deployment feasibility are verified before authorized deployment |
| G18.08 | NOT RUN | other | - | Deployment, billing activation and paid services require explicit owner authorization |
| G18.09 | NOT RUN | other | - | No client or committed source contains credentials or restricted data |
| G19.01 | NOT RUN | other | - | Every distributed code dependency has a pinned version and license |
| G19.02 | FAIL | other | TCR-009 | Every production geographic file has complete source/version/date/checksum/CRS/datum/license lineage |
| G19.03 | NOT RUN | other | - | Distributed original art and audio have rights and attribution records |
| G19.04 | FAIL | other | TCR-009 | Reprocessing the full world is deterministic with pinned inputs and transformations |
| G19.05 | NOT RUN | other | - | No restricted Google extracts or ripped assets are distributed |
| G19.06 | NOT RUN | other | - | Optional OSM-derived data satisfy source separation and ODbL obligations if used |
| G20.01 | NOT RUN | other | - | Exact source commit, lockfile and built-asset hashes bind release evidence |
| G20.02 | FAIL | other | TCR-017 | No known actionable unresolved defect remains unless specifically non-material owner-waived |
| G20.03 | FAIL | other | TCR-014 | No unfinished mandatory control or feature is presented as complete |
| G20.04 | NOT RUN | other | - | All unverified targets and unavailable hardware/data/rights are explicitly reported |
| G20.05 | NOT RUN | other | - | Frozen candidate is rebuilt and complete mandatory regression is rerun after repairs |
| G21.01 | NOT RUN | other | - | All D01-D44 and G01-G32 are decomposed into independently verifiable criteria |
| G21.02 | NOT RUN | other | - | Every atomic criterion maps implementation, check plan, proof and exact state |
| G21.03 | NOT RUN | other | - | Fresh-context adversarial review is independent of feature implementation |
| G21.04 | NOT RUN | other | - | Defect register includes reproduction, expected/actual, cause, fix and retest evidence |
| G21.05 | NOT RUN | other | - | Missing proof, stale hashes, partial gates and invalid status transitions fail closed |
| G21.06 | NOT RUN | other | - | Final independent release review inspects the exact frozen candidate |
| G21.07 | NOT RUN | other | - | Canonical public GitHub main work is preserved without destructive replacement |
| G21.08 | NOT RUN | other | - | Repeated implement, inspect, repair and regression cycles are evidenced |
| G22.01 | FAIL | route extension to Calgary | TCR-001, TCR-003 | One hundred percent of required route chainage is source accounted |
| G22.02 | FAIL | route extension to Calgary | TCR-001 | All national production packages and their dependencies are available |
| G22.03 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Every road section has authoritative rendered and collision surfaces |
| G22.04 | NOT RUN | route extension to Calgary | - | Global scale validation passes without a hidden non-unit scale factor |
| G22.05 | FAIL | route extension to Calgary | TCR-001, TCR-003 | Segment-level lengths and structures are individually validated |
| G22.06 | FAIL | route extension to Calgary | TCR-001 | Full continuous traversal uses ordinary production streamed collision readiness |
| G22.07 | FAIL | route extension to Calgary | TCR-001, TCR-003 | No invented shortcut or procedural filler replaces missing highway geometry |
| G23.01 | FAIL | other | TCR-007, TCR-019 | Each geographic region has actual screenshot evidence |
| G23.02 | BLOCKED | other | TCR-007, TCR-019 | Each geographic region has actual motion evidence |
| G23.03 | BLOCKED | other | TCR-007, TCR-019 | Every vehicle has original art inspection evidence from all required views |
| G23.04 | FAIL | other | TCR-007, TCR-019 | Naturalistic lighting/materials/scenery meet cinematic photorealism target |
| G23.05 | FAIL | other | TCR-007, TCR-019 | No known visual realism defect remains unaddressed |
| G23.06 | BLOCKED | other | TCR-007, TCR-019 | All six presets and Auto/Custom transitions are inspected in motion |
| G23.07 | BLOCKED | other | TCR-007, TCR-019 | Day/night/rain/snow/fog are inspected where geographically applicable |
| G23.08 | BLOCKED | other | TCR-007, TCR-019 | Cockpit/chase, urban/mountain/bridge/tunnel/interchange/coastal scenes are inspected |
| G23.09 | BLOCKED | other | TCR-007, TCR-019 | Rebases, LOD/package seams, high speed, window sizes and fullscreen are inspected |
| G23.10 | NOT RUN | other | - | Every visual claim records actual build, device/browser, resolution, settings and defect assessment |
| G24.01 | FAIL | other | TCR-002 | Nearby-town inclusion inventory has documented lawful source criteria |
| G24.02 | FAIL | other | TCR-002 | Each included town has a named adopted boundary polygon |
| G24.03 | FAIL | other | TCR-002 | Every public drivable segment within each boundary is accounted for |
| G24.04 | FAIL | other | TCR-002 | Each town graph has actual connected drivable surfaces and collision |
| G24.05 | FAIL | other | TCR-002 | Highway/town transitions preserve scale and validated route progress |
| G24.06 | FAIL | other | TCR-002 | Boundaries, navigation/map and streaming work without arbitrary two-kilometre clipping |
| G24.07 | NOT RUN | other | - | Checkpoints occur at every 25000 m of canonical route chainage |
| G24.08 | FAIL | other | TCR-001 | Chapter and finale safety checkpoints supplement the interval chain |
| G24.09 | FAIL | other | TCR-001 | Every scheduled checkpoint has a valid safe recovery pose and reload test |
| G25.01 | NOT RUN | other | - | An original fictional cast and coherent twelve-chapter story are authored |
| G25.02 | FAIL | other | TCR-015 | Atmospheric opening, every regional chapter and finale play in the actual game |
| G25.03 | FAIL | other | TCR-015 | Regional objectives and events are geographically appropriate and varied |
| G25.04 | NOT RUN | other | - | Seeded event selection is deterministic and constrained by feasibility |
| G25.05 | NOT RUN | other | - | Cooldowns and history prevent repeat spam |
| G25.06 | NOT RUN | other | - | Completion/failure and same-tick event outcomes are fair |
| G25.07 | NOT RUN | other | - | Skipping presentation preserves objectives and race state |
| G25.08 | NOT RUN | other | - | Mid-story and mid-event reload restore exact progress |
| G25.09 | FAIL | other | TCR-015 | Story transitions preserve uninterrupted real-distance/time driving |
| G25.10 | BLOCKED | other | TCR-015 | Actual chapter playback and cinematic transitions are inspected |
| G26.01 | NOT RUN | opponents/traffic/police/fuel | - | At least three pursuit challenge presets are selectable |
| G26.02 | NOT RUN | opponents/traffic/police/fuel | - | Presets cause meaningful bounded escalation/capture differences |
| G26.03 | NOT RUN | opponents/traffic/police/fuel | - | Selected difficulty persists in snapshots and reload |
| G26.04 | NOT RUN | opponents/traffic/police/fuel | - | Difficulty leaves core vehicle physics and road topology unchanged |
| G26.05 | FAIL | opponents/traffic/police/fuel | TCR-005 | Actual pursuit actors obey fairness and safe spawning at every difficulty |
| G26.06 | NOT RUN | opponents/traffic/police/fuel | - | Difficulty descriptions provide fictional game rules only |
| G27.01 | NOT RUN | other | - | Garage cosmetic controls actually change original car appearance |
| G27.02 | NOT RUN | other | - | Garage physical sliders/presets apply bounded unit-aware tuning |
| G27.03 | NOT RUN | other | - | Tuning causes measurable relevant handling/performance effects |
| G27.04 | NOT RUN | other | - | Stock configuration is defined and reset works |
| G27.05 | NOT RUN | other | - | Verified stock reference and estimated/tuned telemetry are distinguished |
| G27.06 | NOT RUN | other | - | Paint/tuning survive save/reload and remain per selected vehicle |
| G27.07 | NOT RUN | other | - | Fictional fixture validates tuned performance without public-road guidance |
| G28.01 | FAIL | opponents/traffic/police/fuel | TCR-013 | EV mobile replenishment has a visible functioning fictional encounter |
| G28.02 | NOT RUN | opponents/traffic/police/fuel | - | EV stationary charging is reachable and transfers actual energy |
| G28.03 | FAIL | opponents/traffic/police/fuel | TCR-013 | Petrol mobile refuelling has a visible animated functioning encounter |
| G28.04 | FAIL | opponents/traffic/police/fuel | TCR-007, TCR-019 | Support vehicles and connecting/transfer/recovery animations are visually finished |
| G28.05 | NOT RUN | opponents/traffic/police/fuel | - | Service rejects incompatible vehicle/resource types |
| G28.06 | NOT RUN | opponents/traffic/police/fuel | - | Resource transfer is conserved and full capacity never overshoots |
| G28.07 | NOT RUN | opponents/traffic/police/fuel | - | Empty vehicle can request valid service without impossible softlock |
| G28.08 | NOT RUN | opponents/traffic/police/fuel | - | Cancellation/lost contact/cooldown recover coherently |
| G28.09 | NOT RUN | opponents/traffic/police/fuel | - | Active service and full/empty states survive save/reload |
| G28.10 | BLOCKED | opponents/traffic/police/fuel | TCR-007, TCR-019 | Actual mobile/stationary EV and petrol interaction footage is inspected |
| G29.01 | FAIL | trees/vegetation | TCR-012 | Trains move on source-supported or explicitly reconstructed rail alignments |
| G29.02 | FAIL | trees/vegetation | TCR-012 | Plausible wildlife models animate and behave within appropriate habitat |
| G29.03 | FAIL | trees/vegetation | TCR-012 | Rivers visibly flow with coherent direction and shore transitions |
| G29.04 | FAIL | trees/vegetation | TCR-012 | Vegetation varies with Canadian climate/region |
| G29.05 | FAIL | trees/vegetation | TCR-012 | Recognizable regional building exteriors are present |
| G29.06 | FAIL | trees/vegetation | TCR-012 | Seasonal scenery variants are convincing across regions |
| G29.07 | NOT RUN | trees/vegetation | - | Speed sensation follows physical suspension and measured speed |
| G29.08 | NOT RUN | trees/vegetation | - | Wind and vehicle audio scale coherently with measured speed |
| G29.09 | NOT RUN | trees/vegetation | - | Camera motion is restrained and reduced-motion settings are honored |
| G29.10 | BLOCKED | trees/vegetation | TCR-012 | Ground contact, clipping, distance transitions and animation are inspected |
| G29.11 | NOT RUN | trees/vegetation | - | Living scene entities and memory are bounded and disposed |
| G29.12 | NOT RUN | trees/vegetation | - | Wildlife/bystander harm is not rewarded |
| G30.01 | NOT RUN | opponents/traffic/police/fuel | - | All fifteen rivals have stable unique identity and fictional biography |
| G30.02 | NOT RUN | opponents/traffic/police/fuel | - | Each rival retains its selected individual car and driving traits |
| G30.03 | NOT RUN | opponents/traffic/police/fuel | - | Rival fuel/charge/nitro is persistently accounted |
| G30.04 | NOT RUN | opponents/traffic/police/fuel | - | Rival mechanical damage and failure are persistent |
| G30.05 | NOT RUN | opponents/traffic/police/fuel | - | Checkpoint/event/damage/energy/retry/result history is bounded and preserved |
| G30.06 | NOT RUN | opponents/traffic/police/fuel | - | Near/far migration preserves authoritative history and ranking |
| G30.07 | NOT RUN | opponents/traffic/police/fuel | - | Checkpoint restore and reload preserve every rival history |
| G30.08 | FAIL | opponents/traffic/police/fuel | TCR-001 | Full-route finish/failure verifies histories and final standings for every rival |
| G31.01 | NOT RUN | other | - | Replay stores bounded versioned recorded scene data |
| G31.02 | FAIL | other | TCR-014 | Replay reconstructs sufficient vehicles, traffic, pursuit, weather/time and scene events |
| G31.03 | NOT RUN | other | - | Playback can play, pause and scrub a timeline |
| G31.04 | NOT RUN | other | - | Replay offers working camera selection |
| G31.05 | NOT RUN | other | - | Invalid versions/world/records are rejected clearly |
| G31.06 | NOT RUN | other | - | Photo mode freezes authoritative simulation |
| G31.07 | NOT RUN | other | - | Photo mode hides HUD and provides bounded camera adjustment |
| G31.08 | BLOCKED | other | TCR-014 | Photo captures an actual locally saved rendered image |
| G31.09 | NOT RUN | other | - | Playback and photo leave race time/results/checkpoints unchanged |
| G31.10 | NOT RUN | other | - | Frame/byte retention and storage-full behavior remain bounded |
| G31.11 | FAIL | other | TCR-014 | Replay import/export and recovery are usable through the actual interface |
| G32.01 | NOT RUN | other | - | Original dynamic soundtrack actually produces music |
| G32.02 | NOT RUN | other | - | Music adapts to fictional race intensity/state |
| G32.03 | NOT RUN | other | - | Music off and separate volume work and persist |
| G32.04 | NOT RUN | other | - | Engine/motor synthesis is distinct for relevant vehicle configurations |
| G32.05 | NOT RUN | other | - | Appropriate turbo/shift/tyre sounds respond to physical state |
| G32.06 | FAIL | other | TCR-011 | Weather/impact/environment/bridge/tunnel/cabin acoustics are complete |
| G32.07 | FAIL | other | TCR-011 | Nearby traffic/opponent/pursuit sounds are spatially positioned |
| G32.08 | NOT RUN | other | - | Pause/resume, focus loss and reload preserve audio lifecycle |
| G32.09 | BLOCKED | other | TCR-011 | Actual sound is captured and listened to across required scenarios |
| G32.10 | BLOCKED | other | TCR-011 | Long-session voice budget, clipping, clicks and stuck sounds are tested |
| G32.11 | NOT RUN | other | - | All music and sound rights are original or legally distributable |

| Issue | Severity | Status | Requirements | Title |
| --- | --- | --- | --- | --- |
| TCR-001 | P1 | OPEN | D02, D27, G02, G03, G04, G22 | Full continuous production world is unavailable |
| TCR-002 | P1 | OPEN | D28, G24 | Town inventory and complete drivable public networks are missing |
| TCR-003 | P1 | OPEN | G02, G03, G22, G24 | Geographic lane, elevation and structure acceptance remains unresolved |
| TCR-004 | P1 | OPEN | D07, G10 | Civilian actor acceptance on verified road and town networks is incomplete |
| TCR-005 | P1 | OPEN | D10, D31, G11, G26 | Fictional pursuit actor acceptance on the release route is incomplete |
| TCR-006 | P1 | OPEN | D11, D41, G04, G14 | Fictional controlled aircraft finale is unavailable |
| TCR-007 | P1 | OPEN | D01, D24, D27, D35, G15, G23 | Actual Chromium frame shows terrain occluding the car and scene |
| TCR-008 | P1 | BLOCKED | D18, G16 | Representative GPU performance and two-hour soak are unverified |
| TCR-009 | P1 | OPEN | D15, D21, G05, G19 | Ten complete road-legality and production-reference dossiers are not verified |
| TCR-010 | P1 | OPEN | D05, D08, D15, D24, G05, G06 | All-car comparable physical calibration and damage-art acceptance are incomplete |
| TCR-011 | P1 | OPEN | D36, D38, D44, G17, G32 | Complete dynamic spatial audio and actual audio acceptance are missing |
| TCR-012 | P1 | OPEN | D37, G29 | Required living landscape content is absent |
| TCR-013 | P1 | OPEN | D16, D33, D40, G07, G28 | Animated energy-service encounter lacks complete production acceptance |
| TCR-014 | P1 | OPEN | D43, G31 | Replay does not reconstruct the complete recorded scene |
| TCR-015 | P1 | OPEN | D30, D34, D41, D42, G25 | Regional story and director are not integrated over the full production route |
| TCR-016 | P1 | OPEN | G01, G08, G16, G17 | Actual production Chromium driving test fails before movement |
| TCR-017 | P2 | OPEN | D26, G20, G21 | Evidence validator and atomic traceability repair need candidate verification |
| TCR-018 | P1 | BLOCKED | D14, G18 | Both free-host preview behaviors are not yet demonstrated |
| TCR-019 | P1 | OPEN | G15, G17, G23 | Cockpit mirrors and wipers are not complete |
| TCR-020 | P1 | OPEN | D18, G01, G15, G16 | Renderer frame lifecycle and timing measurements require corrected-build verification |
| TCR-021 | P1 | OPEN | D01, G01, G16 | Physical NVIDIA Chromium fails to complete production warmup |
| TCR-022 | P1 | OPEN | G01, G06, G10, G12, G31 | Live replay recording stops the Cypress opening drive |
| TCR-023 | P1 | OPEN | G01, G10, G12, G22 | Traffic queue blocks the Cypress opening stop |
| TCR-024 | P1 | OPEN | G01, G03, G12, G16, G22 | Eastbound Cypress tile handoff hits the browser safety pause |
| TCR-025 | P1 | OPEN | G02, G03, G22, G24 | The estimated grade at km 25 lies above the source surface |

<!-- spec-checklist:register:end -->
