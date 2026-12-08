# Replay numeric and retention audit

This increment supports D43 and G31.01, G31.02, G31.05, G31.09, G31.10 and G31.11. It does not certify any release gate. The audit was performed by the separate `replay_audit` agent against main `7264482ddae647bf45b125981513420e7f1e301a`; the exact original source, test inputs, commands, source hashes and observations are retained under `evidence/replay-numeric/`.

## Reproduced defects and repairs

| Defect | Severity | Before | Repair and scoped result |
| --- | --- | --- | --- |
| REPLAY-NUMERIC-001 | P1 | Finite extreme values passed JSON import, checksum-valid gzip import and the production encoder. Sampling produced NaN headings, infinite steering/wheel/rotor angles and an infinite UTC timestamp. A wind value of `1e308` at ordinary elapsed time generated 448 nonfinite weather vertex coordinates. | Explicit numeric domains reject unsafe records before a scene can be reconstructed. Errors identify the frame and affected field. All 22 original adversarial expectations now pass; before evidence records 22 failures. |
| REPLAY-RETENTION-001 | P1 | The actual recorder produced a valid 1,800-frame, sixteen-racer export of 3,969,455 bytes, then its importer rejected it with `Save structure exceeds supported limits`. The save validator's 100,000-node budget was applied to the complete replay. | The bounded envelope and every bounded frame are validated separately. The entire recorded ring now imports unchanged. The 8MiB file limit, 1,800-frame limit, entity/event limits, object/array limits, 48-level nesting limit and forbidden-key checks remain enforced. |
| REPLAY-IDENTITY-001 | P2 | The generic importer accepted unknown car definitions and permitted a stable ID to change model between frames. The application controller already blocked these cases, but the lower-level recording/file API did not. | Both recording and import validate supported car definitions and model stability within the retained recording. Identity bookkeeping releases entries when their final frame is evicted and on clear. Regression checks also reject reuse of a ground-vehicle ID by an aircraft. |

The original negative inputs are 22 JSON documents and 22 independently encoded, valid gzip containers. They are preserved in `negative-inputs.zip`, with individual byte counts and SHA-256 digests in `negative-inputs-manifest.json`. The independent container writer deliberately bypasses the production encoder's validation while generating correct lengths and checksums. Thus the decode checks exercise semantic validation after actual decompression and integrity verification. Checksums establish byte integrity, not the authenticity or physical accuracy of recorded events.

No malicious input is clamped into an accepted scene. Valid legacy unwrapped angles retain their original values in imported records. Playback uses convex scalar interpolation and angle reduction for short-arc deltas; full wheel and rotor revolutions are still reconstructed from their recorded rates. Live vehicle parameters, simulation time, geography and resource rules are unchanged.

## Supported numeric domains

These are serialization safety budgets. They are wider than the currently generated game values and do not retune the simulation.

| Field | Accepted domain | Basis |
| --- | --- | --- |
| Elapsed time and service timers | 0 to `2^32` seconds | Over 136 years of elapsed time; binary64 spacing remains below one microsecond. This comfortably includes the full-scale campaign and extended free driving. |
| UTC timestamp | ±8,640,000,000,000,000 milliseconds | The complete JavaScript Date domain; ordinary fractional millisecond simulation timestamps remain valid. |
| Coordinates and route chainage | Coordinates ±50,000,000m; chainage 0–50,000,000m | Retains the existing coordinate budget and covers the national route without geographic compression. The controller still applies the actual selected route length. |
| Heading, legacy wheel angle, individual wheel angle and rotor angle | ±`2^32` radians | Permits unwrapped legacy rotations while retaining approximately microradian binary64 resolution. |
| Steering | ±π/2 radians | Broad rendering domain encompassing all current steering limits. |
| Vehicle and wheel speeds | Existing ±300m/s; wheels ±2,000rad/s | The wheel budget exceeds the supported 300m/s divided by the smallest current wheel radius, multiplied by the current maximum 1.35 wheel-slip factor. |
| Wind and ambient temperature | 0–150m/s; −100°C to +100°C | Conservative weather presentation budgets; current weather generation produces much smaller ranges. Time × wind and particle-fall arithmetic remain finite at the elapsed-time boundary. |
| Weather deadline and random state | Deadline 0 to `2^32 + 900` seconds; unsigned 32-bit integer seed | The weather scheduler selects at most 900 seconds ahead and uses an unsigned 32-bit PRNG. |
| Presentation resources and delivered service quantities | 0–2,000 litres or kWh in the corresponding field | Retains the v1 generic resource budget and applies it to delivered quantities. Exact historical model-capacity consistency remains a separate issue below. |

Existing normalized damage, weather intensity, quaternion, velocity, sound, aircraft, event and scene-count limits remain. Explicit nulls or arrays are rejected where an optional object is expected; absence of a legacy optional property remains supported. Dataset and route identifiers are bounded to 128 characters, preserving the recorder's reserved envelope budget.

## Verification

The final scoped run passes **188 tests in seven source test files**, including 68 tests in the new independent audit file. Type checking and scoped ESLint pass. Commands and hashes are in `evidence/replay-numeric/audit.json`; raw reports remain alongside it. The first 143-test repaired run is retained separately, followed by the boundary and retention regressions.

The tests exercise the production importer, recorder, sampler, gzip encoder/decoder, vehicle reconstruction, solar calculation and weather geometry generator. The retained 21,712-byte actual Chromium export from `2f320d420bc54082a3c97550dc8313642983c01e` decodes unchanged with all 52 original frames. Its compressed SHA-256 is `77af7eb5016bc49ed0914ea965abf4cf85c8478338c21899efb9b122ce0bbfc6`.

The numerical boundary fixture samples both ends and intermediate points of the supported elapsed/UTC/coordinate/angular domains. All sampled fields, vehicle presentation, solar outputs and all 1,700 weather vertices are finite. Other tests cover all sixteen supported car/NPC definitions, omitted legacy fields, just-outside-domain rejections, fast full-turn wheel motion, angle wrapping, identity eviction/clear, invalid explicit nulls, byte/entity/frame budgets, nesting and forbidden keys. Existing controller tests continue to check authoritative snapshot preservation and asynchronous import cancellation.

Weather vertices were inspected through the actual Babylon `WeatherVisual` code under `NullEngine`. This is a geometry execution proxy, not a rasterized browser screenshot or hardware benchmark. A new production browser run and complete integration verification are still required on the frozen combined candidate. The earlier actual Chromium export provides compatibility input; it does not certify the new candidate's rendering or performance.

## Remaining issue and continuation

**REPLAY-MODEL-ENERGY-001, P2, OPEN:** v1 presentation telemetry has generic bounded fuel/energy quantities rather than a versioned historical vehicle catalogue. The current synthetic presentation tests also contain cross-model resource values. A future schema/migration should distinguish historical model capacities and physically inconsistent resource telemetry, preserve genuine older recordings, and use model-consistent fixtures. This increment rejects unknown models and unsafe numbers but does not reinterpret recorded litres or kWh according to today's car catalogue.

The broader G31 scene-completeness, actual interface, camera, storage-recovery, browser rendering and national-world acceptance criteria remain open. No requirement state was promoted by this audit. The lead owns final integration, full verification, production browser evidence and Git refs; this agent hands back source, evidence and a confirmed immutable-blob manifest.
