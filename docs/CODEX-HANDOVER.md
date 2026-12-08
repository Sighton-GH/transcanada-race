# Recovery handover

This is a development branch, not a release candidate. Start with `AGENTS.md`, the complete v3 prompt pack, `STATUS.md`, `KNOWN-ISSUES.md` and `AUDIT-EVIDENCE-PROTOCOL.md` before editing. Use `ACTIVE-WORK.md` for file ownership and `DEVELOPMENT-LOG.md` for executed checkpoints.

## Resume the world compiler and two-tile pilot

The first-release target is Horseshoe Bay to Calgary via the Trans-Canada,
ending with fictional aircraft boarding. Keep the Ottawa-v2 national source
and old release gates. `main` is `0e915cd`; `7ec16fe` is the reviewed renderer
checkpoint on `dev/national-recovery-2026-12-07`. The GTX 745 standard and
cockpit runs passed there. SwiftShader still failed the two driving flows;
retain the full reports, build manifest, and traces under
`artifacts/temp/recovery/renderer-7ec16fe/`.

The new offline compiler runs from the root; see the [command](../tools/geodata/README.md#compile-world-inputs-offline).
The output is under `artifacts/temp/recovery/compiled-world-v2/` and includes
234 Ottawa-v2 worklists, 21 whole municipal-polygon source road collections,
and two meshes totaling 7,913.866 m of generated opening geometry. On the
second run the 234 worklists and preview meshes hit the cache. No new
collision-verified or continuously playable distance is recorded by that
command.

The browser pilot must build with `VITE_TCR_ENABLE_WORLD_PILOT=1`, use
`?diagnostics&stream-pilot`, and load only the separately generated pilot
manifest and two gzip assets. Do not copy the national worklists or any
unverified national tiles into the deploy directory. Check `ACTIVE-WORK.md`
and the worktree statuses for the loader, render and topology diffs. First run
the targeted serial Chromium pilot on the GTX 745, then software. If there is
a failure, preserve it. A crossing proves only the traversed span and the
pilot's floating-origin translation in the original tangent frame, not a full
national tangent-frame rotation.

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
