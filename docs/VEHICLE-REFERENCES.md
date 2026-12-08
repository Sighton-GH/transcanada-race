# Vehicle reference dossiers and provenance audit

**Development evidence. No mandatory release gate is accepted by this document.**

The ten selectable fictional hypercars now have separate primary-source dossiers in `assets/vehicle-reference-data/reference-dossiers.json`. The register records 33 inspected manufacturer or government documents. Each entry identifies the exact reference configuration, commercial production evidence, the scope of its road-use statement, source dates, acceleration timing, customer speed limits, record configurations, conflicts and remaining calibration gaps. All ten remain unlocked. The six ordinary traffic/police archetypes are separate estimated designs.

The accompanying `simulation-parameters.json` contains every mechanical property currently present in the ten `VehicleDefinition` objects: **321 entries, comprising 43 published reference adoptions and 278 estimates**. Original dimensions, effective gearing, tyre curves, suspension constants, control maps and fictional nitro are not represented as measured manufacturer data. This inventory covers the definition schema; global controller constants and the entire physical simulation still require their own calibration and audit evidence.

## Exact configurations and comparisons

Times are manufacturer claims or manufacturer-reported measurements, with source IDs retained in the dossier. They are not measurements of these fictional cars.

| Fictional vehicle | Selected reference | Published 0–100 / 0–200 km/h | Timing basis | Stock speed comparison |
|---|---|---:|---|---|
| Atlas V16 | Chiron Super Sport, customer Top Speed mode | 2.4 / 5.8 s | Undisclosed | Customer 440 km/h; exclude 300+ record trim |
| Northstar RS | Agera RS, base gasoline 865 kW | Quarantined | Conflicting source sections | 430 km/h game envelope estimated; 446.97 km/h record separate |
| Boreal X | Jesko Absolut, gasoline 1280 bhp | No comparable target | Undisclosed | 440 km/h game envelope estimated; E85 record runs excluded |
| Meridian H | Regera production hybrid, E85 output basis | 2.8 / 6.6 s | Undisclosed, March 2016 release | 410 km/h game envelope estimated |
| Aurora E | Standard Nevera, not Nevera R | 1.81 / 4.42 s | One-foot rollout, Dewesoft column | Customer 352 km/h; supervised 412 km/h separate |
| Longbow GT | Final Speedtail, Velocity configuration | 3.0 / 6.6 s | Undisclosed | Manufacturer 403 km/h claim |
| Monarch SS | Veyron 16.4 Super Sport customer car | 2.5 / 6.7 s | Undisclosed | Customer 415 km/h; 431.072 km/h record separate |
| Vector H | Production road P1, not GTR | 2.8 / 6.8 s | Undisclosed | Customer 350 km/h limiter |
| Vesper E | Homologated production Battista | 1.86 / 4.75 s | Undisclosed | Manufacturer 350 km/h claim |
| Kestrel H | Production 918 Spyder without Weissach | 2.6 / 7.3 s | Undisclosed | Manufacturer 345 km/h claim |

The [Nevera record release](https://www.rimac-newsroom.com/press-releases/rimac-automobili/rimac-nevera-sets-23-performance-records-in-a-single-day) discloses a one-foot rollout, road-legal Michelin Cup 2 R tyres and non-prepared Papenburg asphalt. Its two instrument-provider columns are kept separate: the selected Dewesoft results are 1.81/4.42/9.22 s, while Racelogic reported 1.82/4.42/9.23 s. The simulation excludes exactly 0.3048 m when computing that comparison. Factory tyre curves, test mass, thermal conditions and software are not reproduced by this timing match.

For other vehicles, wording such as “from standstill” does not establish a precise trigger or a disclosed rollout distance. The code retains both simulation clocks, labels the comparison `TEST PROTOCOL UNDISCLOSED`, and never selects the clock that happens to be closer. The existing ten-percent acceleration and five-percent comparable top-speed tolerances have not changed.

## Corrections found by the source audit

The recovered Regera metadata attributed its acceleration figures to a Caricos page as a manufacturer release reprint. Fresh inspection found an editorial page. A [five-page Koenigsegg production press document dated March 2016](https://device.report/m/8e1eb0d5c8c770787b795bcc5c4db845c43e1096dcce5dde8b24e7d9f9806f56.pdf) was then located and visually inspected. It supplies the 2.8/6.6/10.9 s claims and manufacturer contact details. The dossier labels its third-party hosting and the fact that document authorship is inferred from visible provenance; no original-host recovery or cryptographic authenticity is asserted. Its 90 kg battery/1470 kg dry-mass figures remain distinct from the current specification’s 75 kg/1420 kg figures.

The Veyron 2010 launch source supports the 415 km/h customer limit and 431.072 km/h record distinction, but did not supply both adopted acceleration figures. Bugatti’s [2020 Super Sport retrospective](https://newsroom.bugatti.com/en/press-releases/15-years-of-the-bugatti-veyron-164-six-personal-favorites) supplies 2.5 s to 100, and its [2021 Super Sport history](https://newsroom.bugatti.com/en/press-releases/bugatti-super-sport-legends) supplies 6.7 s to 200 and the 48-car production count. A conflicting record month is recorded without inventing a reconciliation.

McLaren’s [current P1 specification](https://www.mclaren.com/cars/gl_en/ultimate-models/mclaren-p1) confirms 1490 kg DIN, 916 PS and 900 Nm. The mass is now labelled a published reference adoption; the numeric game mass did not change. The [labelled October 2013 manufacturer release reprint](https://windingroad.com/articles/news/mclaren-delivers-first-p1-confirms-performance-specs/) supplies the final acceleration claims and 30.2 m braking claim. The current page rounds braking to 30 m. Neither source discloses complete matched test conditions.

Agera acceleration remains quarantined because its own technical page contains inconsistent power/torque sections. Exact record-car options are not asserted from a page that does not establish them. Jesko gasoline and E85 configurations remain separate, as do initial and later record software. Speedtail’s final manufacturer release resolves the older power/battery figures. Battista’s later shared-powertrain performance section confirms 4.75 s to 200 after the earlier article’s 4.75/4.79 inconsistency. These source conflicts were not hidden by widening a tolerance.

## Road-use evidence and restricted import scope

A source-backed manufacturer statement or commercial road-car offer is recorded with its jurisdiction and limitations. It is not an individual VIN certificate or a claim that every car can be registered everywhere.

The retained NHTSA government spreadsheet is `sources/show-display-eligible-2026-03-17.xlsx`. A fresh acquisition yielded 14,878 bytes and SHA256:

```text
3271244ff7d7dfe8113e592f13ef571321c9c86f9f61f89b533d29230233065f
```

The test parses the actual Office ZIP/XML and finds row 62: **2020 / McLaren / Speedtail**. This is restricted Show or Display model eligibility. The linked [NHTSA instructions](https://www.nhtsa.gov/sites/nhtsa.gov/files/documents/how_to_import_show_display_10152012-tag.pdf) retain individual permission, mileage restrictions and independent EPA requirements. The dossier does not turn this into unrestricted FMVSS certification.

Manufacturer article bodies, photographs, models and sound recordings are not redistributed. The repository contains numeric facts and original annotations; the government source is retained for reproducible verification. Where direct body download returned HTTP 403, access limitations are recorded and no raw-body checksum is invented.

## Fresh recovery evidence

Two workspace losses destroyed earlier unpublished dossier files and raw reports. This is a new, semantically reconstructed 33-document register, not a claim to have recovered the old 38-document file byte for byte. Missing earlier hashes/results remain unavailable.

The newly reconstructed four-test suite first produced **3 passing and 1 failing test** against the recovered metadata. The failure identified the unsupported Regera protocol source. The before report and source hashes are retained. After metadata repair and stronger production-source checks, all **4 tests passed**. TypeScript checking and scoped ESLint also passed.

An independent comparison loaded the published `449430fcefd0a2d0ae91c01aceef9c9cc98886d2` definitions and the corrected definitions. Every numeric/boolean/configuration mechanical value matched exactly. Both mechanical snapshots have SHA256:

```text
fdd82b1615fefd895ab45608e648d07b0cfdea493258cd7a23bc19c0eecfa316
```

Evidence files:

- `evidence/vehicle-reference-recovery-before-tests.json`
- `evidence/vehicle-reference-recovery-before-source.json`
- `evidence/vehicle-reference-recovery-final-tests.json`
- `evidence/vehicle-reference-recovery-audit.json`
- `assets/vehicle-reference-data/sources/nhtsa-show-display-reacquired.json`
- `assets/vehicle-reference-data/sources/document-acquisition-reacquired.json`

Reproduce the checks with:

```sh
UPDATE_VEHICLE_PROVENANCE=1 npm exec vitest run tests/vehicle-reference.test.ts
npm exec vitest run tests/vehicle-reference.test.ts
npm exec tsc --noEmit
npm exec eslint src/vehicles/definitions.ts src/vehicles/provenance.ts tests/vehicle-reference.test.ts
```

Regeneration is explicit. Normal checks reject stale matrices, missing source facts, unclassified new mechanical fields, invented rollout eligibility and missing customer/production-source links. The NHTSA row is independently parsed from the retained bytes.

These four tests establish provenance consistency. Earlier force, suspension, road-traversal and actual-Rapier reports remain evidence of their recorded source snapshots and must be rerun after subsequent physical-model changes. All-car matched calibration, full highway/world coverage, extreme-speed handling, finished car art, human playtesting and representative browser/GPU acceptance remain open.
