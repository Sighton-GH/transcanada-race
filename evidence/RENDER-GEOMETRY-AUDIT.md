# Independent render geometry audit

## Scope and result

The geometry suite in `tests/render-geometry.test.ts` passes **31 tests** against Babylon 9.38.1. It constructs the actual authored player and ordinary vehicle models with Babylon `NullEngine`, and constructs the actual packaged development road and terrain through the runtime geometry builders. This protects against the inside-out surface and misplaced-wheel defects observed in actual browser captures.

This is geometry evidence, **not a rendered-image, photorealism, performance, full-route or release acceptance pass**. The detailed instrument panel's two-dimensional drawing context is stubbed because NullEngine has no browser canvas; mesh construction, material state, vertex buffers, normals, hierarchy, transforms, batching and disposal use the real Babylon implementation. The runtime has additional material, lighting, texture, camera, streaming and gameplay behavior that these tests do not validate. Browser screenshots and interactive playtests remain necessary.

## Confirmed defects and repairs

### 1. Native terrain row orientation was assumed to match road strips

The road and shoulder source strips each contained 1,988 triangles with mathematically upward winding. The native terrain grid runs in the opposite row direction: **all 180,342 source terrain triangles were mathematically downward**. Unconditionally reversing all source indices for Babylon's left-handed renderer therefore made all terrain surfaces face downward. The minimum terrain vertex normal's vertical component was approximately `-0.9999999995`.

The repair in `src/render/mesh-geometry.ts` determines each heightfield face's orientation from the actual X/Z signed area. It changes only visual triangle order. The plain `visualIndices` reversal is retained for authored car bodies and the existing closed-surface construction path; those surfaces must not have every face forced toward the sky.

The regression checks both raster row orientations and a mixed-winding fixture, then checks every triangle of the actual packaged road, shoulder and terrain. Each rendered face must have a strictly positive vertical normal. Every original source triangle must still exist with the identical three coordinate triples and original multiplicity. A source JSON digest, vertex attributes and full triangle multiset verify that partitioning did not mutate, drop or move collision source data.

### 2. Refined terrain cell borders produced lighting seams

The adaptive terrain builder duplicates vertices at some cell boundaries. Computing smooth normals independently by vertex index gave different normals at the same spatial point. The measured maximum angle between coincident terrain normals was **76.7257865681 degrees** before repair.

The repair computes area-weighted face-normal sums by coincident position, with a five-decimal-metre key, before assigning those normals to visual partitions. Source positions and source indices remain unchanged. The maximum measured normal mismatch at the 25,512 repeated terrain vertex observations became **0.00000209131 degrees**, within floating-point angular measurement noise. This check covers coincident vertices; it does not establish that every possible visual transition, terrain material boundary or noncoincident adaptive edge is imperceptible in a browser image.

## Measured surface results

The manifest references route `route-a68dad2507fa9655.json` and terrain `terrain-f50ec39598f67158.json`. Full package descriptors and source hashes are recorded in `render-geometry-audit.json`.

| Surface | Exact triangles retained | Visual partitions | Minimum upward vertex-normal Y | Maximum coincident normal difference |
|---|---:|---:|---:|---:|
| Road | 1,988 | 19 | 0.9956434 | 0.00000148° |
| Shoulder | 1,988 | 19 | 0.5638915 | 0.00000171° |
| Terrain | 180,342 | 1,132 | 0.3377635 | 0.00000209° |

The surface partition helper is exercised on all three surfaces. Runtime terrain uses these partitions; runtime road and shoulder currently use their existing unpartitioned mesh creation path. The independent winding test also checks Babylon's actual normal calculation for that plain reversal convention. The counted partitions are geometry output, not measured GPU draw calls per frame.

## Vehicle and batching checks

The suite constructs all ten original player vehicles twice, once detailed and once in the distance configuration, plus all six ordinary transport/police definitions. The tests inspect authored meshes immediately before batching and their real resulting meshes afterward. The wrapper observes the real batching helper and does not replace it.

The checks cover:

- Identical triangle counts and ordered triangle vertex positions within each material and rig-parent group, including protected meshes.
- Nonzero translated, rotated and uniformly scaled parent transforms, with separate steering/spinning nodes and separate materials. This catches an incorrectly baked second wheel-mount translation.
- Outward front/rear, upper-body and side faces on the authored body meshes; correct upward and outward glazing faces; the existing cabin winding must not receive the car-body reversal.
- Actual whole-vehicle dimensions, including mirrors, splitters and police aerials, against each metre-scale definition. These checks establish scale and gross proportions, not final design quality.
- Four persistent physical wheel nodes; original front/rear weight-distribution axle positions; suspension compression; front steering; wheel spin; unchanged tire radius about the physical axle after a rotated, translated chassis update.
- Paint colour, brake light activation/release, body damage deformation, alternating fictional emergency lights and steady emergency lights under the reduced-motion setting.
- Repeated updates do not add meshes, materials or transform nodes, and disposal releases the hierarchy.

Every variant passes. Detailed player cars reduce from 90–93 authored meshes to 28 batched meshes; distance cars reduce from 31–34 to 18. Ordinary vehicles produce 19 batched meshes and police vehicles produce 21. Maximum authored-model vertex displacement from batching is **7.45058e-9 metres**. The explicitly translated/rotated/scaled-parent fixture's maximum displacement is **6.54248e-7 metres**. These are numerical geometry comparisons, not visual frame-rate measurements.

The suite tests the paint-colour control exposed by the current garage. Stored metallic, wheel-colour and stripe options are not currently applied by the visual update code and are not described as verified cosmetic features here. Final art, material polish, detailed visual damage, broader customization and browser performance remain open work.

## Evidence and reproduction

- `render-geometry-tests.json`: final Vitest machine-readable results.
- `render-geometry-audit.json`: measured counts, dimensions, errors, source hashes and package descriptors.
- `render-geometry-before-repair.json`: source terrain orientation and coincident-normal measurements before the repair.
- `render-geometry-tests-initial.json` and `render-geometry-tests-before-repair.json`: historical failing runs. The early harness also misidentified narrow end caps or ordinary-body roofs; those **test-selector defects** were corrected and are not counted as additional game defects.
- `render-model-tests.json`: the separate passing all-model check before the final terrain rerun.

Run from the repository root:

```sh
TCR_WRITE_RENDER_GEOMETRY=1 node_modules/.bin/vitest run tests/render-geometry.test.ts --reporter=json --outputFile=evidence/render-geometry-tests.json
node_modules/.bin/eslint tests/render-geometry.test.ts
node_modules/.bin/tsc --noEmit
```

The full Canadian highway, final photorealistic appearance, all required vehicle art and mandatory release gates remain unverified by this focused audit.
