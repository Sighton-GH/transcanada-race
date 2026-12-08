# Reference-data and calibration provenance

The runtime reference register is typed in `src/vehicles/definitions.ts`. The companion `reference-dossiers.json` contains ten complete reference dossiers and 33 inspected primary documents, including source authorship/hosting distinctions, jurisdiction, customer-production evidence, exact configuration, timing limits and conflicts. `simulation-parameters.json` enumerates all 321 current mechanical definition properties with units and confidence: 43 published reference adoptions and 278 engineering estimates. The matrix covers `VehicleDefinition`, not every global controller constant. A published reference value does not prove a simulation matches its performance.

No copyrighted manufacturer model, photograph, full article or sound recording is redistributed here. Numeric facts and original research annotations are encoded by the project. Manufacturer-authored document reprints are labelled as reprints on third-party hosts; host editorial content is not used as primary evidence. The government-issued NHTSA spreadsheet is retained under `sources/`, with fresh byte count/SHA256 and independently parsed row evidence. Direct source-download failures are recorded without invented raw hashes.

The generated `calibration.json` and `rapier-calibration.json` are original test output with source hashes and explicit non-release limits. They remain measurements of the exact recorded source snapshot; rerun after a force-model change. The recovered reference dossier tests are separate provenance evidence. See `docs/VEHICLE-CALIBRATION.md` and `docs/VEHICLE-REFERENCES.md` for commands, source distinctions, recovery history and open validation.

```sh
UPDATE_VEHICLE_PROVENANCE=1 npm exec vitest run tests/vehicle-reference.test.ts
npm exec vitest run tests/vehicle-reference.test.ts
```

Regeneration is explicit. Ordinary tests fail if the persisted parameter snapshot or dossier hash no longer matches the definitions. The test reconstructs the NHTSA row from the actual retained XLSX bytes and checks its SHA256; it does not treat an eligibility list as unrestricted road certification.
