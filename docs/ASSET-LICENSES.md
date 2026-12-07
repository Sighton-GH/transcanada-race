# Asset and dependency licenses

No complete G19 acceptance is claimed. This register distinguishes original game content, permitted geographic derivatives and third-party software.

| Content | Origin and rights | Distribution / evidence |
|---|---|---|
| Game source, interface, fictional characters/dialogue, original parametric vehicle/environment art | Authored for this repository. No manufacturer body meshes, trademarks, ripped game assets or copied soundtrack recordings are used. The owner controls the project's overall source licence; this register does not grant a new blanket licence. | `src/`; original content is reproducible from source. Finished-art acceptance remains open. |
| Procedural asphalt/foliage/materials, sky and water textures | Original deterministic texture-generation code, no external texture downloads | `src/render`; no third-party asset extraction. |
| Engine/motor, weather, tyre, original fictional sirens/rotors, interface and music synthesis | Original Web Audio oscillator/seeded-noise generation and authored composition; no external samples, real police communication or ripped sound recordings | `src/audio/`; provenance, exact implementation and remaining browser/listening work in `docs/AUDIO.md`. Actual auditory acceptance remains pending. |
| NRN, MRDEM/HRDEM and geographic derivatives | Open Government Licence – Canada, with product-specific credits including Copernicus where applicable; Manitoba alternative data has its separately recorded licence | `docs/DATA-PROVENANCE.md`, `assets/geodata`, `public/world/route-manifest.json`. Source limitations and deterministic archive hashes are recorded. |
| Vehicle performance references | Public manufacturer factual specifications and source links; no manufacturer artwork or branding is bundled | `assets/vehicle-reference-data`, `docs/VEHICLE-CALIBRATION.md`. Per-trim verification gaps remain open. |
| Babylon.js Core 9.38.1 | Apache-2.0 | Exact licence and NOTICE copied to `public/licenses/`; package pin and integrity in `package-lock.json`. |
| Rapier 3D Compat 0.21.0 | Apache-2.0 | Exact licence copied to `public/licenses/`; bundled WebAssembly and JavaScript remain attributed. |
| Build/test/deploy tooling | npm-registry packages with exact dependency resolution and integrity recorded in lockfile | Dev tools are not loaded by the production game. Full transitive licence/security review is a separate release check. |

`public/licenses/runtime-dependencies.json` records shipped runtime versions and hashes of their copied notices. The production build carries those notices. Geographic licence texts/links and query provenance are maintained alongside the source archives, rather than inferred from the availability of a download.
