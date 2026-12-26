# Original player vehicle art: recovered implementation and verification

This is development evidence, not visual release acceptance. The ten player cars now use original dimensioned surface models in `src/render/car-design.ts`, `car-surfaces.ts` and `car.ts`. No manufacturer mesh, logo, ripped game asset, paid asset or copied surface model is used. Performance reference dossiers do not license or imply replication of a manufacturer's exterior design.

## What the source implements

The body uses a smooth longitudinal loft, explicit front and rear wheel openings, inner wheel cavities and a cut-out cockpit. Rounded end contours use vertical strips across their exact concave cross-section, preserving nose/tail depth curvature without long, tilted fan triangles. A separately tested ear-clipping helper remains available for flat concave contours. Curved windshield, side and rear glazing, roof contours, pillars, intake openings, sill surfaces, shut lines, handles, service covers, lamps and underbody aero are dimensioned in metres from the selected vehicle definition.

The ten authored families have distinct proportions and details:

| Garage ID | Original model language | Distinguishing geometry |
| --- | --- | --- |
| `atlas-v16` | Long shoulder coupe | Broad cabin, paired LED blades, eight swept spokes |
| `northstar-rs` | Cab-forward track coupe | Narrow waist, raised bridge wing, six spokes |
| `boreal-absolut` | Narrow canopy streamliner | Glazed roof, tapered tail and paired dorsal fins |
| `meridian-h` | Flowing hybrid tourer | Vaulted roof, curved lamp returns and ten spokes |
| `aurora-e` | Electric blade coupe | Smaller front opening, integrated blade wing, five swept spokes |
| `longbow-gt` | Central-seat longtail | Central driver, three seats, glazed narrow cabin and extended tapered tail |
| `monarch-ss` | Vaulted grand coupe | Broad shoulders, higher roof crown and nine spokes |
| `vector-h` | Compact track coupe | Strong waist, raised bridge wing and reverse-swept spokes |
| `vesper-e` | Electric sculpture GT | Rounded shoulder profiles, blade lamps and six spokes |
| `kestrel-918` | Twin-hoop open spider | Actual open roof, separate roll hoops and rear buttresses |

All four tyres have a rounded tread/sidewall/bead profile rather than a filled cylinder. Hollow rims, swept spokes, hubs, fasteners and brake rotors rotate about the physical axle. Calipers remain attached to the steering assembly. Front steering and wheel compression use current simulation telemetry. Detailed cockpits include seats, dashboard, vents, steering column and wheel, paddles, a live instrument display, mirror surfaces and two wiper assemblies.

Garage paint, metallic amount, wheel colour and optional paired stripes update the actual materials and mesh visibility without rebuilding the vehicle or mutating simulation state. The wheel follows the measured steering input. The display cache includes RPM, gear, energy, nitro and speed-control state, so an RPM change at zero speed updates correctly. Body damage creates bounded local vertex dents without scaling wheel arches or the entire car.

## Renderer handback contract

The existing `CarVisual` API remains compatible. These optional additions require renderer integration before they can be claimed as active game features:

```ts
interface CarWeather {
  wetness: number;       // 0..1
  wiperActive: boolean;
  timeS: number;         // authoritative active time, or recorded replay time
}
interface CarMirrorSurface {
  mesh: Mesh;
  normal: Vector3;      // outward direction in the vehicle's local frame
  up: Vector3;
}

visual.setWeather?.({ wetness, wiperActive, timeS });
visual.mirrorSurfaces;  // two exterior planes; detailed closed cars also have one inside
visual.steeringWheel;   // input-driven TransformNode, optional for ordinary vehicle rigs
```

`setWeather` changes paint/clearcoat roughness and sweeps the wipers; it parks them when disabled. The local mirror planes and normals are exposed for a real reflection render target. A reflective PBR material alone is **not** a working rear-view mirror. Dynamic mirror views, weather wiring, rain removal on glass and actual browser/cockpit visibility require separate runtime verification.

## Geometry defects found and repaired during recovery

The first recovered run passed 19 of 47 checks and failed 28. Those failures are preserved in `evidence/car-art-recovery-before-tests.json`.

The full-steering envelope test found a real intersection with the inner wheel-well wall. The first repair widened the cavity, after which full bump exposed a second defect: the upper fender skin dipped below its own inner arch roof. The final authored contour keeps the complete steered tyre envelope clear and prevents this shell self-intersection. All ten cars then passed the same ray tests at left/straight/right steering and zero/full suspension compression.

The reconstructed contour first replaced an invalid centroid fan with ear clipping. Adding a nose/tail plan radius later exposed steep interpolation triangles in those sparse curved caps. The final implementation intersects vertical strips with the actual contour and samples the end depth along each strip; this retains exact outer dimensions and passes the outward-normal checks without relaxing their bounds. A dedicated flat concave polygon case still checks the ear-clipping helper’s orientation and exact area. Outward tread normals, body/glazing face orientation, real dimensions, exact batching geometry, axle transforms, paints, brakes and bounded damage remain tested.

The round tyre test compares the outer radius at the same 30 micrometre numerical tolerance as the existing world-transformed cylinder test. This accounts for 6–7 micrometre Float32 matrix roundoff at a 130 metre translated position. It does not alter tyre size or clearance requirements. The bead must remain inside the tread radius and above 70% of the physical radius.

Detailed enabled models currently contain 49,972–55,310 triangles and 35–37 mesh draws before renderer-level culling. The test budget is below 65,000 triangles and below 65 meshes. These are geometry counts, not a frame-rate claim; actual integrated browser performance is still required.

## Verification scope

The final repaired run passed all 57 tests across `tests/car-art.test.ts`, `tests/car-lamps.test.ts` and `tests/render-geometry.test.ts`; its raw result is `evidence/car-art-geometry-tests.json`. The per-car cases include actual opaque forward-eye sightlines and footwell occlusion, in addition to full steering/bump clearance. Source hashes, per-model geometry counts and remaining runtime checks are recorded in `evidence/car-art-verification.json`. The tests instantiate real Babylon meshes in `NullEngine`; only the 2D instrument drawing surface is stubbed. They are not GPU screenshots and do not establish photorealism, visible dashboard legibility or game playability.

The first offline front/rear/cockpit images exposed further real defects despite passing geometry tests: light strips inside opaque housings, exaggerated hood/fender transitions, a pipe-like canopy outline, oversized protruding lamps and an open footwell. The lamp visibility regression casts real view rays against every opaque mesh: all ten models failed before repair (`evidence/car-lamps-before-tests.json`) and pass afterward. Subsequent art replaces the housings with conforming near-flush lenses, joins the glazing to the body and formed pillar bands, smooths the hood and end contours, and closes the footwell. Before and intermediate images remain under `evidence/car-art-inspection/`, explicitly separated from the current family captures.

A final material audit found that the live display assigned an emissive texture while leaving its emissive colour black. Babylon’s PBR shader multiplies these values, which would suppress the actual screen despite successful canvas drawing tests. The multiplier is now white, with a regression covering the material and texture as well as the stationary RPM/gear/energy drawing. Actual browser pixels and legibility remain unverified.

`tools/art/render_vehicle_inspection.py` reads exported real Babylon vertices, indices, transformed normals and material parameters and renders a neutral offline inspection using Blender. It keeps metre scale, omits invented scenery, preserves opaque back-face culling, and labels outputs `offline-mesh-inspection`. It deliberately does not synthesize the canvas instrument texture or pretend to reproduce Babylon's shaders. `tools/art/render_vehicle_set.py` limits bulk inspection to two CPU processes with two threads each. Current family captures use JPEG directly from Blender to keep diagnostic files compact; earlier negative captures remain in their original PNG format. These images can expose modelling problems, but the final car review still requires actual browser front/rear/side, cockpit, wheel, damage and weather captures for every model.

The repo was reconstructed after two execution-environment resets. Lost unpublished images and logs are not claimed as retained evidence. Small source blobs were preserved on GitHub before expensive visual inspection, with the parent developer responsible for coherent commits and refs.

## Fixed vehicle views (G06, G11, G22)

Run the slow WebGL2 comparison from the repository root after installing Chromium for Playwright.

```sh
node scripts/visual-audit.mjs --vehicle atlas-v16 --size 620x350 --views driver,door --compare --out test-results/vehicle
```

The two original reference renders use software Chromium, neutral lighting and the detailed Atlas builder. Set `TCR_CHROMIUM_PATH` to use a system Chromium. The comparison fails if over 0.2% of pixels change by more than 16 levels on any RGB channel. Inspect the saved image before accepting any replacement reference. This checks the close vehicle model independently of gameplay lighting, reflections and motion.

Omit `--compare` and `--views` to render twelve azimuths, low, top, underside and three detail views. Use `--level 0`, `--level 2` or `--level 5` for builder detail and `--model` for the zero-based road model variant. The close cameras are framed for the Atlas. Other dimensions can put details outside the crop.

### Fleet and route inspections

Run `node scripts/visual-audit.mjs --fleet --size 192x108 --out test-results/fleet` for the orbit, detail and state sheets. Use `--only atlas-v16` for one model. For a driver cutaway use `--vehicle atlas-v16 --views helmet,profile,neck,seated,hands,suit,driver --size 620x350` instead of the fleet option. Cutaways deliberately omit surrounding parts. Compare with the normal driver view.

After a build, `node scripts/drive-audit.mjs test-results/drive` uses a local intercepted diagnostics page for a scripted renderer benchmark with 15 rivals and 64 traffic vehicles. Set GAME_ROOT to another built checkout for comparison. Set WORLD=1 for route sheets instead, optionally with KM=0.12,196,723.67. The captures use software WebGL2. These tools require Chromium via Playwright or TCR_CHROMIUM_PATH.
