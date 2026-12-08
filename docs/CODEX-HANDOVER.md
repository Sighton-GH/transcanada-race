# Recovery handover

This is a development branch, not a release candidate. Start with `AGENTS.md`, the complete v3 prompt pack, `STATUS.md`, `KNOWN-ISSUES.md` and `AUDIT-EVIDENCE-PROTOCOL.md` before editing. Use `ACTIVE-WORK.md` for file ownership and `DEVELOPMENT-LOG.md` for executed checkpoints.

## Resume the world compiler and two-tile pilot

`1c362c2` updates the opt-in pilot to mesh schema 2. Regenerate old pilot
assets before running the current browser check. Both tiles convert into
the excerpt frame before the shared render/collision install. No live
tangent-frame rotation or new paved road is present. The
[latest results](../evidence/recovery-20261207/tile-frames-1c362c2.json)
separate the initial GTX startup timeout from the successful unchanged retry.
The local exact artifacts and reports remain in
`artifacts/temp/recovery/tile-frame-gate-1c362c2/`. Leave `main` at `89df3ec`
until the startup reliability comparison is resolved.

For the first unbuilt crossing, the [BC bridge inventory](../evidence/recovery-20261207/cypress-bowl-bmis-02558.json)
confirms the split between upper Cypress Bowl Road and lower Highway 1.
The [2025 LidarBC cloud check](../assets/geodata/cypress-bowl-lidar-2025.json)
found no low returns inside the sampled centreline band beneath the deck.
It also found an approximately 0.97 m mismatch between the existing
reconstruction and the surrounding ground returns at the excerpt end.
Commit `21876c6` pins both blockers; the [exact checks](../evidence/recovery-20261207/cypress-height-worklist-21876c6.json)
are archived. The raw cloud and projected window are in
`artifacts/temp/recovery/cypress-lidar-159711.laz` and
`artifacts/temp/recovery/cypress-lidar-159711-window.npy`. Do not repeat
the cloud scan just to get the same statistics.

The [carriageway report](../evidence/recovery-20261207/cypress-approach.json)
selects the visible eastbound source section ending at 8,256.803 m.
The [Cypress join audit](../evidence/recovery-20261207/cypress-join-audit.json)
uses the adjacent west cloud to compare the fit with the original
raster and the packaged profile across a longer overlap. Start with
its station pairs, not another scan. A new transition belongs inside
the observed overlap, west of the old profile's divergence. Establish
carriageway edges and shoulder heights independently; no section near
the crossing is ready for production. Get a licensed, georeferenced
lower-road and structure profile before extending through the covered
span. Keep the 250 ms safety cutoff unchanged in any browser retest.

For the GTX startup timeout, start with the
[instrumented `3494cbc` failure](../evidence/recovery-20261207/pilot-startup-3494cbc.json).
The last mark is `warmup:first-draw`, after both surfaces finished
installing. Babylon did not report the scene ready. If removing the
superseded legacy visuals does not fix it, capture which drawable or
pending resource keeps `scene.isReady(true)` false. Do not skip this
check or accept an unsignaled fence. Port 4198 is not the tested build.

The [opening-bend checkpoint](../evidence/recovery-20261207/chainage-and-stall-context.json)
preserves the two failed clean runs and the passing instrumented retests.
The [two-core result](../evidence/recovery-20261207/stall-context-two-core.json)
records the firing check (`raf-presentation-age`), duration, and renderer
state. Separate actual first-step physics cost from other work or thread
descheduling with a targeted CPU profile; do not optimize solely from an
in-flight fence. The local pass does not establish hosted timing or
hardware reliability.

The first-release target is Horseshoe Bay to Calgary via the Trans-Canada,
ending with fictional aircraft boarding. Keep the Ottawa-v2 national source
and the mandatory release gates. `main` advanced to `89df3ec` after the
production and cockpit checks passed on GTX 745 and SwiftShader. Keep
the earlier failed SwiftShader reports at
`artifacts/temp/recovery/renderer-7ec16fe/`.
The [hosted result](https://github.com/Sighton-GH/transcanada-race/actions/runs/48027852442)
on that commit is red: SwiftShader paused both initial drives, before any
rival release or restore. The checksums and exact build identities are in
the retest record. Compare frame and render work on the unchanged Minimum
preset against those traces; do not change the stall threshold, readiness
or movement checks. Keep the next renderer change off `main` until verified.

Use the [two-core reproduction](../evidence/recovery-20261207/swiftshader-two-core.json)
to continue TCR-016/TCR-020. The exact local build is still under
`artifacts/temp/recovery/cockpit-89df3ec/dist`. The paused race's long timer
task spent sampled time in Rapier. Record individual Rapier steps and
browser CPU scheduling against the long callback before changing live
collision. Do not reapply either failed trial from the saved patches.

Run the [offline compiler](../tools/geodata/README.md#compile-world-inputs-offline)
from the repository root. `artifacts/temp/recovery/compiled-world-v4/`
holds 234 Ottawa-v2 worklists, 21 full municipal topology archives and two
opening meshes totaling 7,913.866 m. The repeat run reused all these outputs.
No new road is counted as verified or continuously playable by the compiler.

The [first unbuilt seam record](../evidence/recovery-20261207/opening-seam-elevation.json)
binds the 7,750–9,850 m native elevation window and the Cypress Bowl Road
bridge near chainage 8,267.8 m. `structure-crossings-build-b/national/manifest.json`
under `artifacts/temp/recovery/` lists the 21 municipal snapshots the compiler
checked; its worklists now flag 87 contacts. Use the exact alignments, compare
the cut-off in one consistent vertical datum, and resolve both lower-road
and deck heights before building a tile through the crossing. Do not infer
clearance from the 8.57 m DSM-minus-DTM difference.

To add the Calgary source candidate, follow the [offline Calgary
instructions](../tools/geodata/README.md#include-calgary-in-the-offline-build-g02-g03-g19-g22-g24).
The verified local GeoPackage is `artifacts/temp/recovery/NRN_AB_17_0_GPKG_en.gpkg`.
Development commit `0ac638d` writes the highway worklist windows, a landside airport approach
candidate, the whole-city road and endpoint archive, and scheduled checkpoint
locations. Next, resolve source-backed road elevations and junctions for the
first section beyond the opening; do not treat candidate heights as verified
or substitute terrain for asphalt. Then extend the same collision/render
loader and verify an actual frame rotation before publishing any new road.
The final repeat run and hashes are in
[Calgary source evidence](../evidence/recovery-20261207/calgary-source-0ac638d.json).

Run the [two-tile Chromium script](../tools/geodata/README.md#run-the-two-tile-browser-check)
one renderer at a time. It builds the opt-in game and serves the generated
gzip payloads as `.bin` so the app can validate and decompress the original
bytes. Do not copy worklists, municipal archives or unverified national
tiles into `public/` or the default `dist/`. The
[evidence record](../evidence/recovery-20261207/world-pilot-retest.json)
identifies the earlier failures and the successful bounded restore runs.
Both renderers crossed the seam and resumed on tile 2.

The GTX profile found substantial actor construction in a live frame
after reload. The fix retains prepared rigs across the promotion gap
without changing collision, the GPU fence or the 250 ms safety pause.
Extend the browser drive through more generated collider meshes and test
a national tangent-frame rotation. The pilot only shifts the origin
within one tangent frame. Keep generated, collision-verified and
continuously playable distances separate.

## Resume after the hardware repair

For the opening highway, use the [BC inventory acquisition notes](../tools/geodata/README.md#horseshoe-bay-lane-and-carriageway-records-g02-g24).
These source records are licensed for redistribution and stored offline;
there is no Google Maps dependency, API key or usage fee. Cross-check the
federal centreline against **both** provincial carriageways before assigning
lane directions. Keep unresolved ferry approaches and ramps explicit.

The owner authorized merging reviewed increments directly to `main`. The first
fast-forward is `0e915cd`, also on `dev/national-recovery-2026-12-07`.
Use the [combined verification record](../evidence/recovery-20261207/checkpoint-0e915cd.json)
for the 614-test run and all four hardware scenarios, including race save and
reload. Do not regenerate those results on a different build. Active follow-ups
are menu framing, cockpit mirrors, coastal tree silhouettes and guarded
collision-lease validation; inspect actual worktree and process state on resume.
Do not merge unreviewed specialist drafts or count this checkpoint as a release.

Use `a64ea4f` or a later reviewed descendant on the development branch. The
28 streaming lifecycle tests at `704dfa8` cover batch staging, rollback,
async cleanup and abort-listener reentrancy with synthetic packages. The
[physical browser retest](../evidence/recovery-20261207/after-a64ea4f.json) on
`a64ea4f` passed all three scenarios for the 7,913.866 m excerpt. The
[offline overlay audit](../evidence/recovery-20261207/refined-overlay-audit.json)
does not change playable coverage. For production integration, first resolve
the missing and unverified profiles and prove the shared rendered/physical
road surface; do not substitute the proposals for the verified height column.

## Before the hardware repair

- Canonical integration baseline: `origin/main` `60276d9e94c20171887eed03acaee4bd05c6d84e`. [CI run 47970559291](https://github.com/Sighton-GH/transcanada-race/actions/runs/47970559291) passed 506 implementation tests and all three Chromium SwiftShader cases for that exact main. Treat this as software-rendered CI evidence for main only.
- National recovery: `dev/national-recovery-2026-12-07` restored excluded source at `52b9049` while preserving historical failing evidence. At `fc8ec04`, 67 integration tests in 8 files passed across geodesy, loader/provenance, wiper and whole-source-walk scope. This is not a full-suite pass and not national promotion.
- Physical-GPU browser result: clean `8451d116b494670380fac331b9bc42816340a442`, build `56c904d446f119caa49c874b7aaaca36bc188cef65886f60336408679d1419f5`, timed out before readiness in all three standard cases on headed, sandboxed GTX 745 Chromium 143. A separate instrumented reproduction measured 159 draw calls and then observed a 10 s unsignaled warmup fence. One separate instrumented run reached the menu, where visual review found a visibly false interior white divider at the two-lane 9.2 m spawn. TCR-021 is open in [the issue register](issues.json) with [before evidence](../evidence/recovery-20261207/before.json); no final cause is certified.
- Runtime validation: the matching Node 24.22.3 runtime path is `/home/bryan/.npm/_npx/3d6123f67c8f9b45/node_modules/node-linux-x64/bin`; `npm ci` preserved the lockfile. Headed GTX acceleration was real but is not performance acceptance.
- Current limits: playable coverage is 7,913.866 m; zero release gates are certified and all 448 atomic obligations remain open. No full-suite, driving, release or deployment success is claimed for the new development increment. Do not treat older notes below as current status unless they are tied to the exact commit and evidence they cite.

## Resume from Git, not from the old workspace

- On 7 December 2026 the canonical remote `main` was `60276d9e94c20171887eed03acaee4bd05c6d84e`. The public repository had no GitHub issues; `docs/issues.json` is the defect register.
- `264a1fc2613abb5162d1093930321ed60b2fb694` is the second parent of main. Its national coordinator was **not** in the resulting main tree. Merging that ancestor again will not recover it.
- `dev/national-recovery-2026-12-07` starts from remote main. Commit `52b9049` restores just the national source, tests, documentation and historical reports, byte-for-byte from the recovery parent. **It also restores the defects.** Use the latest descendant, not this reference, when resuming.
- Fetch, compare `git log --graph --oneline --all`, inspect `git status` and `git worktree list`. Never reset user work. Temporary specialist trees for this session live inside ignored `artifacts/temp/recovery/`; the dependency installation is shared. Check each tree for pending work before cleaning it.

## What actually runs

The public runtime manifest covers **7,913.866 m**, not the 5,844,195.535 m Ottawa-v2 candidate. The latter has 234 source packages but no verified national road-height/collision release. Do not point production at those packages or fill missing road elevations with terrain. The authentic bridge reconstruction and whole-municipality data remain offline assets.

[CI run 47970559291](https://github.com/Sighton-GH/transcanada-race/actions/runs/47970559291) on exact main `60276d9` passed 506 implementation tests in 46 files, the build/check steps and all three production Chromium cases. That supersedes the "needs its own browser run" note for main's replay/vegetation increment. It is a short SwiftShader functional check, not representative hardware evidence. It does not cover the recovered national source.

## Hardware and outstanding proof

Recovery host: Linux Mint 22.3, kernel 7.0.0-34-generic; Intel i7-6700, 4 cores/8 threads, 31 GiB RAM (23 GiB available at startup); NVIDIA GTX 745, 4096 MiB, driver 580.178.04. `DISPLAY=:0 glxinfo -B` reported direct NVIDIA rendering. The headed Chromium recovery run separately validated real GTX acceleration, but its timeouts are not performance acceptance. Project filesystem: 168 GiB, about 17 GiB free at startup; do not duplicate the national dataset or install dependencies per worker.

Baseline software inventory: system Node 22.23.3 is older than this project's required Node 24. Use the validated matching Node 24.22.3 runtime at `/home/bryan/.npm/_npx/3d6123f67c8f9b45/node_modules/node-linux-x64/bin`; the recovery `npm ci` preserved the lockfile. Python 3.12.3, npm 12.2.0, Git 2.43.0, GitHub CLI, FFmpeg, Xvfb and Playwright browser caches were present. No Blender, GDAL CLI, or image-generation CLI was identified on PATH. No credentials belong in project records.

All 44 decisions, 32 gates and 448 atomic criteria remain binding. No gate is certified. A physical-GPU context alone does not certify G16, a collision fixture does not certify G03, and neither can substitute for full-route production traversal, whole-town exploration, art/audio inspection, or the two-hour gameplay soak.
