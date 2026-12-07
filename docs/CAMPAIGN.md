# Campaign, civilian traffic, persistence and replay implementation

Status: **pre-release implementation; no complete release gate is certified by this document.**

This track started from specification-only main `9035e0a74a4df889b7c7cb55e21af67fff559926`. All root and prompt-pack instructions were read before coding. The test observations below refer to the in-progress source tree on 7 December 2026, not a frozen release candidate. The integrator must rerun on the exact candidate and retain that commit/build identity.

## Implemented interfaces

`src/race/campaign.ts` exposes:

- `createCampaign({ carId, vehicleIds, seed, season, difficulty, startUtcMs, mode, initialWeather })`.
- `stepCampaign(state, dt, playerTelemetry, routeMetadata)` for one active fixed tick; mutates the single authoritative campaign.
- `setPaused`, `skipStory`, `getStandings`, `drainCheckpointEvents`, `restoreCheckpoint` and `completeFinale`.

State contains elapsed/world time, route/dataset identity, validated chainage, checkpoint events, 15 rival identities and complete vehicle physics states, civilian traffic state, fictional pursuit, seasonal weather, narrative, race director, results and retry statistics.

`RouteMetadata` requires the data identity/hash, source route length, currently available length, and a separate completeness flag. Source-derived chapter markers, lanes and service points are optional inputs until acquired; they must not be invented by dividing a map into equal regions. A development excerpt stops at its coverage boundary and cannot enter the finale. The finale additionally requires explicit `progressIsContinuous: true`, actual chainage completion and a controlled player trigger. A large player progress jump is rejected rather than silently awarding checkpoints.

The normal runtime should supply 1/120 second ticks. The campaign rejects negative/nonfinite/large deltas, freezes all campaign systems while paused and stores the world clock as start UTC plus exact elapsed active time. It does not read wall time to catch up after suspension. The renderer may display the state at a different frame rate without changing these rules.

## Acceptance work covered

| Requirements | Working implementation | Evidence and remaining limits |
|---|---|---|
| D03/D04/D39; G09/G30 | Fifteen unique original fictional identities/bios/traits, persistent car assignments, bounded histories, finish/failure/resource state | Unit tests confirm identity, resources, save continuity and independence from the player's position. Near vehicle collision AI, lane-change/overtake planning and full-route finishes remain open. |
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

This does not certify calibrated rival capability or complete AI. Current navigation is one-dimensional along the road chainage; the near-field renderer/physics must supply actual path curvature, 3D contacts and feasible overtaking/merging. The source route must provide all necessary service locations for a full campaign; absent source locations are not secretly fabricated. A depleted rival has a recorded failure state, not a teleport or replacement.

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

1. Render traffic/rival actors using the authoritative sampled road positions and lane directions; integrate their physical contacts and source-based lane navigation.
2. Connect complete source chapter/lane/service metadata; preserve the route-complete gate and don't certify the excerpt as a campaign.
3. Capture a full valid physics/world snapshot only after a safe checkpoint event. On storage failure show retry/export feedback while preserving the prior save.
4. Run the browser storage fixture in a browser-capable execution environment and record the exact candidate and raw results.
5. Exercise integrated HUD, pause, restore, pursuit differences, objectives, replay and photo UI through the actual production game; then perform a fresh-context review against all relevant gates.
