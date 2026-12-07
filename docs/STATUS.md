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

## Next integration

Pin dependencies, implement typed shared contracts, acquire real geographic input, build and exercise the actual production browser bundle. Continue all dependency-ready work. Preserve full route and visual acceptance as open until demonstrated.
