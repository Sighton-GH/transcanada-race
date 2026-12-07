# Data provenance and geographic reconstruction

## Acquired inputs

No Google Maps, Google Earth, Street View, commercial game assets, paid APIs or runtime government-service proxy is used. Geographic downloads are offline preprocessing inputs. The browser uses checked, same-origin immutable packages.

### National Road Network

- Catalogue: https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f
- Actual download pattern: `https://geo.statcan.gc.ca/nrn_rrn/{province}/nrn_rrn_{province}_GPKG.zip`.
- Acquired 7 December 2026: BC 14.0, AB 17.0, SK 15.0, MB 6.0, ON 18.0, QC 9.0, NB 15.0, PE 22.1. These are source edition numbers, not claims that every surveyed road was updated in 2026. Per-feature `CREDATE`, `REVDATE`, acquisition method and reported accuracy are preserved in the source extracts.
- Horizontal datum: NAD83(CSRS), EPSG:4617. Export uses PROJ's `NAD83(CSRS) to WGS 84 (2)` operation, reported 1 m transformation accuracy, preserving the considerably coarser reported input accuracy. The source origin and transformed origin are deliberately different.
- NRN source selection retains actual line geometry and source feature identifiers; no spline-generated replacement or spatial compression. Source `NID` is not unique across every split segment, so identifiers also include dataset/table and original row ID.
- Archive checksums, exact source editions, bytes and extracted segment counts are in `assets/geodata/national-source-report.json`. Full source archives are reproducible download-cache inputs; selected extracts are checked into this repository.
- NRN REST metadata was accessible; several geometry-query requests timed out. The working acquisition uses the official GeoPackage downloads instead.

### Terrain and road heights

- MRDEM catalogue: https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da
- MRDEM source COG: https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif
- Access guide: https://download-telecharger.services.geo.ca/pub/elevation/dem_mne/MRDEM_MNEMR/CanElevation-MRDEM-Usage-Guide.pdf
- Only the geographic window needed for the first excerpt is streamed through raster range reads. The enormous nationwide raster is never downloaded as a whole. Native ground sampling is 30 m; the 256×256 scenery mesh has approximately 79×74 m sampling across the acquired window. This is an explicit scenery LOD, not claimed asphalt accuracy.
- HRDEM Mosaic catalogue: https://open.canada.ca/data/en/dataset/0fe65119-e96e-4a57-8bfe-9d9245fba06b
- Actual 1 m DTM and DSM source URLs, source ETags, last-modified headers, coordinate hash and acquired values are in `assets/geodata/horseshoe-hrdem-samples.json`. Only raster blocks required for 708 road samples were acquired.
- DEM projected CRS: EPSG:3979. Vertical reference: CGVD2013 orthometric metres. The current Horseshoe runtime local frame uses a constant vertical-datum offset rather than a geoid transformation; that local limitation remains open. The national offline package pipeline now applies the explicit geoid/ellipsoid transformation documented below.

## Road-profile repair and confidence

Audit GIS-001 found that the initial MRDEM DTM drape removed bridge decks and a naive bridge interpolation introduced a 92.7% road grade. It was reproduced from the sampled profile. The repair acquires the higher-resolution source and uses HRDEM DSM for source-identified bridge decks and adjacent deck continuation; DTM is used elsewhere. A documented 45 m median followed by 20 m weighted local regression suppresses vehicle/overpass spikes and sub-source-scale noise. The repaired maximum grade is measured in `horseshoe-build-report.json` and is below 9%. A regression rejects implausible grades above 15% and checks the affected bridge elevation.

This is an engineering reconstruction derived from actual source observations; it is not a surveyed bridge profile. It requires geographic visual/collision review and independent road-grade validation. No road horizontal position or route chainage changed in the repair. Source road lane counts are preserved; widths use a documented 3.6 m lane estimate plus 2 m total shoulders. Lane direction is unknown in the first source excerpt and remains an explicit validation gap.

## Rights and required attribution

Both NRN and elevation catalogues identify **Open Government Licence – Canada**, version 2.0: https://open.canada.ca/en/open-government-licence-canada . Its terms were read at acquisition. The licence allows copying, adaptation and redistribution with attribution; it excludes official insignia, endorsement and third-party rights not licensed by the provider. The game uses no government logos or endorsement claims.

Use the attribution stored in `public/world/route-manifest.json` in the in-game credits and distribution. It includes:

- Contains information licensed under the Open Government Licence – Canada.
- Adapted from Statistics Canada, National Road Network, British Columbia edition 14.0. This does not constitute an endorsement by Statistics Canada of this product.
- Natural Resources Canada, CanElevation MRDEM/HRDEM. MRDEM's required Copernicus WorldDEM-30 credit is retained in the manifest.

The map and modelling code are independent of the licensed input database. No acquired input is claimed to be original game artwork.

## Reproduce

See `tools/geodata/README.md`. Python geospatial versions are pinned. Each output is named by its SHA-256 digest; the runtime rejects size or digest mismatch, invalid coordinates, scale discrepancies and missing source IDs. The live manifest explicitly states `fullRouteComplete: false`.

## Manitoba alternative source for the national seam

The Manitoba 2024 official mainline data was acquired separately for NRN gap analysis: https://open.canada.ca/data/en/dataset/7b5742c6-e34b-505a-ee55-b093ef32e797 . Its original service spelling is `Manioba_Road_Network_2024`; that spelling is preserved in the acquisition URL. Nine source features (Highways 1, 100 and 101) were exported from EPSG:26914 to EPSG:4617. `manitoba-2024-provenance.json` records the exact query, bytes and SHA-256. It remains separate from the production route.

The **OpenMB Information and Data Use License** was read in full at acquisition: https://manitoba.ca/asset_library/en/legal/OpenMB-Information-Data-Use-Licence.pdf . It permits commercial adaptation and distribution with attribution, excludes official insignia/endorsement and unlicensed third-party rights. Required notice: **Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)**. Preserve this notice wherever these data or derivatives are distributed. No current Manitoba enforcement or operational data is acquired.

## National candidate and immutable source archive

`source-archives.json` records exact original-response/extract and deterministic gzip hashes and byte counts for every committed geographic snapshot and the national candidate. Gzip uses a zero timestamp and no filename. These compressed archives are offline build inputs, not runtime downloads. The largest archive is less than 4 MB; a source's uncompressed hash is never substituted for its compressed file hash.

`national-reconciliation-report.json` records each cross-dataset endpoint correction, original coordinates, source IDs, tangent agreement and the allowed source-error distance. The default limit is 3 m. A limit up to 5 m is used only where both source records report horizontal accuracy supporting it. No missing road is synthesized. Every source one-way direction is enforced in the current connected candidate; source Unknown remains Unknown. `national-audit-report.json` independently verifies retained source vertices, metre chainage, complete section coverage, province order and both full Confederation Bridge source segments. Full highway production, source-unknown directions, deck profiles, structures, whole towns and collision coverage remain unverified.

The bridge operator's primary length reference is https://www.confederationbridge.com/about-us/ . Its published 12.9 km is compared with unscaled source structure endpoints, not used to rescale source geometry. See `WORLD-COVERAGE.md` for the unresolved endpoint difference. No complete-playable-world claim is made by either source acquisition or a connected centreline.

## National terrain observations and vertical conversion

`national-elevation-provenance.json` identifies the MRDEM COG ETag, last-modified value, source dimensions, source candidate hash and per-block pixel hashes. The 83,854,027,098-byte national COG was not downloaded as a whole. Exactly 449 required native 512×512 blocks supplied 227,158 ground observations at no more than 30 m route spacing, retaining all 63,449 original source vertices. No observation was missing. `national-elevation-samples.json.gz` contains the actual observed/interpolated values, geoid undulations, WGS84 coordinates and canonical chainage. These are terrain observations, not bridge decks or surveyed highway grades.

The source geoid is NRCan **CGG2013a**, distributed by the primary PROJ data service: https://cdn.proj.org/ca_nrc_CGG2013an83.tif . Its exact SHA-256 is `a129e9e9b023bb5c7133b3a91e41f1d528892fc28e99dcecb251cd71292968cb`; the GeoTIFF embeds its Open Government Licence – Canada attribution. The official height relationship and datum are described at https://natural-resources.canada.ca/science-data/science-research/geomatics/geodetic-reference-systems/canadian-spatial-reference-system-csrs . `vertical.py` bilinearly samples the geoid undulation N, computes NAD83 ellipsoidal h = CGVD2013 H + N, then applies PROJ's published NAD83(CSRS)-to-WGS84 (2) three-dimensional transformation. Its stated transformation accuracy is 1 m; the generic NRN datum has no surveyed epoch, so no sub-metre survey claim is made.

Independent geodetic audit **GIS-003** caught a storage-unit defect in the initial national conversion: raw GeoTIFF geoid values were stored in millimetres with a 0.001 band scale, which was initially omitted. The converter now applies the actual source scale and offset before interpolation. All derived national observations and tiles were regenerated, obsolete derived tiles removed, and an independent PROJ vertical-grid pipeline agrees at five coast-to-coast locations within 0.00001 m. A physical geoid-range assertion and regression test reject this error. Orthometric MRDEM observations, actual source road geometry and the Horseshoe runtime were unaffected. Exact before/after hashes, measured errors and repaired height ranges are in `national-height-unit-audit.json`.

`national-packages/manifest.json` references 232 deterministic gzip build tiles with exact shared seams, 12 m maximum geometric spacing and all 231 scheduled 25 km checkpoints. Source-derived ground heights are retained separately from **null road-surface heights**. The build schema differs from the runtime route schema so an incomplete deck cannot be accepted as a driving surface accidentally. All surface, collision, production and full-world flags remain false. The independent package audit records byte/hash verification, source scale, exact seams and checkpoint coverage; recovery surfaces/snapshots are not certified.

## Whole-town boundary and road inputs

Official BC municipal polygons were acquired from the provincial catalogue at https://catalogue.data.gov.bc.ca/dataset/municipalities-legally-defined-administrative-areas-of-bc and its published WFS service. The source catalogue's licence declaration was checked and the complete **Open Government Licence – British Columbia**, version 2.0, was read: https://www2.gov.bc.ca/gov/content/data/policy-standards/data-policies/open-data/open-government-licence-bc . It permits commercial copying/adaptation/distribution with attribution and excludes private information, third-party rights, government marks and endorsement. Required notice: **Contains information licensed under the Open Government Licence – British Columbia.** This notice accompanies each derived town input.

`bc-municipal-boundaries-provenance.json` identifies the exact query, catalogue revision, all 161 acquired polygons, hashes and CRS. `national-town-inventory.json` records 350 source-named corridor settlement candidates. Twenty-one matching/intersected BC municipal polygons have complete NRN snapshot extractions, totalling 83,361 road-feature memberships. Each crossing segment is retained in full; no distance buffer clips the town. Source geometry, road classes, jurisdiction/closure uncertainty and original feature identifiers remain preserved. West Vancouver's official polygon contains 2,332 source road segments, compared with the earlier 2,327 place-name-selected records. Neither source count certifies public access, current-road completeness, drivable collision or finished town scenery.

Statistics Canada CSD REST metadata was reachable, but geometry queries timed out and direct CSD ZIP requests returned HTTP403. The functioning official BC WFS was used instead. Boundaries for other provinces and unincorporated/ambiguous settlements remain open; no source was fabricated to conceal those gaps.

## Starting-grid source support

Audit of actual wheel contacts found that placing the car's centre at chainage zero left its rear wheels beyond the road mesh. `horseshoe-start-support.json` preserves the actual contiguous upstream NRN Highway1 feature (primary index47277, NID `a81bcf94294c11de879f000ea65e52d8`) and fresh HRDEM1m DTM observations. Sixteen metres of physical approach are sampled along that real edge. An explicitly documented 8 m median and constant vertical registration join its reconstructed height to the existing start exactly. `startApproach` carries negative support chainage independently of canonical race points; race length, source path and checkpoints do not move. Width and height retain the source/reconstruction limitations above.
