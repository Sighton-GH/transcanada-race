# Development status

**PRE-RELEASE — implementation in progress. No release gate is certified.**

Execution interruption recovery: two automated workspace maintenance events removed the local checkout. Core physics, detailed original car geometry, replay presentation and finish controls have been reconstructed, freshly tested and committed. Historical missing raw artifacts are not fabricated. The latest completed production-browser run is `7264482ddae647bf45b125981513420e7f1e301a`: 434 unit tests and all 3 browser cases passed. The actual 40 km/h limiter departure stayed on the road, stopped safely, exercised pause/photo/replay, exported and imported a 52-frame compressed replay, saved, reloaded the browser and continued the saved drive. All replay controls passed viewport checks. The browser decoded a real 864×540 PNG with 1,950 distinct sampled colors. The retained compressed recording is 32,585 bytes versus 186,209 expanded. No page error or safety pause was reported. Raw evidence is under `evidence/ci-7264482/`. These short software-rendered checks cover the current 7.9 km development section; software-renderer speed, actual artwork and national coverage remain unacceptable for release.

The next frozen replay/vegetation integration passed 506 tests in 46 files, typecheck, lint, build, static budget and register-integrity checks. It bounds replay numeric domains after reproducing NaN/Infinity playback, restores import of the recorder's legitimate full 1,800-frame/16-car output, and spends the vegetation budget near the player. `REPLAY-NUMERIC-AUDIT.md` and `VEGETATION-SELECTION.md` record evidence and limits. These changes still need their own clean production-browser run.

National full-frame coordinate/streaming code is preserved separately in development checkpoint `264a1fc2613abb5162d1093930321ed60b2fb694`. Its initial combined 530-test integration passed, but the independent audit subsequently reproduced 13 numeric, lifecycle and rollback failures. That national increment is excluded from this main-branch code integration while repaired; the original failures and source snapshots are retained. Actual national road/structure geometry, complete municipal scenery and functional car equipment continue separately.

`TOWN-BUILDINGS.md` records the complete West Vancouver municipal source acquisition: 14,714 original building footprints with recorded height/elevation metadata. An independent full-row-group scan inspected 239,487 records and found zero missing, extra or changed selected records. Most carry the source's Poor classification; height extrema, terrain alignment, exteriors, full public streets and actual town exploration remain unresolved. No source data inventory is represented as a finished town.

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

Actual physical rival, civilian and fictional police bodies now share the vehicle coordinator; the continuously simulated helicopter has an original visual rig and recorded replay state. The audio increment adds bounded spatial actor voices, real obstruction queries, source-specific controls and replay/lifecycle isolation. Its 114 focused tests pass; audible quality still needs native-browser recording and listening review.

Local type/lint/unit/build and static budget checks have run; see `RELEASE-EVIDENCE.md`. A standard free public-repository runner has now executed real Chromium against the production preview. At source `67ff4265085e81c3987c28d7c2c11e4c8f523c4b`, all 256 unit tests and build checks pass; the bootstrap browser scenario passes, but the driving scenario fails before movement after a rendering stall. Its actual screenshots show repaired outward car/road faces, unfinished art and conspicuous surface striping. Exact reports, screenshots and logs are retained under `evidence/ci-67ff426`. This SwiftShader software renderer run does not establish representative desktop GPU performance. Local browser launch and remote-localhost access remain blocked.

The separate Ottawa-v2 national candidate preserves a 5,844,195.535-metre source path and real chapter anchors; source/profile, Manitoba whole-municipality road extracts, 1 m/2 m structure observations and 234 candidate packages are recorded in `assets/geodata/geography-increment-ottawa-v2-file-manifest.json`. A separately derived LiDAR bridge candidate preserves both approach endpoints and measures 12,954.077594 metres. Its independent audit and negative earlier evidence are retained. These are offline candidates, not promoted national runtime coverage. Road surfaces, remaining structures, town scenery, streaming integration and geographic acceptance remain incomplete.

## Next integration

Continue actual production-browser execution for campaign, car equipment, expanded world content and every changed shared system. Continue profiling completed rendering costs and repairing surface artifacts; the prior clock-stall fix is verified but rendering performance is not accepted. Continue source-backed national geometry/structure/town packaging and integrate only data that passes its explicit readiness checks. Complete reference-specific vehicle calibration protocols, remaining audio and gameplay systems, finished original art and all mandatory audits. Full-route, audiovisual and representative hardware acceptance remain open. No external deployment or billing has been activated.
