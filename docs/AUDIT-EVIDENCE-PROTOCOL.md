# Exact candidate and evidence preservation protocol

## Two commits with different roles

The release candidate is a clean, immutable **code commit C**. A later **evidence commit E** preserves the reports about C. E is never relabeled as the tested code. The release command reports both identities. This removes the impossible demand to commit a document containing its own future commit hash.

The game and its distribution artifact must still be exactly the tested candidate. The register binds C's full SHA, Git tree SHA, package-lock SHA-256 and built asset-list SHA-256. Each accepted atomic proof binds the same C and build hash, a clean test worktree, command/reproduction, expected and observed result, environment, reviewer, execution time and content-hashed artifacts. Browser, visual, motion, audio, performance and hosting proof must include actual inspection details.

No candidate is frozen in the present register. Every complete requirement remains open. The current dirty-worktree audit and a514370 CI results are development evidence, not acceptance of later code.

## Candidate preparation

1. Finish the coherent implementation and fixes. Preserve all canonical prompt documents, the full scope, individual requirements and original defect reproductions. Record state changes explicitly in `transitions`; do not silently convert a prior PASS into an unverified claim.
2. Commit all code, tests, build configuration, world/source assets, licenses and the complete acceptance contract. A new candidate must contain the final requirement decomposition and executable validator. It must not rely on uncommitted files. A change to the validator, tests, source or assets creates a new C.
3. Check out C in a separate clean worktree. Run the exact pinned install, type/lint/unit/integration checks, production build and budget audit. Capture the source/tree/lockfile identities, resulting `dist/build-manifest.json`, and every command's actual exit status. A failed command stays failed.
4. Run the remaining mandatory production-browser, streamed full-route, geographic collision, complete car calibration, human/visual/audio and declared-hardware benchmark/soak checks against that exact artifact. Include the full input/scene/preset matrix and negative paths. A subset of one criterion or a synthetic fixture cannot certify an entire gate.
5. Preserve the artifact from C. Rebuilding from E changes its source metadata to E and is deliberately rejected as a different build. Use the preserved C artifact, or rebuild in the clean C worktree and copy the unchanged artifact for verification alongside E.

`dist/build-manifest.json` already contains the file list, byte sizes and SHA-256 values used to derive `buildHash`. Release validation recomputes the list hash, verifies every file's actual bytes, rejects missing/extra files and symlinks, and requires the manifest's clean `sourceSha` to equal C. A small development excerpt passing the byte budget says nothing about full-world acceptance.

## Preserving results in E

Populate `candidate` with `sourceSha`, `sourceTree`, `packageLockSha256` and `buildHash`. Keep `lastVerifiedSha` equal to C for every PASS. Add one or more `checks` for each atomic criterion's required evidence kinds. An actual visual check describes what was inspected and the defects found; the presence of an image or an automated screenshot command is not proof that it was reviewed.

When moving from one status to another, add a transition containing `criterionId`, `from`, `to`, `reason` and `recordedAt`. During final validation these transitions are compared with C's register. A criterion tied to a shared owner decision must agree with the corresponding gate clause. Parent status is derived from every child; it cannot be edited to PASS while any child is FAIL, BLOCKED or NOT RUN.

Only these exact paths may differ between C and E:

- `docs/requirements.json`
- `docs/REQUIREMENTS.md`
- `docs/issues.json`
- `docs/KNOWN-ISSUES.md`
- `docs/RELEASE-EVIDENCE.md`
- `docs/STATUS.md`
- `docs/AUDIT-2026-12-07.md`
- `docs/AUDIT-EVIDENCE-PROTOCOL.md`
- `evidence/release/checks.json`
- `evidence/release/build-manifest.json`
- `evidence/release/logs.txt`
- `evidence/release/media.zip`

There are no directory or wildcard exemptions. The fixed media archive can preserve multiple original screenshots, videos, audio recordings and a per-entry checksum/index without exempting an arbitrary source tree. Changing the allowlist changes executable policy and therefore requires a new C. Historical development evidence already committed before C can remain in its existing paths without being modified.

All proof files must exist, match their declared SHA-256 and be preserved as the same bytes in E. Untracked or ignored local files cannot stand in for committed final evidence. E must be clean, descend from C, and have no non-evidence difference from C. The frozen acceptance texts, verification plans, evidence kinds and complete criterion lists cannot change through evidence-only filenames. Neither can original issue severity, requirement scope, reproduction or expected behavior. Evidence files must remain outside the runtime/build dependency graph.

## Defects and waivers

An issue cannot disappear from the register or be closed by an unrelated passing test. A closure must name executed passing checks whose `resolvedIssueIds` include that exact issue; the check must be bound to C and the same build. Preserve before/after reproduction and failure details.

A boolean or arbitrary truthy `ownerWaiver` is rejected. A permitted waiver is a specific object identifying the issue, exact owner authorization text, authorizer/date, and content-hashed authorization evidence. It must explicitly be non-material and leave every locked requirement unaffected. P0/P1 issues cannot use this exception. All mandatory criteria still need their actual proofs. **There is no owner waiver in this session.** The validator cannot authenticate human consent from invented fields; the independent review must verify the real authorization evidence.

## Commands and interpretation

`npm run audit:requirements` validates the register structure, frozen bindings when present, file mappings and evidence integrity. Its PASS is explicitly limited to the register. It is not a game release verdict.

`npm run release:check` additionally rejects every open mandatory parent/atomic criterion, unresolved unwaived defect, dirty E checkout, incorrect C artifact or absent committed proof. It must exit nonzero for the current project. It has no deployment or billing action.

The adversarial policy fixtures in `tests/requirements-audit.test.ts` intentionally create a hypothetical all-PASS register to test validation. They are not evidence that the game passes anything. Deliberately broken fixtures cover missing/partial obligations, stale evidence, code drift, improper waivers/closure, altered acceptance text, content tampering, unmanifested files and symlinks.

## If code changes after review

Do not add the changed path to the evidence exception list. Record a new candidate C, reopen affected criteria, and rerun the affected checks plus every required shared-system/release regression. Preserve historical failures with their original commit/build. State the precise unverified remainder. Deployment can remain pending explicit authorization; no paid fallback or smaller world is authorized by this protocol.
