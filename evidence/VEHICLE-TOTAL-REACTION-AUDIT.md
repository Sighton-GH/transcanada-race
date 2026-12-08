# Complete wheel reaction and suspension-work audit

## Outcome

**VI-003 has a verified scoped repair.** The ten new complete-contact and virtual-work cases failed on the saved previous source and pass after the correction. The combined regression scope is **130 unique passing checks across 15 test files**: 63 core, 2 actual Rapier calibration and 65 road/world checks. The separate 18-case focused report is a subset, not an additional 18 tests. Type checking, scoped lint and diff checks pass. All mandatory release gates and TCR-010 remain open.

The machine-readable [audit and artifact manifest](vehicle-total-reaction-audit.json) records actual source hashes, the before/after results and limitations. These are newly executed results. Existing raw evidence is retained with its original hashes and explicit `before-contact-normal-fix` measurement copies. No lost hash or report has been invented.

## Defect and physical correction

The previous [tyre-only audit](VEHICLE-INDEPENDENT-RECOVERY-AUDIT.md) correctly bounded the clipped tyre vector, but the chassis-up suspension force added another tangential contribution. On the saved Aurora compound-tilt fixture, the front-right wheel supplied **21594.283797 N ground-tangent force** against **13357.231437 N** allowed by its actual surface-normal reaction and tyre coefficient. The ratio was **1.616673627**. This is the complete force supplied by the raycast wheel; separately solved chassis collision impulses are not included.

Let the ray hit be `P = M − L u`, with unit suspension-up vector `u`, unit surface normal `n`, and positive compression as ray length decreases. The independently checked intersection derivative is `Cdot = [L n·(ω×u) − n·(vMount − vGroundAtHit)] / (n·u)`. The body velocity at the hit is `vMount − L(ω×u)`. Therefore a support reaction `N n` at that hit does relative work `N n·(vHit − vGround) = −N(n·u) Cdot`. For an axial generalized spring/damper force `Fs`, choosing **`N = Fs / (n·u)`** makes this work equal `−Fs Cdot`, including chassis rotation and moving ground.

The code now computes the unilateral spring/damper response in axial units, transfers anti-roll force in those same units, and only then projects each wheel into its own contact-normal load. PhysicsWorld applies that support along the normalized contact normal. The longitudinal/lateral tyre circle and telemetry use that same normal load. The original positive-alignment cutoff remains; invalid or unsupported explicit alignments produce no support. Synthetic axis-aligned fixtures retain a default alignment of one.

This changes the actual force applied to Rapier. It does not rename an excessive force or increase a tolerance. The existing independent tangent-basis tests now subtract the physically changed normal support vector; their numerical tolerances are unchanged.

## Independent checks

The complete-contact fixture captures actual `RigidBody.addForceAtPoint` calls at nine compound chassis poses/velocities. It projects the **whole applied force** into the known surface-normal and tangential directions, without using the claimed normal telemetry as its friction-limit oracle. Fifteen measured contacts have a maximum ratio of **1**, within floating-point rounding. Near-cutoff supported contacts remain finite and bounded; the unsupported ray is rejected.

Six actual Rapier fixtures combine three pitch angles with static or vertically moving kinematic ground. A separate finite-difference ray-plane intersection yields compression rate, and the observed force at the hit yields work. Across twelve supported contact samples, the largest axial-force discrepancy is **0.000581189 N** and the largest work discrepancy is **0.000272569 W**, below the initially specified 0.02 N / 0.02 W precision bounds. A separate finite-difference gradient of spring plus anti-roll potential verifies that unequal contact-normal projections are applied after axial anti-roll transfer. Invalid/nonfinite alignments are also rejected.

## Broader regressions and numerical effect

No vehicle definition or acceptance-tolerance constant was retuned. **All ten pure-model calibration measurement objects are byte-for-value identical before and after this correction.** The actual chassis results change because the old suspension direction added artificial tangential force. All ten actual 0–300 km/h runs retain four wheel contacts, zero impacts and no destruction; the largest lateral displacement is 2.9815279e-05 m.

| Aurora actual one-foot-rollout measurement | Before | Corrected | Reference error after |
|---|---:|---:|---:|
| 0–100 km/h | 1.857814 s | 1.823388 s | +0.739646% |
| 0–200 km/h | 4.521275 s | 4.435370 s | +0.347746% |
| 0–300 km/h | 8.866283 s | 8.678387 s | -5.874331% |

The provisional ±10% comparison is unchanged and applies only to the disclosed timing convention; source tyre, driver-mass, atmosphere and software uncertainties remain. The actual-versus-pure Aurora timing differences are now -0.014949%, -0.058470% and -0.148810%, without a parameter fit.

All ten road traversals still complete with zero impacts/destruction. The fixture remains **7,913.866 m of packaged development road**, beginning at 8 m and stopping within 4 m of the excerpt end, at a target near 120 km/h. Aurora changes from 317.850000 to 317.766667 simulated seconds and from 5.932479 to 5.840874 kWh. Its corrected peak lane error is 1.393562 m and minimum edge margin is 0.473199 m. Three origin shifts preserve position, resources, elapsed time and contact flags.

## Acceptance limits

This establishes the specified force/work properties and regression outcomes on the exact saved source. It does not certify every suspension limit transition, collision, combined-slip calibration, renderer behavior, vehicle art, the full 1:1 Horseshoe Bay–PEI route, hardware performance or a mandatory release gate. The four newly recovered provenance-integrity tests are included in this 130-check scope; they were not part of the historical 116-check stage. Reference rights/source review remains separately documented.
