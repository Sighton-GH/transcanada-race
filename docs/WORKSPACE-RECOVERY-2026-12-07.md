# Execution interruption and recovery record

**Pre-release. No requirement or gate is waived or certified.** This record distinguishes preserved GitHub state from reconstruction after an actual execution failure. It is not a release handoff or a declaration that development is complete.

## Confirmed preservation boundary

On 7 December 2026 the execution environment disconnected during the next GitHub blob upload. `exec_command` returned `409 environment_offline`; code-mode reported that its runtime, stores and running cells were replaced. After reconnection the original working directory no longer existed. The old scratch cleanup directory contained no repository or recoverable source. A fresh clone of the canonical repository was therefore made at the same path, followed by locked `npm ci`.

The last confirmed remote main was `0245976730c7755139833f3c8ab524a0f2a804f0`, tree `d712ae6185df268c85f2eccd432762c5ba5db03e`. It preserves all earlier published game/geodata/audio/material work, including the Ottawa-v2 source candidate and bridge audits. The interrupted local commit `8b4697f1c5edf7ce34c1bcef2aff331be77e00b2`, tree `7c132131ed3f24f77c2ea79a15f850541b8ee701`, had 39 changed files and was not confirmed on GitHub. Some unreferenced blob writes may have completed, but no branch update occurred. The local verification process later reported exit code 0, but its source/log/build files were gone; it is not being accepted as complete candidate evidence.

## Recovery inventory

| Work | Confirmed surviving evidence | Recovery action and limitation |
| --- | --- | --- |
| Camera/audio startup and rendering completion fixes | Exact patches and tests retained in conversation | Reapply on `0245976`, then rerun type/lint/tests/build and actual browser. |
| C6 actual browser report and screenshots | GitHub Actions run `47926258473`, job `147002545446` | Re-fetch bounded logs, verify payload sizes/hashes and preserve with distinct test attachments. No invented screenshot or timing. |
| Replay presentation isolation and garage finish controls | Source design and several exact patches/tests retained | Restore detached recorded cosmetics/damage/service/instruments, backward-compatible validation and controller tests; new verification is required. |
| Reference dossiers, drivetrain, suspension and high-speed calibration | Vehicle worker retains core patches/test definitions; published older files remain in GitHub | Restore source, reacquire factual primary-source data and regenerate benchmarks. Lost original dossier bytes/hashes must not be asserted. |
| Rolling-force and contact-plane independent corrections | Independent worker retains exact correction/test logic and observed historical measurements | Reproduce defects on recovered baseline, apply corrections, regenerate raw reports/hash manifest and rerun actual Rapier/road checks. Prior 120 passing tests are historical observations only until rerun. |
| Refined original car models | Artist retains implementation context; no model increment was published | Recover authored meshes and tests, then inspect actual new renders. Missing Blender outputs cannot be called preserved. |
| Ontario whole-municipality extracts and additional structure observations | Summary and source method retained; C5 Ottawa-v2 sources are preserved | Reacquire new Ontario native pages, 60 municipality extracts and supplemented profiles. Preserve official source bytes and regenerate exact audit hashes. |
| National tangent-frame/streaming work | Not confirmed in any published candidate | Inspect existing repository interfaces and recover any worker handoff before proceeding. No national readiness or playable coverage is inferred. |

## Binding remaining scope

All 44 owner decisions and 32 gates remain binding, with 448 atomic criteria tracked in the existing register. Runtime coverage is still only 7,913.866 metres. The source-backed 5,844,195.535-metre Ottawa-v2 candidate is not complete playable terrain, towns, bridge/tunnel collision or a released national route. Complete geographic public-road access/structures, rotating local-frame streaming, finished ten-car/scene art, full-route campaign/finale, remaining audio/service/living-world systems, visual/browser/hardware/soak acceptance and all mandatory audits remain open. The prior known-issue register continues to apply.

Recovery uses the existing public repository and free standard CI. No paid resources, deployment, geography compression, altered clock/physics thresholds or changed acceptance criteria are authorized or introduced by this event. Root performs smaller, verified remote checkpoints during reconstruction.
