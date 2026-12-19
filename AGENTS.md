# Persistent agent instructions for the repository

## Start here

- The canonical repository is `Sighton-GH/transcanada-race`, default branch `main`, public. Preserve the work on `main`: no destructive replacement, force-push or history rewrite.
- Before editing, read `docs/STATUS.md`, `docs/KNOWN-ISSUES.md`, `docs/ACTIVE-WORK.md` (who is working on which files), the current worktree, and the tests for the area you are changing.
- The specifications are in `docs/prompt-pack/`. Start with `docs/prompt-pack/README.md`, which gives the document order and what each numbered file covers, then read the numbered files your task touches. For every change, also read `00-MASTER-PROMPT.md`, `18-DECISIONS.md`, `21-SELF-AUDIT.md`, `22-COMPLIANCE.md`, `23-WORLD-VISUAL-ACCEPTANCE.md` and `24-OWNER-FINAL-DECISIONS.md`.
- Node 24 or newer (`package.json` `engines`).

## Which decisions win

When documents disagree, follow this order:

1. `docs/DECISIONS.md`: the owner's latest instructions. They supersede the prompt pack where they say so, for example the 9 December 2026 decision that the first public build runs Horseshoe Bay to Hope.
2. `docs/prompt-pack/24-OWNER-FINAL-DECISIONS.md` and the decision register `docs/prompt-pack/18-DECISIONS.md` (D01–D44, G01–G32). Where an earlier provisional default conflicts with document 24, document 24 prevails. `18-DECISIONS.md` marks which values are locked owner requirements and which are provisional defaults the owner may change.
3. The other prompt-pack documents.

## Scope the owner has locked

- Protect the 1:1 route, the browser platform, Cloudflare Free, 16 racers, the real-time clock, the simulation and the checkpoints. Don't substitute a generic racing demo or a compressed route.
- D01–D44 and G01–G32 are owner requirements. "Optional" means the player can switch a working feature off, not that it may be left out: the soundtrack, regional story, replay/photo, tuning, mobile EV service and living scenery are all in scope. The old 2 km town limit is superseded. `docs/DECISIONS.md` sets what the first release does first.
- Keep the police, the airfield and the moving service fictional.
- Finished original approximations of cars are approved.

## Each change

- State the acceptance IDs it addresses, inspect the relevant code, keep the scope coherent, and add tests. Avoid unrelated refactors.
- Use source-backed geography and licensed assets only, and record their provenance. Label test proxies; a release has no placeholders.
- Preserve save compatibility, or document the migration.
- Check the change against documents 21–23 (self-audit, compliance, world visual acceptance). Report any mismatch and fix it before accepting the work.

## Before integrating

- Review the diff, run `npm run verify` (typecheck, lint, tests, build, budget and requirements audits) and smoke the relevant scenes. Run the full release suite for shared changes or a release candidate.
- Record the exact commit or build and the evidence you observed. Update `docs/STATUS.md` and `docs/KNOWN-ISSUES.md`, and don't claim completion you haven't observed.
- If you stop with work unfinished, write down the exact next step.

## Owner approval

The owner must approve, before you do it: reducing scope, spending money, using a paid service, activating billing, deploying externally, or a destructive repository action.

## Secrets

This repository is public. Keep secrets and restricted data out of it, and don't expose them elsewhere.
