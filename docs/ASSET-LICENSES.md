# Asset and dependency licenses

No complete G19 acceptance is claimed. This register distinguishes original game content, permitted geographic derivatives and third-party software.

| Content | Origin and rights | Distribution / evidence |
|---|---|---|
| Game source, interface, fictional characters/dialogue, original parametric vehicle/environment art | Authored for this repository. No manufacturer body meshes, trademarks, ripped game assets or copied soundtrack recordings are used. The owner controls the project's overall source licence; this register does not grant a new blanket licence. | `src/`; original content is reproducible from source. Finished-art acceptance remains open. |
| Procedural foliage, current sky/environment and water textures | Original deterministic texture-generation code | `src/render`; these generated textures are separate from the scanned surfaces below. |
| Scanned asphalt, forest floor and aggregate surface maps | Poly Haven **CC0-1.0** assets: `clean_asphalt` by Dimitrios Savva, `forrest_ground_01` and `gravel_ground_01` by Rob Tuytel | Nine unchanged official 1k JPEG diffuse, OpenGL normal and ARM maps, 7,213,677 bytes. Exact API metadata, author, physical texture width, upstream MD5 and local SHA-256 in `assets/art-source/material-register.json`; local immutable files in `public/art/materials/`. No website preview, logo or rendered reference photograph is copied. |
| Engine/motor, weather, tyre, original fictional sirens/rotors, interface and music synthesis | Original Web Audio oscillator/seeded-noise generation and authored composition; no external samples, real police communication or ripped sound recordings | `src/audio/`; provenance, exact implementation and remaining browser/listening work in `docs/AUDIO.md`. Actual auditory acceptance remains pending. |
| NRN, MRDEM/HRDEM and geographic derivatives | Open Government Licence – Canada, with product-specific credits including Copernicus where applicable; Manitoba alternative data has its separately recorded licence | `docs/DATA-PROVENANCE.md`, `assets/geodata`, `public/world/route-manifest.json`. Source limitations and deterministic archive hashes are recorded. |
| Vehicle performance references | Public manufacturer factual specifications and source links; no manufacturer artwork or branding is bundled | `assets/vehicle-reference-data`, `docs/VEHICLE-CALIBRATION.md`. Per-trim verification gaps remain open. |
| Babylon.js Core 9.38.1 | Apache-2.0 | Exact licence and NOTICE copied to `public/licenses/`; package pin and integrity in `package-lock.json`. |
| Rapier 3D Compat 0.21.0 | Apache-2.0 | Exact licence copied to `public/licenses/`; bundled WebAssembly and JavaScript remain attributed. |
| Build/test/deploy tooling | npm-registry packages with exact dependency resolution and integrity recorded in lockfile | Dev tools are not loaded by the production game. Full transitive licence/security review is a separate release check. |

`public/licenses/runtime-dependencies.json` records shipped runtime versions and hashes of their copied notices. The production build carries those notices. Geographic licence texts/links and query provenance are maintained alongside the source archives, rather than inferred from the availability of a download.

## Scanned surface acquisition and use

Primary permission and asset records: [Poly Haven asset licence](https://polyhaven.com/license), [public API terms](https://github.com/Poly-Haven/Public-API/blob/master/ToS.md), [Clean Asphalt](https://polyhaven.com/a/clean_asphalt), [Forrest Ground 01](https://polyhaven.com/a/forrest_ground_01), [Gravel Ground 01](https://polyhaven.com/a/gravel_ground_01). The asset pages specify physical widths of 2.1 m, 2 m and 3 m respectively. These maps are generic surface scans; they do not establish Canadian land-cover, highway-width or location-specific appearance accuracy.

`tools/art/acquire_materials.py` uses the official public API with a project-identifying User-Agent, verifies the published file sizes and MD5, retains downloaded bytes unchanged, and emits content-hashed local paths. Acquisition is an offline authoring step. The shipped game has no live Poly Haven API, paid subscription, access key or external texture request. Credits are included in the game. The packed ARM texture is read as linear occlusion/red, roughness/green and metalness/blue; diffuse is sRGB, and normal maps are linear. Published physical width is preserved by UV conversion. GPU rendering, visual acceptance and complete regional art remain separate open checks.
