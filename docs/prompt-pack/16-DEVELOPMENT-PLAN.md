# Development sequence and integration plan

Phase 0 — environment, rights, exact owner decisions and task register. Verify browser/terminal/repo capability. Pin stack. Create CI/local test commands, file structure and release gates. No external spend.

Phase 1 — production vertical slice: one source-backed geographic section, road/terrain streaming and collision, one finished original vehicle or legitimately sourced car (temporary development fixtures clearly labeled), basic driving, HUD, chase/cockpit camera, speed limiter, checkpoint and static deployment preview. Prove metre units, floating origin, CCD and WebGL fallback before adding breadth. This is not the completed game.

Phase 2 — GIS pipeline and complete route: acquire licensed road/terrain inputs, build route graph and manifests, corridor road/structure generation, environment biomes and all chapter packages. Validate route continuity/scale and packaging budget. Parallelize preprocessing by region where tools support it. Record gaps explicitly.

Phase 3 — core simulation and roster: complete vehicle physics, damage, fuel/EV, nitro/performance, assists, cars and art. Verify asset rights before distribution; calibration harness and tests. Integrate controls and audio.

Phase 4 — living world: 15 persistent opponents, variable traffic, fictional pursuit state and helicopter, regional weather/day-night, near/far simulation. Implement save state, race progression and checkpoints. Stress test entity transitions and correctness.

Phase 5 — finale and complete product: fictional airfield and cinematic; garage, menus, UI, settings, gamepad and accessibility; all regions, visual polish and audio, complete flow from start to results.

Phase 6 — optimization and deployment: Auto/presets, GPU/CPU profiling, asset streaming/caching, hard free-tier package audit, Pages/Workers configurations, real browser tests and visual inspection. Resolve all known actionable defects, add regression tests, repeat visual and performance audits after fixes. Record hardware limitations.

Phase 7 — final acceptance: clean reproducible build, full route validator/replay, representative interactive play and human playthrough if available, soak and cross-browser tests, rights and quota verification, exact candidate release evidence. Do not declare complete if a gate is missing. Deliver artifact and documentation; deploy only with owner authorization.

At every phase: update status and task matrix, verify current code, fix issues immediately, integrate cleanly, and continue. If parallel tools exist, assign isolated modules with explicit interfaces and tests; otherwise work sequentially. Maintain coherent visual and technical direction. No unverified agents, jobs or background promises. Use actual tool results and measured progress, not percentages guessed from file count.

## Mandatory review at every milestone
Run the build/test/inspect/fix loop in document 21 before accepting each milestone. Keep requirement IDs and gate evidence synchronized in the repo. A milestone is not completion. After the final integration, start a separate full-candidate audit, reopen any failed gate, repair and rerun. Never finish the project on a passing build alone.

## v3.0 scope integration
Phase 2 includes complete nearby-town road graphs and coverage inventory. Phase 3 adds tuning and both electric replenishment types. Phase 4 adds living scenery, opponent histories, selectable police difficulty and race director. Phase 5 adds the full regional narrative and cinematics, replay/photo tools and original dynamic music. Phase 6 reviews cinematic photorealism in motion and across every region, town type and preset. Phase 7 executes G01–G32 and D01–D44 traceability. These are not optional future phases.
