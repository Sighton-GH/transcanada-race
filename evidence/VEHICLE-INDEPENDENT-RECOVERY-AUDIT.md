# Independent vehicle recovery audit

> Historical stage: the later complete-contact correction and new results are recorded in [the complete wheel-reaction audit](VEHICLE-TOTAL-REACTION-AUDIT.md). This document preserves the earlier 116-check scope and its negative finding.

## Outcome and evidence boundary

The recovered passive-rolling and contact-basis corrections have **116 unique passing scoped checks across 13 files**, newly executed after the two scratch losses. Their source and raw evidence were preserved in recovery checkpoint `9a995914e83c0a0fd597ec9531479125095b72ac`. The tests ran against base HEAD `9ba3b53804befbb612e9f03bcc3d546afbd4acce` plus the recovered working-tree changes; exact source and artifact SHA-256 values are in [the machine-readable audit](vehicle-independent-recovery-audit.json). No release criterion or issue is closed.

A further inspection of the measured vectors found **VI-003, still open: the complete raycast-wheel force can exceed the surface friction circle because suspension support is applied along chassis up**. The already repaired tyre-only guarantee must not be presented as complete contact acceptance.

| Fresh execution | Passed / total | Scope |
|---|---:|---|
| Independent audit | 8 / 8 | Finite-difference suspension derivative, moving platform, contact basis, loaded axle boundaries, tiny-load accounting and overspeed |
| Vehicle core | 41 / 41 | Existing resource/force cases and recovered powertrain, handling, suspension and calibration harnesses |
| Production Rapier calibration | 2 / 2 | Actual body 0–300 km/h checks across ten cars and the disclosed rollout comparison |
| Road and actors | 65 / 65 | Packaged road/start, physical world, near agents and world actors |

Test names and paths were deduplicated across the four raw reports. Type checking, scoped lint and diff whitespace checks also passed. Four reference-integrity tests were outside this historical execution scope and are excluded: **120 is not the fresh test total**. The former 29-artifact manifest and unprinted hashes were lost; this report does not invent them.

## Fresh failure reproduction and repairs

An isolated copy of the recovered underlying drivetrain/suspension increment, with only this auditor’s rolling/work and tangent-basis corrections removed, produced **5 passes and 3 failures out of 8**. Its source copies, raw report and measurements are preserved alongside the passing run. This is a new counterfactual execution, not recovered historical raw data.

**VI-001 — passive resistance outside the tyre circle.** Aurora at ±30 m/s under hard braking produced a front-axle resultant of 2,784.575369 N against a 2,663.154931 N declared limit: 4.55927% excess. The correction includes rolling resistance in each axle’s requested resultant before clipping and computing its lateral budget. The final per-wheel sum now agrees with longitudinal telemetry, including sub-newton contact loads. Delivered constituent forces determine tractive work, regeneration and brake heating. Backward motion uses signed positive shaft work. No vehicle parameter or acceptance tolerance was retuned. The 16 measured axle combinations now have a maximum ratio of 1.

**VI-002 — nonorthogonal contact directions.** Projecting chassis forward and right independently caused force magnification. One actual Rapier force at 0.4 rad compound tilt was 16,697.082196 N against a 16,184 N declared tyre limit. The road tangent right direction is now `normal × normalized(projectedForward)`. This preserves handedness and the tyre-vector norm. The existing positive alignment cutoff also bounds the projected-forward length away from degeneracy. Across 15 measured contact vectors, the maximum norm discrepancy is 0.000255843 N. These checks explicitly remove the declared suspension vector and therefore have the limited scope stated above.

## Independently checked suspension and drivetrain behavior

For ray hit `P = M − L u`, compression rate is `[L n·(ω×u) − n·(vMount − vGroundAtHit)] / (n·u)`. The oracle independently moves and rotates the chassis mount and ground plane, intersects the ray at positive and negative time offsets, and differentiates that length. Its six measured cases have a maximum discrepancy of 2.02421e−9 m/s. The actual Rapier moving-platform fixture reports zero difference between its measured support force and the expected spring term when chassis and platform share vertical motion.

The loaded-axle boundary cases retain finite traction and zero force on unsupported wheels. Overspeed cases cover both travel directions for all 16 playable/NPC definitions, cut positive drive torque above redline and leave supplied motion untouched. These boundaries complement the existing handling/calibration checks; they do not establish every vehicle’s complete physical calibration.

All ten actual Rapier 0–300 runs retain four grounded wheels, zero impacts and no destruction. The largest lateral displacement is 1.11756e−5 m. Aurora’s actual one-foot-rollout times are 1.857814 s, 4.521275 s and 8.866283 s to 100/200/300 km/h. The scoped reference differences are +2.64167%, +2.29129% and −3.83641%; the unchanged provisional ±10% comparison is used only where the source timing convention is disclosed. It does not settle unknown tyre, atmospheric, driver-mass or factory-software differences.

The road fixture remains the **7,913.866 m development excerpt**, not Horseshoe Bay to PEI. All ten cars complete it without impacts/destruction. Aurora uses 317.85 simulated seconds and 5.932479 kWh, with 1.392480 m peak lane error, 0.471172 m minimum edge margin and three origin shifts preserving position/resources/elapsed time/contacts. This driver targets about 120 km/h and does not prove full-route, extreme-speed or visual acceptance.

## VI-003 — complete wheel reaction remains incorrect

The passing tyre-vector tests subtract chassis-up suspension support before measuring the tyre tangent vector. On a tilted chassis that support itself contains ground-tangent force. The freshly saved after-repair report shows Aurora at 0.6 rad compound tilt, lateral velocity −0.5 m/s and the front-right wheel with **21,594.2838 N total ground-tangent force**, **9,540.8796 N actual surface-normal force**, and μ = 1.4. Its physical surface-circle limit is 13,357.2314 N, a ratio of **1.61667**. This concerns the complete force supplied by the raycast wheel, separately from any chassis collision impulses solved by Rapier.

The next repair must keep spring/damper/anti-roll work consistent: compute axial generalized force, convert it into contact-normal reaction using the measured positive `n·u`, apply support along the normal, and use that same normal load in tyre limits. Virtual work and total-force tests are required. Relabeling the force or increasing tolerance would not resolve this defect.

## Reference rights and remaining release work

The inspected vehicle-reference-data subtree contains JSON/Markdown factual and development records, without redistributed manufacturer webpage, photograph or model copies. The ten-dossier reacquisition and its later integrity checks are documented separately; they are not counted in this historical 116-check stage. Manufacturer/agency road-car statements must retain their jurisdiction and model/year scope; a metadata flag is not a universal registration or compliance certificate.

This audit does not certify complete art, collisions/damage behavior, browser gameplay, hardware performance, the full Canadian route or any mandatory gate. TCR-010 remains open, and VI-003 requires a separate source/evidence increment.
