# Development status

**PRE-RELEASE — implementation in progress. No release gate is certified.**

Baseline: `9035e0a74a4df889b7c7cb55e21af67fff559926`, main, 7 December 2026.
All root instructions and all 26 files under `docs/prompt-pack` read in full before implementation.
Starting repository contains specifications only, with no source, assets, package lock or tests.

## Active work ownership

| Track | Scope | Owner | Gates |
|---|---|---|---|
| Integration | Browser shell, rendering, UI, audio, production build, reviews | lead | G01, G08, G15–G23, G31–G32 |
| Geography | Lawful source acquisition, metre transforms, route graph, manifests, road samples | GIS worker | G02–G04, G19, G22, G24 |
| Vehicles | Physics, energy, tuning, damage, calibration, roster | simulation worker | G05–G08, G27–G28 |
| Campaign | Opponents, clock, story, pursuit, checkpoints, save/replay state | campaign worker | G09–G14, G25–G26, G30–G31 |

## Environment

Linux; Node 24.22.3; Python 3.12.16; Git 2.56.1. 9 logical CPUs reported, 9.7 GiB memory, approximately 17 GiB disk available at baseline. These are container resources, not evidence for desktop GPU performance. GitHub connector confirms repository push permission. No external deployment or spending authorized or performed.

## Implemented development content

The repository now contains an actual TypeScript/Babylon/Rapier browser application with source-backed Horseshoe Bay road and terrain packages, ten original vehicle definitions, force-based chassis/wheel simulation, a deterministic persistent 16-racer campaign model, fictional pursuit/director/story state, fuel/EV/boost/service systems, local integrity-checked saves, garage/settings/HUD, original audio synthesis, replay/photo and a static Cloudflare distribution. The drivable data remains 7,913.866 metres; national graph processing is separate, and no diagnostic national candidate is represented as finished terrain/town/collision coverage.

Local type/lint/unit/build and static budget checks have run; see `RELEASE-EVIDENCE.md`. Actual browser launch and remote-localhost access were blocked in this environment. Production-preview CI is being added on a free standard public-repository runner. No interactive, audiovisual, full-route or hardware acceptance is inferred from unit tests.

## Next integration

Complete authoritative near/far actor lifecycle integration, execute production-browser tests, inspect actual rendered output and repair every observed defect. Continue verified national source geometry/elevation/structure/town packaging. Expand atomic traceability and all mandatory audits, then perform clean-candidate full-suite and hardware validation. Preserve full route and finished visual acceptance as independent open gates. No external deployment or billing has been activated.
