# Highway 1 • G02 and G03

Local branch `highway-line`, `acff39f..a57b6ed`. Includes Golden at `5601692`, then 35 further stretch commits beginning at km 822.74. No push or pull request. The Vancouver–Hope alignment is unchanged.

## Audit results

The same directed comparison sampled both builds every 50 m using actual package offsets. Both include the signed BC 5 merge connectors and two shared BC 97C ways at Campbell Hill Drive. The latter explain the apparent 44 m miss near km 361. The existing road there matched within a metre. The source is the repository’s © OpenStreetMap contributors extract ([ODbL](https://www.openstreetmap.org/copyright)). This comparison establishes agreement with that snapshot, not a current engineering survey.

| Flag, grouped km | acff39f | a57b6ed |
|---|---:|---:|
| off line >12 m | 196.4 | 145.2 |
| game two-way, map one-way (divided) | 44.8 | 0.0 |
| game divided, map two-way | 13.3 | 1.3 |
| carriageways >20 m apart | 170.5 | 169.6 |
| map bridge, game road | 5.9 | 4.2 |
| game bridge, map plain road | 1.4 | 0.9 |
| map tunnel/shed/cover | 4.7 | 4.7 |
| game tunnel | 4.6 | 4.5 |

After Hope, **1081 → 0** of 15,457 samples exceed 12 m. Peak error fell from 281.78 to 11.35 m. The remaining grouped alignment errors are km 24.8–130.5 and 130.9–170.4. The spacing row measures the mapped carriageways at the sampled positions. Bridge and tunnel discrepancies remain open.

## What changed

- **Golden and Phase 4**. Km 808–813 peak error fell from 68.78 to 0.64 m. The divided approach, four lanes, wider curves and seven mapped deck intervals through km 817 use the new line. Heights use smoothed historical grades with linear deck profiles. [August 2024 project photos](https://www.kickinghorsecanyon.ca/about/photos-and-videos/) show much steeper rock cuts and drops than the rounded game terrain. The road’s broad curves agree better. No tracing or edits to highway-structures.ts.
- **Other corrections**. Each uses a connected path of directed through ways between common approaches. The signed IDs are in scripts/hwy1/alignments.json. The compiler checks connectivity, blends the ends and retains the original grade profile with mapped bridge and tunnel flags. Check deck elevations and individual assets against independent surveys.
- **Lanes across seven legs**. Through counts use the stored Hope corridor survey where present and directional OSM tags elsewhere. The old widths supply missing counts. The model assigns uncertain passing lanes eastbound, suppresses median islands under 200 m and lane runs under 90 m and tapers each lane over 180 m. The opening grid and Water Avenue finish retain their geometry. There are 27 division disagreements near the finish and none on later legs.
- **Sheds at km 728–731**. The five divided snow sheds retain the NRN tunnel ends. The lining and terrain opening span both directions. The game no longer counts them as wildlife arches.
- **Opposing road only on km 882–935**. 5,301 cuts at 10 m pair 46 opposing ways to eastbound stations. At 1,060 audit stations the maximum error is 1.66 m in the interior and 5.71 m including the 200 m ties. Terrain-derived relative heights are modelled. Traffic, police, road paint, shoulders, barriers, ground, lamp aiming and ramp clearance use the profile. Rivals remain eastbound. No lamp runs are authored there. All six pairs of mapped covered ways have separate limits and IDs. Four have shared wildlife roofs. The two additional pairs around km 902.7 and 907.6 need portal geometry from the structures session. The remaining route retains the mirrored line. See docs/WESTBOUND.md for the extension design.
- **Regression test**. tests/highway-audit.test.ts runs the map comparison without writing files. It bounds the deferred opening alignment, excludes the Water Avenue handoff from lane checks, checks tagged counts on stable runs outside ±400 m transitions, and uses the total on way 159417409 because its directional counts conflict. It checks the pilot extent, position, lane counts and independent height variation. At individual stations 535 of 17,161 reference counts differ before transition and handoff allowances. 1,724 samples lack a reference total. Twelve westbound counts differ around transitions.

## Stationing and peak error by stretch

Labels and downstream checkpoints move **0 m**. Length differences below are distributed across the original stations before final easing. Positive means the new curve is longer. Changes above 0.5% merit review. Saves and replays use the prior road frame to transfer poses. Real archives and every station-based sign, tree, scene, town, speed limit and fuel stop have not been individually verified or geographically reprojected.

| Game km | Old peak m | New peak m | Length Δ m | Local Δ |
|---|---:|---:|---:|---:|
| 194.45–195.5 | 12.29 | 1.46 | -2.24 | -0.217% |
| 217.6–218.8 | 18.87 | 3.94 | +6.64 | 0.555% |
| 222.4–223.8 | 22.82 | 9.03 | +13.07 | 0.938% |
| 407.3–408.5 | 13.79 | 3.14 | -4.71 | -0.395% |
| 429–442 | 281.78 | 6.60 | +138.45 | 1.066% |
| 483.7–485.5 | 30.55 | 1.42 | +13.66 | 0.765% |
| 488.6–493.6 | 53.28 | 3.81 | -24.63 | -0.494% |
| 496–504 | 147.35 | 3.41 | +59.53 | 0.745% |
| 511.5–513.2 | 13.10 | 5.41 | +8.72 | 0.518% |
| 522.2–527.5 | 13.29 | 5.83 | +10.60 | 0.201% |
| 533.7–541.2 | 15.91 | 1.42 | -6.47 | -0.086% |
| 542–556.5 | 167.11 | 2.65 | -164.41 | -1.135% |
| 584.2–586.5 | 13.85 | 1.66 | +0.59 | 0.026% |
| 596.4–597.6 | 12.84 | 1.29 | -0.02 | -0.002% |
| 605–609 | 26.17 | 3.53 | -0.83 | -0.021% |
| 611.7–615.6 | 14.40 | 2.67 | +0.29 | 0.007% |
| 628–630.5 | 15.01 | 5.79 | +0.91 | 0.037% |
| 634.9–636.6 | 19.16 | 4.48 | +6.19 | 0.366% |
| 643–646 | 44.65 | 2.73 | -18.66 | -0.623% |
| 652.9–654.7 | 12.71 | 1.53 | +0.44 | 0.025% |
| 680–681.5 | 17.43 | 3.57 | +1.28 | 0.086% |
| 701.8–703 | 13.24 | 3.03 | -9.02 | -0.762% |
| 719–725.8 | 34.37 | 3.13 | +53.84 | 0.793% |
| 755–765 | 159.11 | 1.51 | -111.76 | -1.119% |
| 775.3–781.5 | 105.00 | 7.62 | -64.70 | -1.047% |
| 781.6–783.6 | 12.47 | 6.41 | -1.00 | -0.051% |
| 784.2–787.1 | 29.78 | 8.15 | -1.43 | -0.049% |
| 806.286–822.733 | 68.78 | 4.18 | -119.47 | -0.73% |
| 822.74–829.65 | 71.10 | 3.49 | -23.49 | -0.340% |
| 875–878.3 | 40.43 | 2.29 | -35.94 | -1.091% |
| 881–885.4 | 104.58 | 5.98 | +31.49 | 0.718% |
| 893.5–906.5 | 40.13 | 6.68 | -22.59 | -0.174% |
| 908.5–910.7 | 52.42 | 7.99 | -5.66 | -0.259% |
| 930.5–936.3 | 66.07 | 7.71 | -20.69 | -0.357% |
| 939–941 | 60.89 | 4.86 | -12.41 | -0.625% |
| 941.05–944 | 87.69 | 4.89 | +31.78 | 1.104% |

## Reproduce with Node 24

From a checkout containing acff39f, run `git fetch /path/to/highway-line.bundle HEAD` and `git switch -c highway-line FETCH_HEAD`.

```sh
npm ci
node scripts/hwy1/canyon.mjs
node scripts/hwy1/alignments.mjs
node scripts/hwy1/lane-survey.mjs
node scripts/hwy1/westbound.mjs
npm run road-links:build
npm run road-links:check
node scripts/audit-highway.mjs --check
python3 scripts/audit-report.py
TCR_RACE_DRIVE=0:944000 TCR_RACE_DRIVE_OUT=drive.json npx vitest run tests/race-through-drive.test.ts
VITEST_MAX_WORKERS=1 npm run verify
```

## Final verification and handoff

**The standalone verification failed.** At a57b6ed, type checking and lint passed. Vitest ran 2,600 tests in 3,913.92 seconds with one worker. 2,519 passed, 79 were skipped by the existing suite and two failed. No existing tests or timeouts were changed. The full log is in verify-delivery.log.

1. **tests/drive-fixes-game.test.ts:44** — “keeps race progress through a bend on the shoulder, and continues a save it cannot place from its checkpoint”. The driving assertions passed. To simulate an older save, the test subtracts 120 m from saved validatedProgressM and assigns the result to progressM. The encoder rejects progressM as invalid before the checkpoint recovery runs. The validator requires a finite nonnegative number. The log does not show the original saved value. Why it was invalid after subtraction remains unresolved. This case passed on the preceding full run.
2. **tests/far-traffic.test.ts:98** — “keeps oncoming traffic on its own carriageway where a two-way road is divided for a while”. The test observed four physical actors completing the transition and requires more than four. The windows starting at km 436 and 488.8 now stay inside continuous mapped divided spans. Only Golden crosses a median transition. The fifth vehicle had not reached it in 30 seconds. Later assertions in that test did not run.

The failure stopped the verification chain before the build. The final production build, deploy budget and requirements register checks passed separately. A fresh clone at acff39f verified and applied the 47-commit bundle. All four highway generators and the road link and placement checks passed. The fresh map audit matched the working result byte for byte.

**Drive and browser** — The continuous physics run at de878c5 reached km 943.892, the harness stopping point 40 m before the package end. All six joins kept four grounded wheels. Zero impacts, no stalls, 0.534 m peak lateral deviation. Fuel is replenished by this test. The Chromium Freeplay highway-map test passed on that revision. The final Hope preparation and sign-cache fix passed 22 focused tests. Hashes of all streamed route points, divided spans and signs matched the driven revision on every leg. The full drive and browser smoke were not repeated after that last fix. The full browser suite remains unrun.

**Images** — highway-comparison-updated.html contains 49 pairs of Chromium cockpit captures and geographic plans. The plans are drawn from route samples and map ways. The 42 initial pairs predate the final fixes. The seven additional pairs show the revised shed approaches and the two mapped crossings awaiting shared portal geometry.

| Measurement | acff39f | Revised |
|---|---:|---:|
| Golden section preparation, median | 198.5 ms | 210.1 ms |
| Peak process RSS | 206.8 MiB | 206.2 MiB |
| All production JavaScript chunks, gzip level 6 | 3,830,952 B | 4,064,227 B |

Node 24, one warm-up and seven timed Golden package preparations. Timing and memory use de878c5 and include the benchmark harness. The gzip sum uses the final build and includes the worker. It estimates aggregate size, not first-page transfer. Hardware frame rates remain unmeasured.
