# Persistent agent instructions for the repository

## Start here

- The canonical repository is `Sighton-GH/transcanada-race`, default branch `main`, public. Preserve the work on `main`: no destructive replacement, force-push or history rewrite.
- **`docs/HANDOVER.md` says where the work stands:** what is live, the branches, the open work in order, the owner's rules and how to release. The plans are in `docs/plans/`.
- Never add AI attribution to commits, pull requests, issues or files.
- Before editing, read the newest entries of `docs/STATUS.md` and `docs/KNOWN-ISSUES.md`, the current worktree, and the tests for the area you are changing. `docs/ACTIVE-WORK.md` keeps the commands and evidence of earlier work on the road to Hope. If someone else is working on the same files, agree who changes what first.
- The specifications are in `docs/prompt-pack/`. Start with `docs/prompt-pack/README.md`, which gives the document order and what each numbered file covers, then read the numbered files your task touches. For every change, also read `00-MASTER-PROMPT.md`, `18-DECISIONS.md`, `21-SELF-AUDIT.md`, `22-COMPLIANCE.md`, `23-WORLD-VISUAL-ACCEPTANCE.md` and `24-OWNER-FINAL-DECISIONS.md`.
- Node 24 or newer (`package.json` `engines`).

## Which decisions win

When documents disagree, follow this order:

1. The owner's latest instructions. `docs/DECISIONS.md` holds those up to 9 December 2026. Later ones are recorded in the dated entries of `docs/STATUS.md`, and the newest wins: since 22 December 2026 the race is one stage from Horseshoe Bay to Banff with a checkpoint every 10 km, in place of a first build that ends at Hope and checkpoints every 25 km, and it must also run on phones and tablets.
2. `docs/prompt-pack/24-OWNER-FINAL-DECISIONS.md` and the decision register `docs/prompt-pack/18-DECISIONS.md` (D01–D44). Where an earlier provisional default conflicts with document 24, document 24 prevails. `18-DECISIONS.md` marks which values are locked owner requirements and which are provisional defaults the owner may change.
3. The other prompt-pack documents.

## Scope the owner has locked

- Protect the 1:1 route, the browser platform, Cloudflare Free, 16 racers, the real-time clock, the simulation and the checkpoints. Don't substitute a generic racing demo or a compressed route.
- D01–D44 and the release gates G01–G32 (`15-ACCEPTANCE-CRITERIA.md` and document 24) are owner requirements. "Optional" means the player can switch a working feature off, not that it may be left out: the soundtrack, regional story, replay/photo, tuning, mobile EV service and living scenery are all in scope. The old 2 km town limit is superseded.
- Keep the police, the airfield and the moving service fictional.
- Finished original approximations of cars are approved.

## Each change

- State the acceptance IDs it addresses, inspect the relevant code, keep the scope coherent, and add tests. Avoid unrelated refactors.
- Use source-backed geography and licensed assets only, and record their provenance. Label test proxies; a release has no placeholders.
- Preserve save compatibility, or document the migration.
- Check the change against documents 21–23 (self-audit, compliance, world visual acceptance). Report any mismatch and fix it before accepting the work.

## Before integrating

- Review the diff, run `npm run verify` (typecheck, lint, tests, build, budget and requirements audits) and smoke the relevant scenes with the browser tests (`npx playwright test --project=chromium`). Run the full release suite for shared changes or a release candidate. `npm run release:check` fails by design while any requirement is open.
- Record the exact commit or build and the evidence you observed. Update `docs/STATUS.md` and `docs/KNOWN-ISSUES.md`, and don't claim completion you haven't observed.
- If you stop with work unfinished, write down the exact next step. Don't promise work after your session ends.

## Owner approval

The owner must approve, before you do it: reducing scope, spending money, using a paid service, activating billing, deploying externally, or a destructive repository action.

A push to `main` is a deployment: Cloudflare builds `main` and updates the live site. Get the owner's approval first.

## Secrets

This repository is public. Keep secrets and restricted data out of it, and don't expose them elsewhere.
