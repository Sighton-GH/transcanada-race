# Recovery handover

This is a development branch, not a release candidate. Start with `AGENTS.md`, the complete v3 prompt pack, `STATUS.md`, `KNOWN-ISSUES.md` and `AUDIT-EVIDENCE-PROTOCOL.md` before editing. Use `ACTIVE-WORK.md` for file ownership and `DEVELOPMENT-LOG.md` for executed checkpoints.

## Resume from Git, not from the old workspace

- On 7 December 2026 the canonical remote `main` was `60276d9e94c20171887eed03acaee4bd05c6d84e`. The public repository had no GitHub issues; `docs/issues.json` is the defect register.
- `264a1fc2613abb5162d1093930321ed60b2fb694` is the second parent of main. Its national coordinator was **not** in the resulting main tree. Merging that ancestor again will not recover it.
- `dev/national-recovery-2026-12-07` starts from remote main. Commit `52b9049` restores just the national source, tests, documentation and historical reports, byte-for-byte from the recovery parent. **It also restores the defects.** Use the latest descendant, not this reference, when resuming.
- Fetch, compare `git log --graph --oneline --all`, inspect `git status` and `git worktree list`. Never reset user work. Temporary specialist trees for this session live inside ignored `artifacts/temp/recovery/`; the dependency installation is shared. Check each tree for pending work before cleaning it.

## What actually runs

The public runtime manifest covers **7,913.866 m**, not the 5,844,195.535 m Ottawa-v2 candidate. The latter has 234 source packages but no verified national road-height/collision release. Do not point production at those packages or fill missing road elevations with terrain. The authentic bridge reconstruction and whole-municipality data remain offline assets.

[CI run 47970559291](https://github.com/Sighton-GH/transcanada-race/actions/runs/47970559291) on exact main `60276d9` passed 506 implementation tests in 46 files, the build/check steps and all three production Chromium cases. That supersedes the "needs its own browser run" note for main's replay/vegetation increment. It is a short SwiftShader functional check, not representative hardware evidence. It does not cover the recovered national source.

## Hardware and outstanding proof

Recovery host: Linux Mint 22.3, kernel 7.0.0-34-generic; Intel i7-6700, 4 cores/8 threads, 31 GiB RAM (23 GiB available at startup); NVIDIA GTX 745, 4096 MiB, driver 580.178.04. `DISPLAY=:0 glxinfo -B` reported direct NVIDIA rendering. Browser acceleration is a separate check. Project filesystem: 168 GiB, about 17 GiB free at startup; do not duplicate the national dataset or install dependencies per worker.

System Node 22.23.3 is older than this project's required Node 24; use the pinned CI version 24.22.3. Python 3.12.3, npm 12.2.0, Git 2.43.0, GitHub CLI, FFmpeg, Xvfb and Playwright browser caches are present. No Blender, GDAL CLI, or image-generation CLI was identified on PATH. No credentials belong in project records.

All 44 decisions, 32 gates and 448 atomic criteria remain binding. No gate is certified. A physical-GPU context alone does not certify G16, a collision fixture does not certify G03, and neither can substitute for full-route production traversal, whole-town exploration, art/audio inspection, or the two-hour gameplay soak.
