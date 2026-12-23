# Campaign, civilian traffic, persistence and replay implementation

Status: **pre-release implementation; no complete release gate is certified by this document.**

This track started from specification-only main `9035e0a74a4df889b7c7cb55e21af67fff559926`. All root and prompt-pack instructions were read before coding. The test observations below refer to the in-progress source tree on 7 December 2026, not a frozen release candidate. The integrator must rerun on the exact candidate and retain that commit/build identity.

## Implemented interfaces

`src/race/campaign.ts` exposes:

- `createCampaign({ carId, vehicleIds, seed, season, difficulty, startUtcMs, mode, initialWeather, scenery })`. `scenery: 'christmas'` makes the drive a winter one and changes only what is drawn.
- `stepCampaign(state, dt, playerTelemetry, routeMetadata)` for one active fixed tick; mutates the single authoritative campaign.
- `setPaused`, `skipStory`, `getStandings`, `drainCheckpointEvents`, `restoreCheckpoint` and `completeFinale`.

State contains elapsed/world time, route/dataset identity, validated chainage, checkpoint events, 15 rival identities and complete vehicle physics states, civilian traffic state, fictional pursuit, seasonal weather, narrative, race director, results and retry statistics.

`RouteMetadata` requires the data identity/hash, source route length, currently available length, and a separate completeness flag. Source-derived chapter markers, lanes and service points are optional inputs until acquired; they must not be invented by dividing a map into equal regions. A development excerpt stops at its coverage boundary and cannot enter the finale. The finale additionally requires explicit `progressIsContinuous: true`, actual chainage completion and a controlled player trigger. A large player progress jump is rejected rather than silently awarding checkpoints.

The normal runtime should supply 1/120 second ticks. The campaign rejects negative/nonfinite/large deltas, freezes all campaign systems while paused and stores the world clock as start UTC plus exact elapsed active time. It does not read wall time to catch up after suspension. The renderer may display the state at a different frame rate without changing these rules.

## Acceptance work covered

| Requirements | Working implementation | Evidence and remaining limits |
|---|---|---|
| D03/D04/D39; G09/G30 | Fifteen unique original fictional identities/bios/traits, persistent car assignments, bounded histories, finish/failure/resource state | Unit tests confirm identity, resources, save continuity and independence from the player's position. The shared Rapier near-rival coordinator is now connected to the runtime; browser collision evidence, lane-change/overtake planning and full-route finishes remain open. |
| D07; G10 | Seeded civilian classes with physical sizes, fuel use, bounded acceleration, car-following/emergency brakes, lane direction/speed, authored stop constraints, spawn separation, capped population/history | Synthetic tests cover direction, stop/resume, overlap rejection and 120 seconds of traffic lifecycle. Source-backed intersections, lane changes/merges and complete 3D collisions remain open. |
| D10/D31; G11/G26 | Three selectable fictional challenge definitions, bounded incident-based heat, escalation/cooldown, finite unit requests, helicopter request and stationary physical-contact capture conditions | State transition tests execute. Unit requests alone do not prove animated/rendered police or helicopter behavior; actual physical actors/audio require scene integration and inspection. |
| D06/D19/D29; G12/G24 | Exact 25,000 m checkpoint events plus supplied chapter/finale checkpoints; detached consistent restore and retry accounting | Crossing tests execute. Fatal crash/capture is checked before checkpoint emission, so failure cannot overwrite the last safe checkpoint. Full-route source coverage, safe source geometry and real storage of every checkpoint remain open. |
| D12/D13; G13 | Active-time UTC clock, pause freeze, seeded seasonal/regional weather state and continuous wetness/fog transitions; grip independent of visual quality | Clock/pause/save tests execute. Regional sun/timezone rendering, all-season footage and full climate/geographic audit remain open. |
| D30/D34/D41/D42; G25 | Twelve authored original chapter texts/objectives, skippable presentation state, seeded contextual event selection, cooldown/history, collision-free objective rules | Director determinism/failure/cooldown and skip-state tests execute. Source-derived chapter placement and complete cinematic playback evidence remain open. |
| D11; G14 | Explicit approach/cinematic/finish state transitions with controlled trigger, skip validation and result state | Synthetic positive/negative tests execute. This is not a completed aircraft/airfield asset or a verified campaign completion. |
| D43; G31 | Bounded versioned scene recorder, detached scene data, interpolation, scrub, playback state, camera choice, dataset/version validation | Tests execute for isolation, retention, heading wrap and import. Actual camera UI/photo image export and complete replay of weather/entities must be exercised in the integrated browser scene. |
| G12/G19/G21 | SHA-256 save integrity, strict finite/schema/world validation, IndexedDB current + valid backup, serialized same-tab writes and conflict-aware multiple-tab writes, import/export and backup recovery | Unit tests execute for envelope/data validation. Actual Chromium persistence test exists but was blocked in this child's container by OS socket permissions; see below. |

## Rival vehicle consistency

All rivals use `createVehicleState` and the same `stepVehicle` wheel, powertrain, fuel/EV, thermal, gear, tire and service integrator as the player. A route-following controller sets bounded throttle/brake requests. It does not read the player's progress to change pace. Visibility filtering or state migration cannot reset progress, speed, resources or history. Authored stationary service points use the actual shared service state machine.

This does not certify calibrated rival capability or complete AI. The far representation follows road chainage. The integrated near-field coordinator supplies actual route-following controls, shared Rapier contacts and preserved 3D vehicle state; feasible overtaking/merging and browser playtest evidence remain open. The source route must provide all necessary service locations for a full campaign; absent source locations are not secretly fabricated. A depleted rival has a recorded failure state, not a teleport or replacement.

## Civilian traffic integration

`createTraffic(seed, { density, maxAgents })` and `stepTraffic(state, dt, environment)` expose `state.agents`. Each agent has its identity, class, lane, direction, chainage, speed, dimensions, body color, brake lights, resource/damage state and bounded history. Render against `route.sample(agent.progressM)`; oncoming agents add PI to route heading. Sampled x/y/z are not free to replace authoritative chainage or source lane direction.

The environment accepts source lane definitions, player/other traffic obstacles and authored traffic signals/stop constraints. The default two-way lane profile is explicitly an engineering development assumption, **not evidence of the actual source highway lane layout**. Cars spawn beyond the requested visible range and reject overlaps. Resource and acceleration values are original civilian engineering estimates, not claims about any real manufacturer/model.

## Save and replay contracts

`src/storage/index.ts` exports `BrowserSaveStore`, `encodeSave`, `decodeSave` and `GameSnapshot`. A snapshot includes release/dataset/route identity, the full campaign and actual vehicle state, global latitude/longitude/height, and the independent settings version reference. It rejects NaN, infinity, unsupported JavaScript values, invalid subsystem shapes, wrong car identities, missing/duplicated rivals, invalid clock relationships, tampered checksums, unsupported versions and mismatched worlds. Invalid imports must never replace a valid save. All snapshots detach before asynchronous hashing/writing.

`BrowserSaveStore.save` uses one transaction for current and backup. It validates the previous snapshot before retaining it; a corrupt current snapshot cannot replace a valid backup. A compare-and-retry write avoids racing another open tab. Load tries current then validated backup. Storage unavailable/quota/version/world errors are explicit and recoverable by the app; browser data can be cleared by the user, so export remains necessary.

The replay recorder retains at most 1,800 scene frames by default and an 8 MiB byte budget. Older frames are evicted when either bound is reached, preventing dense scenes from growing beyond the supported export size. It never receives a mutable authoritative campaign reference. Vehicle coordinates are stable world-frame metre doubles, not rebased render floats. Start a new recorder on checkpoint restore rather than writing a non-monotonic timestamp. Source datasets must match on import. The integrated app must pause the authoritative race during photo/replay modes.

## Tests actually executed

Command:

```sh
npm test -- tests/campaign.test.ts tests/campaign-traffic.test.ts tests/storage.test.ts
```

Observed after the schema/adversarial fixes: **3 test files, 37 tests passed**, Vitest 5.1.2; reported duration 484 ms in this container. These tests use explicitly synthetic route fixtures and do not establish Canadian geographic coverage, real desktop performance, art quality, final deployment or a full release gate.

Targeted lint command:

```sh
npx eslint src/race src/ai src/storage tests/campaign*.test.ts tests/storage* --no-warn-ignored
```

Observed: targeted lint passed with no findings. Integration must also record its whole-tree lint/typecheck run. The latest `npm run typecheck` completed successfully after integration repaired the renderer typing. This remains a development worktree result until rerun on the exact committed candidate.

### Actual browser persistence attempt

`node tests/storage-browser.mjs` starts an isolated Vite fixture on local port 4182, uses the actual storage modules, and exercises empty store, save/load, export, invalid import preservation, two writers, raw current-slot corruption, backup recovery, later saving, version rejection and a real Chromium process restart using the same local profile. No gameplay is bypassed or claimed by this fixture.

Execution attempted with `/tmp/tcr-chrome/opt/google/chrome/chrome`. The browser exited before opening a page:

```text
FATAL:chrome/browser/process_singleton_posix.cc:297
socket() failed: Operation not permitted (1)
process did exit: exitCode=null, signal=SIGABRT
```

Therefore browser persistence remains **BLOCKED in this child execution environment**, not passed. Run the committed script in the integrator's browser-capable environment (set `TCR_CHROME_PATH` if needed). Quota exhaustion and cross-browser persistence are additional unverified cases; do not treat successful in-memory envelope tests as IndexedDB evidence.

## Adversarial repairs during this increment

- Fatal damage at an exact checkpoint boundary originally emitted a new checkpoint before declaring failure. Moved failure detection ahead of checkpoint creation and added a regression verifying no new unsafe checkpoint is emitted.
- Original distant racers used a separate coarse resource estimate. Replaced it with the actual shared vehicle integrator and persistent complete vehicle state. Tests prove visibility and player position cannot alter rival progress/resources.
- Initial save shape checks did not constrain every nested event/vehicle field. Added actual player/rival physics validation, event/history/checkpoint validation, traffic state bounds and corruption fixtures.
- Multiple concurrent `open()` calls could retain redundant IndexedDB connections. Added an in-flight connection promise, generation checks and late-success cleanup; actual browser proof remains pending due the execution failure above.

## Next concrete integration actions

1. Complete physical civilian/police actors and their rendering, source-based lane navigation, and feasible rival overtaking/merging. The near-rival coordinator is integrated; this is not a whole-AI acceptance claim.
2. Connect complete source chapter/lane/service metadata; preserve the route-complete gate and don't certify the excerpt as a campaign.
3. Capture a full valid physics/world snapshot only after a safe checkpoint event. On storage failure show retry/export feedback while preserving the prior save.
4. Run the browser storage fixture in a browser-capable execution environment and record the exact candidate and raw results.
5. Exercise integrated HUD, pause, restore, pursuit differences, objectives, replay and photo UI through the actual production game; then perform a fresh-context review against all relevant gates.


## Fresh integration and adversarial campaign audit — 7 December 2026

This follow-up was performed after the initial implementation, reading the integrated controller, UI, renderer interfaces, audio lifecycle, campaign and save code. It is development evidence, not a release-candidate certification. The first source snapshot was committed by the integrator as `4a43b03`; the narrative/director repairs below are subsequent working-tree changes until the integrator commits them.

### Controller, persistence and replay repairs

- Manual progress was incorrectly promoted to the recovery checkpoint by `restore()`. The save now keeps an optional, bounded, nonrecursive `recovery` snapshot separate from the current manual snapshot. This is a backwards-compatible v1 extension: old saves still resume; only a pristine legacy start can be inferred as a recovery checkpoint. An arbitrary legacy manual save is never relabeled as a checkpoint.
- Import previously could replace a valid browser save before discovering inconsistent geographic and local vehicle coordinates. World-transform consistency for both current and recovery snapshots is now checked **before** the write. Regression verifies the storage write is never called for that invalid import.
- Checkpoint saves and manual saves retain the same run identity, complete vehicle/campaign state, independent recovery data and optional runtime camera/performance preferences. A nested recovery, future recovery or recovery from another run is rejected.
- Replay close/Escape now exits through the replay lifecycle, clears the renderer override and returns to usable paused controls. Recorded quaternion, paint and per-wheel suspension/rotation state are detached from authority. Wheel interpolation uses recorded angular velocity to avoid reverse rotation aliasing.
- Frame construction now happens only when the replay recorder accepts its 10 Hz sample, rather than cloning all visible vehicle data on every 120 Hz physics tick.
- Fatal controller failure stops future frame execution and emits one error dialog. Graphics API replacement suspends updates while the previous engine is disposed and a replacement is awaited. Pending audio unlock cannot restart audio after focus loss/pause.
- New drives clear queued inputs and runtime modes; cockpit choice survives ordinary pause/resume. The pause UI disables unavailable recovery/save/resume actions instead of offering invalid actions.
- Stationary replenishment has a reachable control and a shared predicate requiring an authored service chainage, low speed and bounded lateral distance from the road. A vehicle far beside a station cannot replenish merely because its route chainage matches.
- Dialogs isolate background focus and restore the trigger on close. Minimap bounds use reduction instead of large spread arguments, and imported cosmetic strings are escaped before HTML insertion.
- Physical rival coordinator order is `prepare → shared physics → finish → campaign with exclusion IDs → synchronizeFar`. Managed states synchronize before saves and clear before explicit campaign/vehicle replacement. Initial and rebuilt renderers receive the stable authoritative state map. This prevents double integration and old physical actors leaking into a restored campaign.

The controller increment passed whole-project typecheck, scoped ESLint and **57 tests across four targeted files**. Its UI/controller tests use happy-dom, with renderer/audio dependencies explicitly mocked; they do not verify actual WebGL pixels, browser audio, GPU behavior or browser IndexedDB persistence.

### Distinct narrative and race-director audit

| Defect found | Repair and negative evidence |
|---|---|
| The app dismissed any visible story once total campaign time exceeded 22 seconds. Later chapters disappeared immediately. | Removed the global-time condition. Each chapter now has its own persisted beat index/time; a synthetic chapter entered after 3,600 active seconds remains visible and preserves race progress/time. |
| One line per chapter did not provide a developed fictional narrative. | Added 48 authored, timed dialogue beats across the 12 required chapter names, using all 15 stable rival voices. The implemented HUD presents them sequentially during the uninterrupted drive. Retired speakers are identified as recorded messages. Actual cinematic staging remains open. |
| Presentation state could not resume mid-dialogue. | Optional v1 presentation state survives checksum-verified save/reload; legacy visible narratives begin their current chapter without changing progress. Skip hides presentation and preserves objective, director state and race time. Invalid indices, chapter identities and completed/visible contradictions are rejected. |
| A sector completed after its deadline could still win because target completion was tested first. | Deadline/failure conditions precede completion; the late-crossing regression fails with an explicit persisted outcome. |
| A missing rival counted as a successful duel. | Missing, retired or otherwise unavailable duel rivals fail the event with an explicit reason. No rival is replaced or respawned. |
| End-of-tick distance could decide a duel incorrectly when both racers crossed in one tick. | Store preceding player/rival progress samples and compare interpolated crossing fractions. Tests cover both possible winners even when the later finisher is farther ahead at tick end. |
| Event selection did not consider source region/chapter, resource feasibility or conflicting gameplay. | Selection now constrains region plus chapter, weather, progress, available geometry, damage/energy, nearby viable rivals, story, pursuit, service and campaign status. It uses both active-time and chainage cooldowns, bounded recent templates and bounded persistent history. Regional templates never fabricate chapter chainages. |
| A fatal tick could award an objective before the campaign stopped. | Failure is processed before normal director selection/reward. A fatal-tick regression verifies no award and no new objective. |
| Reverse motion satisfied the pursuit's stationary test. | Capture now uses absolute speed; a 10-second reverse-motion regression accumulates no stationary capture time. |

New unit scenarios exercise every chapter sequence, all cast voices, exact mid-story restore, skipping, legacy presentation, regional constraints, infeasible events, late completion, missing rivals, same-tick crossing fairness, event restore, cooldowns, diversity and bounded history across 100 direct synthetic director events. Synthetic state transitions are labeled test fixtures; they are not footage of driving the real Canadian route.

Latest executed commands:

```sh
npm run typecheck
npx eslint src/race src/ai/pursuit.ts src/storage tests/campaign-narrative.test.ts --no-warn-ignored
npm test -- tests/campaign-narrative.test.ts tests/campaign.test.ts tests/campaign-traffic.test.ts tests/storage.test.ts tests/runtime-ui.test.ts
```

Observed: typecheck exit 0; scoped ESLint exit 0; **5 test files, 71 tests passed**, Vitest 5.1.2, reported duration **885 ms**. These are actual local unit/controller commands. Neither a CI run nor a browser pass is asserted here. Rerun on the exact committed candidate, and attach actual browser/audio/visual evidence before closing any applicable gate.

### Concrete remaining integration defects and acceptance gaps

1. **G25/D34/D41:** Timed in-world dialogue now functions, but it is not a cinematic camera/animation system. Regional cinematic staging, opening footage and the aircraft sequence still need real scene content and actual playback evidence. Source-derived chapter metadata for the complete canonical route is absent; only geographically verified markers may activate later chapters.
2. **G11/G26:** Pursuit heat/difficulty/capture logic exists, but the runtime does not yet create actual physical police vehicles or a visible/audible helicopter. It does not supply measured `nearbyPursuers`, so a real integrated capture is not yet reachable. Requested-unit counts are not proof of presence. Integrate finite supported actors through shared physics, preserve their state, then verify all difficulties without changing vehicle physics.
3. **G10:** Civilian traffic persists and follows lane-directed car-following rules, but it is not rendered or attached to shared near-field Rapier contacts. The default two-way lane profile is an explicit engineering assumption. Source lane/intersection/merge metadata and actual ordinary vehicle assets remain required. The traffic following logic currently ignores opposite-direction obstacles in the same lane; a correct near collision/navigation system must cover wrong-way encounters.
4. **G09/G30:** Near rivals now use real physics, but overtaking and merges remain incomplete. Fresh rival definitions store a unique display colour but their `VehicleState.cosmetics.paint` still starts with the vehicle default; bind that colour when creating a new rival without recolouring loaded saves. Initial start-grid support is being independently audited because the rear axle can extend behind the route strip's first sample.
5. **G12/G19/G21:** Browser IndexedDB persistence, multiple-tab races, quota failures, actual browser restart and import/export must be executed in a browser-capable environment. The local Chrome launch failed with OS socket `EPERM`; happy-dom and envelope tests do not replace this evidence.
6. **G31:** Replay now preserves player/rival 3D pose and visual wheel state, but complete civilian/police/helicopter/support/world event reconstruction is not implemented. Actual photo image export, camera limits, graphical accuracy, and paused authoritative-state integrity still need real browser inspection.
7. **G14:** The campaign state machine supports a validated finale trigger, but the integrated runtime supplies no actual airfield/aircraft trigger yet. Its development-section end handling is not a complete-route ending. Preserve the incomplete-route refusal and build the real fictional finale after valid full-route coverage.
8. **Lifecycle cleanup:** If a physics exception occurs between coordinator `prepare` and `finish`, its pending-step guard can prevent `clear()` during teardown. Dispose the physics/render/UI resources in `finally` blocks or add an explicit coordinator abort/reset operation; do not leave a failed frame's resources resident.

All affected release gates remain open. Dialogue, state-machine logic, source code presence and isolated tests are useful implementation progress; they do not satisfy the mandatory geographic, visual, audiovisual, browser, full-campaign or deployed-release evidence.

## Subsequent physical world-actor integration

The later implementation documented in `docs/WORLD-ACTORS.md` replaces the previously missing physical civilian/police/aircraft state integration. Real promoted ground bodies now feed capture presence and replay, with bounded continuous aircraft motion, save validation and exact-once near/far updates. Its raw evidence is `evidence/world-actors-tests.json` and `evidence/world-actors-benchmark.json`: 15 new actual-Rapier actor tests pass, and the broader campaign/storage/controller set passes 86 tests. Visual/audio/browser/source-coverage acceptance remains open; this does not retroactively certify the earlier incomplete state or close any release gate.

## Subsequent positional and replay audio integration

`docs/AUDIO.md` describes the actual nearby actor, original synthesis, eight-slot mixer and replay audio increment. Police/aircraft sound now comes from present scene actors rather than heat-based global oscillators. The controller records measured sound/velocity with replay scenes and isolates replay audio from live campaign state. Gesture unlock begins before awaited graphics/storage work; replay pause, seek, end and focus loss suspend sound. All volume categories, mute, reduced sudden effects and nearby-source captions now have live settings behavior. The first targeted local run passed 42 tests including actual Rapier obstruction queries; graph scheduling and DOM cases explicitly use unit doubles. Full browser/visual/audio/long-session evidence and remaining original sound refinement are still open.
