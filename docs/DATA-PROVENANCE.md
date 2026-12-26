# Data provenance and geographic reconstruction

## Acquired inputs

The game contains no Google Maps, Google Earth, Street View or commercial game assets. It uses no paid APIs or runtime government-service proxy. Geographic downloads are offline preprocessing inputs. The browser uses checked, same-origin immutable packages.

### Far terrain (distant land)

`scripts/far-terrain.mjs fetch` downloads zoom-9 Terrain Tiles (terrarium PNG, AWS Open Data) around every section of the race into `artifacts/temp/far-terrain/`; `build` resamples them bilinearly into 0.75° x 0.5° tiles of 0.006° x 0.004° Int16 samples (metres above sea level, sea and lakes clamped to -2 m), keeping each tile that comes within 115 km of the route, in `public/art/far-terrain/`, and writes their hashes and the attribution to `src/render/generated/far-terrain.ts` (543 tiles, 17 MB; the SHA-256 of each in `tools/far-terrain/tile-hashes.json`). The 100 tiles of the road to Banff are the ones first packaged and are never rebuilt (`tools/far-terrain/kept-tiles.json`); the 443 beyond were made on 24 December 2026. In Canada these tiles come from the Canadian Digital Elevation Model (Natural Resources Canada): contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada); south of 49 N from USGS 3DEP; SRTM courtesy of NASA. The game converts sea-level heights to the route's ellipsoidal frame with the median difference along the route itself (about -17 m, the geoid) for the tiles to Banff; each tile beyond carries the geoid height of its corners (CGG2013a, from the national road profile, which holds both heights at every sample), from about -14 m at Banff to -39 m in Northern Ontario and -20 m at the Atlantic. Lakes, rivers and the sea beyond Banff are marked in the samples by the build: named waters by their level inside a box (`tools/far-terrain/highway-1-far.json`, levels read from the images) and smaller lakes by a rule (a level patch of at least 1.5 km2 whose shore is not lower); their outlines are as coarse as the grid (about 430 m) and are estimates. The tiles are only drawn beyond the streamed corridor and are not used for driving or collision.

### Offline Horseshoe Bay to Hope route

The [route archive](../assets/geodata/hope-chapter/route.json.gz) and
[source report](../assets/geodata/hope-chapter/report.json) cover G02, G03,
G19, G22 and the checkpoint positions in G24. The compiler preserves all
1,536 Ottawa-v2 source vertices before the cap and six 25 km checkpoint
stations. The Hope municipal road extract confirms the Water Avenue and
Douglas Street junction at 171,274.7337128037 m. The next Water Avenue
segment supplies 90 m of runout beyond the scoring line.

Adapted from Statistics Canada, National Road Network, British Columbia
edition 14.0. This does not constitute an endorsement by Statistics Canada
of this product. Contains information licensed under the
[Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
The report includes the original grade dataset credits, CGG2013a grid hash,
datum transformation, input checksums and compressed and decoded sizes.

Seven [estimated grade tiles](../tools/geodata/README.md#generate-estimated-grades-to-calgary)
supply the WGS84 coordinates and estimated ellipsoidal heights. Width
uses 3.6 m per lane plus 2 m, bounded to 7.2–18 m, with two lanes where
the source count is unavailable. Only the coordinate frame comes from
the existing opening package. The estimated grade differs from local
fitted sections. This offline route provides no driving or collision
coverage. Keep it outside `public/`.

After generating the linked grade tiles, run these commands from the
repository root with the pinned geodata dependencies and GNU gzip. Use
a fresh output directory. A changed compiler manifest is allowed only
when the selected, decoded profile and source lineage still match.

```bash
grade=artifacts/temp/calgary-grade-v1
out=artifacts/temp/hope-chapter-check
python3 tools/geodata/hope_chapter_route.py --grade "$grade" \
  --grade-sha256 "$(sha256sum "$grade/manifest.json" | cut -d' ' -f1)" --output "$out"
cmp "$out/route.json.gz" assets/geodata/hope-chapter/route.json.gz
python3 -m unittest discover -s tools/geodata -p test_hope_chapter_route.py
```

### Cypress Bowl road inventory

The [Surface Type snapshot](../assets/geodata/bc-mot-cypress-surface-source.json)
pins all nine Highway 1 events returned for the three selected provincial
anchors. It preserves BC Albers coordinates and the inventory's local
kilometre measures, which are not elevations. The
[lane and material audit](../evidence/recovery-20261207/cypress-lane-surface-inventory.json)
matches samples against the pinned provincial carriageway, lane and surface
records without changing Ottawa-v2. Historical material records are not
pavement edge, grade or clearance measurements.

The compiler uses the captured report listed in the
[inventory audit manifest](../assets/geodata/bc-mot-cypress-inventory-audit.json).
The report does not replace NRN metadata or supply pavement heights.

Contains information licensed under the
[Open Government Licence - British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61).

### LidarBC gap scan

The [gap scan](../evidence/recovery-20261207/lidarbc-gap-scan.json) uses
the provincial index (EPSG:4326) and the pinned Ottawa-v2 and Calgary
source line. The catalogue releases portal data under the Open Government
Licence - British Columbia. Check each cloud's own terms and datum before
use. No candidate cloud data, metadata PDFs or generated research windows
from this scan are included in the game.

### Metro Vancouver classified LiDAR

The [2022 West Vancouver capture](https://open-data-portal-metrovancouver.hub.arcgis.com/content/e7044067fc2e4e6499558b33030bcd17)
uses EPSG:3157 horizontal coordinates and CGVD28GVRD2018 native heights.
The [Cypress audit](../evidence/recovery-20261207/cypress-metro-vancouver-2022.json)
records the archive identity, selected LAS member, and observation hashes.
Keep the archive ranges and extracted returns offline. The heights have not
been transformed to CGVD2013 or used in the packaged road.

Contains information licensed under the [Open Government Licence – Metro Vancouver](https://open-data-portal-metrovancouver.hub.arcgis.com/pages/Open%20Government%20Licence).

### Calgary route terrain patches

- The offline compiler selects 30 m CanElevation MRDEM ground pixels
  (`EPSG:3979`, CGVD2013 heights) along the Ottawa-v2 prefix and the Calgary
  connector. The acquisition helper fetches only the needed native blocks
  from the version in the
  [source ledger](../assets/geodata/national-elevation-provenance-ottawa-v2.json).
- Adjacent patches share the same source pixels along each edge. The meshes
  use a CGG2013a conversion and a separate local geographic frame for each
  patch. The output manifest records the block digests and carries the
  MRDEM, Copernicus and Open Government Licence attributions.
- The [offline seam check](../evidence/recovery-20261207/calgary-terrain-tools.json)
  compares shared vertices in one Earth-centred frame. It does not establish
  source accuracy or missing highway, deck or tunnel heights. No raw blocks
  or generated Calgary terrain are published with the game.

### National Road Network

- Catalogue: https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f
- Actual download pattern: `https://geo.statcan.gc.ca/nrn_rrn/{province}/nrn_rrn_{province}_GPKG.zip`.
- Acquired 7 December 2026: BC 14.0, AB 17.0, SK 15.0, MB 6.0, ON 18.0, QC 9.0, NB 15.0, PE 22.1. These are source edition numbers, not claims that every surveyed road was updated in 2026. Per-feature `CREDATE`, `REVDATE`, acquisition method and reported accuracy are preserved in the source extracts.
- Horizontal datum: NAD83(CSRS), EPSG:4617. Export uses PROJ's `NAD83(CSRS) to WGS 84 (2)` operation, reported 1 m transformation accuracy, preserving the considerably coarser reported input accuracy. The source origin and transformed origin are deliberately different.
- NRN source selection retains actual line geometry and source feature identifiers; no spline-generated replacement or spatial compression. Source `NID` is not unique across every split segment, so identifiers also include dataset/table and original row ID.
- Archive checksums, exact source editions, bytes and extracted segment counts are in `assets/geodata/national-source-report.json`. Full source archives are reproducible download-cache inputs; selected extracts are checked into this repository.
- NRN REST metadata was accessible; several geometry-query requests timed out. The working acquisition uses the official GeoPackage downloads instead.
- The [Calgary topology](../evidence/recovery-20261207/calgary-town-junctions.json)
  binds exact road-end positions to Alberta NRN 17 `JUNCTION` rows and
  links `BLKPASSAGE` rows by the source road identifier. Both layers use
  EPSG:4617 and come from the same pinned GeoPackage as the road lines.
  Neither match certifies a permitted turn, public access or road height.
- The [first-release crossing scan](../evidence/recovery-20261207/calgary-provincial-crossings.json)
  compares the candidate road line with separately tagged structure lines
  from the pinned BC 14 and Alberta 17 GeoPackages. It keeps each source
  row ID and estimates chainage on the original source line. The scan uses
  no structure or road elevations.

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

The [opening seam observations](../evidence/recovery-20261207/opening-seam-elevation.json)
cover Ottawa-v2 chainage 7,750–9,850 m in native 1 m DTM and DSM. At Cypress
Bowl Road, the NRN bridge line intersects the highway near chainage 8,267.8 m.
The largest centreline difference between the two rasters is 8.57 m at
8,262 m. A visible bridge surface is not the highway below. Both returns
are preserved separately; neither has been adopted as the highway height.
The [provincial bridge inventory check](../evidence/recovery-20261207/cypress-bowl-bmis-02558.json)
and West Vancouver's traffic notice independently identify Cypress Bowl
Road as the upper crossing. The inventory provides a bridge ID and
horizontal alignment, not its deck elevation or the clearance below it.

The [LidarBC point cloud record](../assets/geodata/cypress-bowl-lidar-2025.json)
identifies object `159711`, acquired 26 August 2025. It preserves the source
URL, archive checksum and processing method under the Open Government
Licence - British Columbia. All heights in this comparison use CGVD2013
orthometric metres. Near the packaged road end, 24 ground-classified
returns have a median height of 145.88 m. The packaged reconstruction is
144.91 m there. Within 3 m of the source centreline, the band from 8,264
to 8,272 m contains 571 unclassified returns between 170.74 and 172.05 m
and no ground-classified returns. Ground returns resume on either side.
These measurements do not verify the lower pavement height, deck profile,
or clearance. The compiler reports both constraints without changing
the existing road.

The [approach comparison](../evidence/recovery-20261207/cypress-approach.json)
uses full provincial carriageway lines from the existing BC highway inventory.
From the packaged end to 8,400 m, the sampled Ottawa-v2 line consistently
follows the eastbound record. The line agreement measures distance between
datasets, not geographic accuracy. Each of the 86 station bins on the
visible 343 m approach contains ground returns in all three lateral bands.
This is not a pavement fit or evidence of the full carriageway width.

The adjacent [west cloud](../assets/geodata/cypress-bowl-lidar-overlap-2025.json)
provides a longer overlap. At 27 supported stations, the point-cloud
heights differ from the original 1 m terrain samples by at most 0.067 m.
The largest difference from the packaged reconstruction is 0.971 m at
its east endpoint. Both clouds are from the same 2025 survey.

The [offline ribbon compiler](../tools/geodata/README.md#compile-the-cypress-bowl-research-ribbon)
keeps the raw returns separate from the fitted centre height, grade and
crossfall. It preserves the Ottawa-v2 stations and uses CGG2013a to
convert the fitted heights. The 6 m ribbon represents the fitted band,
not the surveyed width of the highway. It stops at the source section
boundary before the covered span. It does not update the excerpt or
certify a road surface.

The [older NRCan point cloud](../evidence/recovery-20261207/cypress-nrcan-64049.json)
also has no ground-class returns from 8,264 to 8,270 m in that centreline
band. It has eight ground returns in the next two metres. Its header
does not identify a vertical datum, so this check compares counts and
relative heights within the file. It cannot fill the 2025 coverage gap.
The provincial seismic retrofit report describes boreholes at the
Cypress Bowl Road abutments, not a current Highway 1 pavement survey.
Neither the report nor the raw point cloud is redistributed.

The offline [COPC window tool](../tools/geodata/README.md#sample-a-canelevation-copc-window)
uses the existing BSD-licensed laspy dependency's spatial reader. It
checks locally stored files by SHA-256 or remote byte ranges by pinned
object size, strong ETag and per-range SHA-256. Both paths read the file's
coordinate metadata.
The catalogue's general datum description does not override a file
header that lacks a recognized vertical datum. The tool keeps raw Z
and classification in a separate research format. It does not produce
a road mesh or package point clouds in the game.

The [CanElevation index ledger](../assets/geodata/canelevation-copc-index.json)
identifies the licensed GeoPackage snapshot and its NAD83(CSRS98) footprint
coordinates. The [acquisition planner](../tools/geodata/README.md#locate-canelevation-tiles-along-the-calgary-route)
uses the compiler's Ottawa-v2 prefix and Calgary branch. Neither the
index nor its intersection report is used as a road-height source.
The 2026 provincial Cypress Bowl tender references are research leads only.
They have no confirmed redistribution licence and supply no game geometry.

## Rights and required attribution

Both NRN and elevation catalogues identify **Open Government Licence – Canada**, version 2.0: https://open.canada.ca/en/open-government-licence-canada . Its terms were read at acquisition. The licence allows copying, adaptation and redistribution with attribution; it excludes official insignia, endorsement and third-party rights not licensed by the provider. The game uses no government logos or endorsement claims.

Use the attribution stored in each section's `route-manifest.json` in the in-game credits and distribution. `npm run credits:build` collects the lines of all 47 packages, each once, in `src/ui/generated/route-credits.ts`, so the credits name every source from the first kilometre, whichever sections are loaded. They include:

- Contains information licensed under the Open Government Licence – Canada.
- Adapted from Statistics Canada, National Road Network, British Columbia edition 14.0. This does not constitute an endorsement by Statistics Canada of this product.
- The same line for the other provinces of the road: Alberta edition 17.0, Saskatchewan 15.0, Manitoba 6.0, Ontario 18.0, Quebec 9.0, New Brunswick 15.0 and Prince Edward Island 22.1.
- Lane counts, speed limits and stretches of the eastbound carriageway beyond Banff: © OpenStreetMap contributors, Open Database License (ODbL) 1.0.
- Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB).
- Natural Resources Canada, CanElevation MRDEM/HRDEM. MRDEM's required Copernicus WorldDEM-30 credit is retained in the manifest.

The map and modelling code are independent of the licensed input database. No acquired input is claimed to be original game artwork.

## Reproduce

See `tools/geodata/README.md`. Python geospatial versions are pinned. Each output is named by its SHA-256 digest; the runtime rejects size or digest mismatch, invalid coordinates, scale discrepancies and missing source IDs. The live manifest explicitly states `fullRouteComplete: false`.

## Manitoba alternative source for the national seam

The Manitoba 2024 official mainline data was acquired separately for NRN gap analysis: https://open.canada.ca/data/en/dataset/7b5742c6-e34b-505a-ee55-b093ef32e797 . Its original service spelling is `Manioba_Road_Network_2024`; that spelling is preserved in the acquisition URL. Nine source features (Highways 1, 100 and 101) were exported from EPSG:26914 to EPSG:4617. `manitoba-2024-provenance.json` records the exact query, bytes and SHA-256. It remains separate from the production route.

The **OpenMB Information and Data Use License** was read in full at acquisition: https://manitoba.ca/asset_library/en/legal/OpenMB-Information-Data-Use-Licence.pdf . It permits commercial adaptation and distribution with attribution, excludes official insignia/endorsement and unlicensed third-party rights. Required notice: **Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)**. Preserve this notice wherever these data or derivatives are distributed. No current Manitoba enforcement or operational data is acquired.

## National candidate and immutable source archive

`source-archives.json` records exact original-response/extract and deterministic gzip hashes and byte counts for the initial 27 archived snapshots and national candidate. Gzip uses a zero timestamp and no filename. These compressed archives are offline build inputs, not runtime downloads. The largest initial source archive is less than 4 MB; larger subsequent elevation/profile derivatives have separate byte/hash reports. A source's uncompressed hash is never substituted for its compressed file hash.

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

The first-release compiler uses the City of Calgary's [City Boundary
dataset](https://data.calgary.ca/Base-Maps/City-Boundary/erra-cqp9) and the
same Alberta NRN 17 release used by Ottawa-v2. The
[source record](../assets/geodata/calgary-first-release-source.json) pins
the original boundary response, road archive and English GeoPackage.
The Calgary licence permits modification and redistribution with
attribution. Contains information licensed under the
[Open Government Licence - City of Calgary](https://data.calgary.ca/d/Open-Data-Terms/u45n-7awa).
The compiler retains the original boundary and transforms a copy to
EPSG:4617 using the inverse of the named PROJ operation above. It keeps
complete lines that intersect the transformed polygon, including lines
that extend beyond it. The landside connector uses original public-tagged,
source-directed road lines. Neither its junctions nor current public access
have been independently verified. The public airport site supplies context,
not geometry or an interior or airfield layout.

## Starting-grid source support

Audit of actual wheel contacts found that placing the car's centre at chainage zero left its rear wheels beyond the road mesh. `horseshoe-start-support.json` preserves the actual contiguous upstream NRN Highway1 feature (primary index47277, NID `a81bcf94294c11de879f000ea65e52d8`) and fresh HRDEM1m DTM observations. Sixteen metres of physical approach are sampled along that real edge. An explicitly documented 8 m median and constant vertical registration join its reconstructed height to the existing start exactly. `startApproach` carries negative support chainage independently of canonical race points; race length, source path and checkpoints do not move. Width and height retain the source/reconstruction limitations above.

## Ottawa branch and named geographic anchors

The initial shortest directed candidate takes northern Ontario into Quebec at Rouyn-Noranda and never reaches Ottawa. Audit of the required **Capital Run** chapter exposed that mismatch. `national-route-candidate-ottawa-v2.json.gz` is a separate source-backed branch through an actual eastbound Highway417 vertex whose NRN place-name field is **City of Ottawa**. The original candidate remains preserved. The selector coordinate is never inserted into the route: the waypoint is an existing source vertex, every original bend is retained, and no route graph node repeats. Independent source-adjacency, direction and chainage audits pass. This branch measures 5,844,195.535394 m with 60,619 source vertices. Its 16,440 source-unknown direction edges still require independent lane verification.

`national-geographic-anchors-ottawa-v2.json` binds all twelve exact story IDs to named source intervals, province transitions or structure endpoints. It includes eight province intervals, actual structure entrances/exits, 360 source-named settlement candidates and the explicit PEI endpoint. **Capital Run** starts at the first section named City of Ottawa; **Final Escape** starts after both Confederation Bridge source parts, rather than at the provincial boundary within the bridge. Independent tests reject equal-fraction markers and renamed places. The finale envelope is explicitly fictional, has no real airfield identity or inferred access route, and remains unverified for land use, terrain, buildings and collision. Settlement names do not establish service-facility presence.

## National structure observations and profile candidates

Ottawa v2 has a separate complete MRDEM acquisition: 227,702 observations, 451 native blocks, zero missing ground values and corrected geoid conversion. Raster affine transform, dimensions, native band scale/offset and nodata are checked directly from actual COG metadata before sampling.

The official HRDEM catalogue is snapshotted from https://datacube.services.geo.ca/stac/api/collections/hrdem-mosaic-1m/items?limit=100 . NRCan documents native COG reads at https://nrcan.github.io/CanElevation/stac-dem-mosaics/ . `national-structure-observations-ottawa-v2.json.gz` retains 129,170 locations, at most 4 m longitudinal spacing, five lateral offsets and approach anchors. Both DTM and DSM were read from 28 actual COG assets. Source ETags, dates, scale/offset, grids and 1,876 native pixel-block hashes are retained. These observations cover 647 contiguous source structure groups. Complete centreline DSM values exist for 512 of 623 bridge groups plus one unknown-bridge group. Eleven of fifteen tunnel groups have overhead observations; all eight snow sheds lack native1m coverage. Overhead observations cannot establish an occluded road floor.

`national-road-profile-candidates-ottawa-v2.json.gz` contains explicit numeric engineering candidates. Ordinary road candidates use MRDEM ground reconstruction. Exposed bridge candidates use five-wide HRDEM DSM medians. Covered-road hypotheses use actual outside-portal DTM observations and remain blocked for independent floor/clearance evidence. A 45 m median window and 20 m weighted linear-regression radius suppress noise without changing horizontal scale. Both steep ascent and descent, wrong geoid units, missing coverage, overlapping profiles and false production promotion are rejected. Independent endpoint disagreements are recorded before repair. Neither numerical smoothness nor available DSM data certifies surveyed road grades. Targeted native1m observations around measured defects are a separate subsequent evidence increment.

The versioned `national-packages-ottawa-v2` build tiles preserve numeric reconstruction candidates in a distinct field, with profile provenance and blockers. Verified road-surface fields remain null and all production/collision flags remain false. This prevents a roof, water surface, missing source or rejected grade from silently becoming a verified runtime road.

The [second Cypress east bridge fixture](../evidence/recovery-20261207/cypress-second-bridge-fixture.json)
uses LidarBC cloud `159712` (surveyed August 26, 2025; Open Government
Licence - British Columbia), the pinned CanElevation 1 m DSM samples,
and a separately acquired HRDEM ground crop (Open Government Licence -
Canada). The [crop ledger](../evidence/recovery-20261207/cypress-second-hrdem-ground.json)
identifies the raster version, pixel window and checksums. The crop
was replayed on December 9, 2026. Heights use CGVD2013 for source
comparison and the pinned CGG2013a grid to reach the WGS84 ellipsoidal
fixture frame. The grade fit records both survey inputs separately,
including the exact LiDAR window and the owning NRN bridge span.
The 0.12 m rise, shoulder taper, terrain blend and approach
cut/fill are simulation estimates, not observations or a structural
design. The fixture does not change the source or public route files.

The [road section ground audit east of the fixture](../evidence/recovery-20261207/cypress-east-section-ground-audit.json)
uses the existing Calgary grade estimate on NRN geometry and two
pinned 30 m CanElevation MRDEM DTM patches (Open Government Licence -
Canada). The audit compares triangles in one local ellipsoidal
frame. The road and 0.75 m verge are estimates; the DTM records
native bare earth, not pavement or constructed support. No new
survey or runtime asset is included.

The [targeted ground comparison](../evidence/recovery-20261207/cypress-east-1m-ground-comparison.json)
uses two additional crops from the same pinned CanElevation 1 m DTM
under the Open Government Licence - Canada. Both were acquired on
December 9, 2026. Crop bounds, pixel checksums and the shared geoid
are recorded separately from the estimated road. Differences reflect
the terrain products, not just their pixel size.

The [centreline height comparison](../evidence/recovery-20261207/cypress-east-centreline-heights.json)
adds LidarBC tile `160295` (GeoBC, Open Government Licence - British
Columbia) and matching CanElevation 1 m digital surface model crops
(Natural Resources Canada, Open Government Licence - Canada). The
ledger pins both products and the raw cloud acquired December 9, 2026.
All height columns use CGVD2013. The LiDAR column reports ground-class
single-return medians near the mapped centreline. The DSM column
reports the visible surface, which can include vegetation, structures
or traffic. Neither records identified pavement, and the acquisitions
do not establish an independent survey or support geometry.

The [western follow-up](../evidence/recovery-20261207/cypress-east-lateral-heights.json)
adds a Metro Vancouver 2025 orthophoto and a different tile from the
2022 classified LiDAR archive. Both datasets use the Open Government
Licence - Metro Vancouver. The image establishes the position of the
visible carriageway, not road height. The 2022 medians stay in the
native CGVD28GVRD2018 frame: the tool compares height differences
within each cloud from the same reference station, without a datum
conversion or an absolute cross-datum height comparison. Imagery and
point arrays remain offline.

The [second-bridge east-cap audit](../evidence/recovery-20261207/cypress-second-bridge-cap.json)
binds the exact fixture, exposed-road window, MRDEM patches and a
new 200 by 179 pixel HRDEM bare-earth crop. It uses the pinned
CGG2013a conversion and compares all meshes in ellipsoidal local
metres. It reports differences against the published terrain meshes
separately from the trial estimates. The crop and the trial geometry
remain offline.

The [separate east-cap rebuild](../evidence/recovery-20261207/cypress-second-bridge-east-rebuild.json)
uses a larger crop of the same 1 m bare-earth raster. All 116,892
pixels in the earlier bridge crop match their corresponding values in
the expanded crop. The rebuilt fixture retains the earlier LiDAR and
surface-raster deck reference and binds the trial strips by checksum.
The generated terrain cut and fill are game estimates, not surveyed
features.

## Manitoba municipal source polygons and export repair

All 183 current official Manitoba municipal boundaries were acquired from https://open.canada.ca/data/en/dataset/ca91c981-d6ed-edbc-1a03-00808f3d46a7 and its published `MUNICIPALITY/FeatureServer/0` service. Its catalogue declares the reviewed OpenMB Information and Data Use License; required attribution accompanies derivatives.

Strict audit **GIS-004** found that the service's GeoJSON export emits some inner rings as extra exterior shells, incorrectly filling municipal enclaves. Both unmodified GeoJSON and native Esri JSON are retained. Conversion follows the primary Esri specification's clockwise exterior and counterclockwise hole semantics at https://developers.arcgis.com/documentation/common-data-types/geometry-objects.htm . Holes are assigned by containment without buffering, simplifying or shifting source coordinates. Remaining vertex self-touches are normalized only with a tightly bounded area check; unexplained material changes fail. `mb-boundary-topology-audit.json` records all eight findings, hashes and projected areas. A regression confirms that the real Town of Carberry enclave is not filled into North Cypress-Langford.

`manitoba-town-inventory.json` records every complete NRN segment intersecting each of eighteen adopted municipalities crossed by the route: 40,519 road-feature memberships. Entire rural municipal polygons and crossing links are retained without distance clipping. Records without GeoPackage envelopes are handled rather than silently skipped. Source age, current access, unincorporated settlements, amalgamated names, scenery and complete drivable coverage remain open.

## Fine corridor terrain in the executable excerpt

`horseshoe-corridor-ground.json.gz` contains 26,823 actual HRDEM1m observations at unique adaptive mesh vertices, with all 27 native source-block hashes. Immutable `terrain-f50ec39598f67158.json` adds these observations to the MRDEM surroundings. The road's documented development local-frame convention remains unchanged; this does not silently close the local vertical-datum limitation. Source measurements precede the explicitly reconstructed road-clearance cut. Actual collider probes and all-car traversals were rerun against the new package; evidence is in `assets/vehicle-reference-data`, separate from geographic-source certification.

## Native-source refinements and bridge reconstruction (Ottawa-v2 increment)

`national-road-repair-observations-ottawa-v2.json.gz` preserves actual1m DTM/DSM values, source COG metadata and missing states at 308,815 requested locations. The separate `national-road-profile-candidates-ottawa-v2-refined-v1.json.gz` retains the previous profile lineage and bounded source-supported transition changes. It is not verified pavement. `national-structure-supplement-2m-ottawa-v2.json.gz` preserves the distinct actual2m source assets and cell scale; only 72 of 19,451 requested missing1m locations gain valid observations. Native resolution must remain explicit on any future merge.

Confederation Bridge finding GIS-005 preserves `confederation-bridge-cross-sections-source.json.gz`, its official HRDEM raster versions/checksums, the alignment diagnostic JSON/PNG, the failed median-only profile, the height-audit history and the corrected separate candidate. The reconstructed axis comes from the actual unique elevated surface in 1,605 interior cross-sections, supported by 43 measured approach stations. All 1,662 cross-sections and both original shore endpoints remain represented. The raw NRN path and the canonical Ottawa-v2 candidate are not overwritten. The maximum 18.098 m displacement is explicitly a LiDAR-backed road-surface reconstruction, never an expansion of graph reconciliation tolerance. The independent source audit recomputes 12,954.077594 m geodesic length, height/grade support, deck-centre deviation and both approach joins; it rejects the rounded 12.9 km length, incomplete source coverage, water substitutions and uniformly lowered unsupported decks.

Factual design dimensions come from project participant VINCI Construction Grands Projets, [Confederation Bridge](https://www.vinci-construction-projets.com/en/realisations/confederation-bridge/), retrieved 2026-12-07. `confederation-bridge-design-references.json` records the roadway/lane/shoulder/parapet dimensions separately from raster measurements. No third-party photograph, diagram or copied descriptive prose is bundled. The published pier counts use inconsistent wording, so no exact pier inventory is claimed. Published navigation clearance has an unspecified vertical reference and is not used as CGVD2013 deck height. All structure, collision and production-readiness flags remain false.

### Hope opening development preview

The [11-tile development fixture](../assets/geodata/hope-opening/fixture-hope-opening/world/route-manifest.json)
preserves the local second-bridge prototype through 15,403.290455 m.
The manifest includes credits for Statistics Canada NRN BC 14.0, CanElevation
and LidarBC. The [bridge checks](../evidence/recovery-20261207/hope-next-bridge.json)
pin the source archives, lateral height observations, approach joins and
estimated support. The prototype uses a local research script that still
needs integration into the reproducible bridge compiler. The packaged
fixture is retained for repeatable driving tests and local preview only.
No raw point clouds are included. The release directory stays separate.

## Hope development drive

[Drive manifest and terrain lineage](../assets/geodata/hope-drive/report.json)
bind the [offline chapter alignment](#offline-horseshoe-bay-to-hope-route)
to seven grade tiles, the signed opening approach and the native
CanElevation MRDEM terrain manifest. The packaged drive retains the
Statistics Canada NRN polyline and real metre chainage. Earthworks,
shoulder widths and estimated grades are reconstructions. No added
station is a new observation. The opening terrain is reused for startup,
the opening sign and service props. The streaming tiles supply the
actual colliders and ground heights for the preview trees.

Roadside trees use procedural foliage cards (the original three coastal
conifers plus western hemlock and four broadleaf species). The kind of
planting per stretch and side (coastal forest, urban belts, suburban
deciduous, rural woodlots, open farmland, Sumas Prairie, valley forest,
the Fraser riverbank) is **modelled**: judged from satellite imagery
viewed as a visual reference only (Google Maps, 2026-12-12), with
stretch limits at municipal boundaries already in the repository. No
tree, field or forest edge was traced or copied. Individual tree sites
are procedural (seeded per 100 m of chainage); water spans under bridges
are modelled. Each trunk extends 30 cm into its terrain triangle. No
tree inventory, forest boundary or land use is inferred from the DTM.
See [ROADSIDE-VEGETATION.md](ROADSIDE-VEGETATION.md).

The compiler inserts midpoints on legs over 12 m and samples a symmetric
Gaussian along the estimated profile with 18 m standard deviation and
54 m radius. Reflecting both endpoints preserves their elevations. No
roof or raw riverbed elevation enters this adjustment. Source approach
and portal grades remain estimates. The starting support extends 16 m
behind zero and shifts uniformly to join the estimated grade. It adds
no race distance.

Terrain heights come from the pinned 30 m DTM patches, with their
CGG2013a conversion. The compiler intersects each opening-frame vertical
with the interpolated ellipsoid surface to account for curvature. It
triangulates the surrounding grid and shoulder samples together and
cuts intersecting ground below pavement. The maximum cut includes
covered roads. This development treatment leaves open cuts and
requires separate structural and clearance review. The source-based
opening with detailed LiDAR fits remains a separate package.

## Highway 1 cross-section and lane counts (Hope drive)

The NRN gives one carriageway width per segment (9.2 m reads as two lanes, 12.8 m as three).
The supplied December 2026 patch reports a comparison with
[OpenStreetMap](https://www.openstreetmap.org/copyright) tags and a visual
check in Google Maps. The patch includes no imagery. The following notes
summarize that report. The integration tests check the implemented dimensions
and driving behaviour. The precise road boundaries, tapers, shoulders and
barrier positions remain estimates pending independent geographic review.

- Upper Levels (Horseshoe Bay to Taylor Way): OSM way 45505430 `lanes=2`, `oneway=yes`,
  `shoulder=yes`, 90 km/h; the NRN width already gives two lanes. Kept.
- Horseshoe Bay junction (Exit 3): OSM way 56984999 `lanes=3` with an exit lane; NRN 12.8 m
  near the terminal already gives three. Kept.
- Burnaby (Grandview to Cape Horn): OSM way 1276122679 at Sprott St `lanes=5` (four through
  lanes, the leftmost HOV, plus an exit lane), 90 km/h, lit. NRN gave three. Now four.
- Port Mann Bridge: five lanes each way. NRN gave two (7.2 to 9.2 m). Now five.
- Surrey and Langley to 216 Street: OSM way 475249195 `lanes=4`, leftmost HOV, 100 km/h;
  imagery at 208 Street shows four lanes and full shoulders. NRN gave two. Now four.
- Langley east of 216 Street (OSM way 60521737 at 240 Street, `lanes=2`, 100 km/h) through
  the Fraser Valley to Hope: two lanes each way, with three through Abbotsford where the NRN
  width already gives three. Imagery at Young Road, Chilliwack, shows two lanes, a concrete
  median barrier and full outside shoulders. Kept.

Lane counts are kept in `tools/corridor/hope-highway-1.json` with their evidence and
applied at load time by `src/world/highway-lanes.ts` (with 180 m tapers) from the generated
module; see [corridor tools](CORRIDOR-TOOLS.md).
no source file or hash changes. The cross-section in `src/world/carriageway.ts` adds a 3.0 m
paved outside shoulder, a 1.2 m paved median shoulder and 1.0 m of gravel rounding, as a
development estimate. Lane counts from OSM are used under
the ODbL with attribution in the in-game credits (© OpenStreetMap contributors).

### Modelled corridor shape (Hope drive)

These corrections are computed at load time from the published package. No source file or
hash changes, and the published package stays available as `route.source`.

- **Rounded centreline (modelled).** NRN vertices are joined by straight chords, which made
  a kink every few metres. Each kink becomes a circular arc moving the apex at most 1.5 m,
  and chainage is kept at every station. One digitising jog at km 24.693 to 24.710, where
  two vertices between bridge decks step 8 m sideways and back, is replaced by a smooth
  blend. The scoring point and the route ends are not moved.
- **Other-direction carriageway (modelled).** Highway 1 is divided from Horseshoe Bay to
  Hope, but the package has one centreline. The other direction is drawn as a mirror of
  this one across the concrete median barrier, with the same lane count, paint and paved
  shoulders. Across a grass median (`medianSections`) it moves out by the median width.
  Where the real carriageways split apart or run at different heights this is not yet
  modelled. It is not drawn in tunnels or past the finish.
- **Road paint (modelled).** Lines are 15 cm wide; lane lines are 3 m of paint every 12 m,
  phased on route chainage so they continue across tile joins. These are typical Canadian
  freeway values; no BC specification was retrieved to source them. Paint is draped on the
  installed pavement triangles 1.5 cm above the surface.
- **Water under bridges (modelled).** `waterCrossings` in
  `tools/corridor/hope-highway-1.json` places water under five route bridges. The bridge spans
  are NRN structures; water extent and level come from the lowest, flat MRDEM ground under the
  deck (level = that ground + 0.3 m, CGVD2013; geoid height from the route tiles). Names come
  from each crossing's location; OpenStreetMap could not be queried for water polygons, so
  extents, levels and the pier-free main spans (Port Mann 470 m, Second Narrows 335 m, centred
  on the water) are modelled. Piers and deck depth are generic, not surveyed.
- **Interchanges and overpasses (modelled).** `interchanges` in
  `tools/corridor/hope-highway-1.json` places nine diamond interchanges (exits 66, 73, 90, 95,
  104, 109, 129, 135, 138). Exit numbers, names and approximate kilometres come from the
  Wikipedia exit list for BC Highway 1; the gore chainages are where the NRN eastbound line
  splits into new segments near each exit, taken as the ramp junctions. OpenStreetMap
  junction and bridge data could not be queried from this environment, so the westbound
  ramps (mirrored about the crossroad), ramp shapes, a right-angle crossroad drawn over the
  highway at every exit, 5.4 m clearance, deck, wing walls, median pier and abutments are
  modelled, not surveyed. Real interchanges at some of these exits are partial cloverleafs or
  have the crossroad under the highway.
- **Median (modelled, partly sourced).** A concrete barrier is the default. Imagery shows one
  through Burnaby, Surrey, Langley and at Young Road in Chilliwack. `medianSections` in
  `tools/corridor/hope-highway-1.json` lists the Fraser Valley grass medians: Aldergrove
  (264 St to Mt. Lehman Rd; the 2023 BC Ministry discussion guide for the 264 St to
  Highway 11 widening describes soil berms in the median that the widening removes),
  Sumas Prairie to Lickman Rd, east of Young Rd to Bridal Falls with a cable barrier (a
  Fraser Valley Today report of August 2025 on cable median barrier repairs between Young
  and Annis roads; TranBC on BC's first cable barriers near Harrison Hot Springs and
  Chilliwack), and Bridal Falls to Hope. OpenStreetMap geometry could not be queried, so
  every width (14 m between inside paved edges), every section end, the swale shape and
  where the cable barrier stops are modelled. The 216 St to 264 St widening (lanes added in
  the median, under construction in 2026) is drawn with the concrete barrier.
- **Open roadside (modelled).** `roadsideSections` marks the Aldergrove, Sumas Prairie and
  east Chilliwack-Rosedale farm stretches as open shoulder to ditch: no guardrail is drawn
  on fills there, only bridge parapets. Ditches and farm fences themselves are not drawn.

## Water of the sections beyond Banff

[SECTION-WATER.md](SECTION-WATER.md): outlines from the sections' saved OpenStreetMap answers (fetched 25 December 2026,
[OSM-ROADSIDE.md](OSM-ROADSIDE.md); © OpenStreetMap contributors, ODbL 1.0), levels and the sea at the Confederation Bridge from MRDEM through the terrain packages
(Open Government Licence - Canada). Bed depths, silt colours and the clearance to roads and decks are **modelled**.

## Roadside land use, water and buildings (Horseshoe Bay to Banff)

[OSM-ROADSIDE.md](OSM-ROADSIDE.md) describes the pipeline in full.

- **OpenStreetMap (sourced, fetched 22 December 2026).** `scripts/osm/fetch-roadside.mjs` saves Overpass
  answers for a 450 m corridor around the packaged centreline; each file records its query,
  endpoint, request time, OSM database timestamp and response SHA-256. Land-use classes,
  water and building footprints compiled from them are © OpenStreetMap contributors, ODbL 1.0.
  The class-to-profile mapping, sampling bands, smoothing and heights by building type are
  **modelled**. All seven sections were fetched from overpass-api.de: 161 answers, database
  timestamps 21:31 to 23:21 UTC, 5,979 buildings used. No contributor names or ids are in them.
- **NRCan building footprints, West Vancouver (sourced).** The whole-town selection of
  [TOWN-BUILDINGS.md](TOWN-BUILDINGS.md) is converted from NAD83(CSRS), EPSG:4617, with
  PROJ's `NAD83(CSRS) to WGS 84 (2)` operation (EPSG:1946, 1 m stated accuracy; implemented
  in `scripts/osm/roadside-common.mjs`, equal to pyproj within 0.1 mm) and cut to footprints
  whose centroid is 16–240 m from the route. Heights are the
  source's LiDAR `heightmax`, clamped to 2.5–60 m. Open Government Licence – Canada.
  Flat roofs, wall and roof colours, the 0.5 m sink and the placement clearances are
  **modelled**. The source's Poor/Fair quality classes and 2016–2019 dates apply.
- **NRCan building footprints along Highway 1 (sourced, 22 December 2026).** The same
  national dataset and version, read in full by `tools/geodata/acquire_corridor_buildings.py`:
  whole footprints whose centroid is within 300 m of the Hope drive (14,940 beyond the West
  Vancouver file) and of the Hope to Cache Creek section (2,078), converted and placed as above.
  The dataset has none near the highway from Cache Creek to Banff.
  `assets/geodata/town-buildings/corridor-buildings-inventory.json` records the source version,
  hashes and counts. Open Government Licence – Canada.
- No imagery of any kind is used for this; no geometry is traced.

## Highway 1 beyond Hope (development legs)

`scripts/hwy1/build-leg.mjs` (geodesy `geo.mjs`, MRDEM reader `mrdem.mjs`) writes one
leg as a development world package (`report.json` beside it records every input).

- Alignment: NRN national route candidate ottawa-v2
  (`assets/geodata/national-route-candidate-ottawa-v2.json.gz`, SHA-256 pinned in the
  builder), between candidate knots; densified to 12 m. Stubs under 6 m beside a bend
  are dropped where the chord stays within 0.3% of the chainage. Corners are rounded
  as on the Hope drive (`smoothCentreline`), except where that would break the 0.5%
  chainage scale.
- Road heights: `national-road-profile-candidates-ottawa-v2-refined-v1.json.gz`
  (MRDEM/HRDEM ground reconstruction, unverified). Modelled: a dynamic-programming
  fit (12 m stations, truncated absolute error, grades at most 8.5%); bridges,
  tunnels and snowsheds and any stretch the fit leaves more than 6 m from the
  candidate become straight grades; 18 m Gaussian vertical curves.
- Ground: CanElevation MRDEM 30 m DTM (CGVD2013), read by HTTP range request from
  the pinned public COG (ETag and size checked, tiles hashed in `report.json`),
  plus the geoid separation carried by the profile. Terrain is closed over tunnel
  stations at least 8.7 m above the pavement (modelled). Terrain reaches up to 720 m
  beyond the shoulder (360 m on the Hope drive) so the far canyon wall is drawn;
  inside curves and near other parts of the road it is shortened, so it never folds.
- Lanes: `tools/corridor/hope-calgary-highway-1.json` (NRN NBRLANES, not checked
  against imagery), placed by coordinates; passing-lane spans over 3.5 km are not
  used (modelled). Lane width 3.6 m, 1 m paved shoulders, no-passing paint: modelled.
- Hope to Cache Creek: candidate chainage 171,274.73 to 364,129.48 m, 192.85 km.
- Canyon ground cover, planting and rivers (round 5): `tools/scenery/hwy1-hope-cache-creek.json`
  and `tools/vegetation/hwy1-hope-cache-creek.json`, compiled by
  `npm run scenery:build` / `npm run vegetation:build`. The five zones (wet coastal
  canyon to Yale, canyon walls to Boston Bar, interior Douglas-fir to Kanaka Bar,
  Ponderosa pine and bunchgrass past Lytton, sagebrush steppe toward Cache Creek)
  are **modelled** from the published BC biogeoclimatic zone descriptions (BC
  Ministry of Forests BEC zone map and Thompson region habitat pages); no land
  cover, forest edge or rock outcrop was traced. Rock, talus and road cuts follow
  the terrain's own slope (modelled thresholds). River runs and sides were read
  from the streamed terrain (the Fraser east of the road to Alexandra Bridge, then
  west; the Thompson west of the road to Spences Bridge, then east); the water
  level every 60 m is derived from that MRDEM terrain (level filled to the modelled
  river width above the lowest point, never rising downstream, at least 7.5 m
  below the road) and is **modelled**, not a gauged level. Past about km 164.5 the
  Thompson lies beyond the terrain's 720 m reach and is not drawn.
- Cache Creek to Kamloops: candidate chainage 364,129.48 to 448,378.52 m, 84.25 km
  (`tools/hwy1/cache-creek-kamloops.json`). Divided from about 72.1 km to the end
  (corridor survey freeway/four-lane-divided spans). In those spans the candidate
  follows the westbound NRN carriageway; the builder finds the other NRN
  carriageway 6 to 32 m to the right (`national-tch-source.geojson.gz`, parallel
  within 30 degrees), takes a running median of that offset, tapers it over 240 m
  and moves the line onto the eastbound carriageway (mean 13.7 m, at most 28.6 m;
  recorded in `report.json`). Profile and geoid are still read at the original
  candidate chainage. The opposite carriageway and median barrier are mirrored
  (modelled), as on the Hope freeway.
- Vegetation: `tools/vegetation/hwy1-cache-creek-kamloops.json`. Species mix
  (big sagebrush steppe, ponderosa pine parkland, bare lakeshore) is modelled from
  the Bunchgrass and Ponderosa Pine biogeoclimatic zones of the Thompson valley;
  the stretch limits are placed by chainage, not mapped. The ponderosa pine and
  big sagebrush cards are the same procedural, original cards as on stage 1.

- Kamloops to Banff, four sections built on 21 December 2026 with the same builder
  (`tools/hwy1/<id>.json`, `node scripts/hwy1/build-leg.mjs --stage <id>`), each starting on
  the exact candidate knot where the one before ends, 495.6 km in all:
  kamloops-salmon-arm (448,378.52 to 559,009.93 m, 110.6 km, to 300 m past the Highway 97B
  junction), salmon-arm-revelstoke (to 657,658.54 m, 98.7 km, past the Meadows-in-the-Sky
  Parkway), revelstoke-golden (to 806,272.27 m, 148.6 km, past the Golden interchange, exit
  780) and golden-banff (to 943,958.70 m, 137.6 km, 300 m past the Banff Avenue interchange).
  Same sources as above (NRN alignment and structures, ottawa-v2 refined road profile,
  MRDEM-30 ground, corridor survey lanes and divided sections), all under the Open
  Government Licence - Canada; no OpenStreetMap, imagery or Google data.
  - Divided sections the survey lists but the NRN edition still shows as one centreline
    (four-laning built since: Chase; west of Revelstoke at Clanwilliam; several projects east
    of Revelstoke) keep the NRN line, with the opposite carriageway mirrored on the left
    (`dividedCarriageway.unmatched: keep-line`, listed as `keptOnSourceLine` in each
    `report.json`). In Banff National Park the other carriageway is searched up to 70 m away
    (grassed medians of about 20 to 30 m in the survey).
  - Park Bridge over the Kicking Horse River (2007) is not coded in the NRN; the stage file
    names it from the corridor survey (`corridorStructures`), so its stations are a bridge and
    the profile fit spans it as a straight deck instead of following the gorge floor 90 m below.
    The Kicking Horse Canyon Phase 4 realignment (2024) is not in the NRN edition either; the
    stage follows the older alignment there.
  - Far terrain (`farTerrainM`): beyond the 720 m near terrain, seven coarse columns out to
    5 km from the shoulder (MRDEM-30), so the valley walls and peaks across the valley are
    drawn. Far rays leave along a direction averaged over about 1.2 km of road; they stop
    halfway to other parts of the road and short of the centre of curves, and rows whose far
    terrain would fold over are cut back (counted in `report.json`). About half the rows
    reach beyond 2.5 km. Modelled reach; the ground itself is MRDEM.
  - Vegetation (`tools/vegetation/hwy1-<id>.json`) and ground cover
    (`tools/scenery/hwy1-<id>.json`) are modelled from the corridor survey's scenery zones
    (BC and Alberta biogeoclimatic zones as generally mapped), placed by survey kilometre.
    New procedural, original tree cards: Engelmann spruce, subalpine fir, lodgepole pine,
    trembling aspen and paper birch. Ground above a typical tree line is alpine meadow
    (about 1,950 to 2,300 m by range) and gentler ground above a typical snow line is snow
    and ice (about 2,350 m in the Selkirks to 2,750 m in the Bow Valley); steep faces stay
    rock. These heights are typical values, not mapped glacier or tree-line outlines.
    River and lake sides were read from the deepest ground of each section's terrain
    (South Thompson, Shuswap Lake, Eagle River, Illecillewaet, Beaver, Columbia, Kicking
    Horse, Bow); levels are derived as for stage 1 and widths are estimates.
  - Buildings and land use: OpenStreetMap (ODbL 1.0) through `tools/osm/hwy1-<section>-roadside.json`,
    not fetched yet (docs/OSM-ROADSIDE.md). NRCan's building dataset has no footprints here.
  - Not in these sections yet: fuel stations,
    interchange ramps, checkpoints and the race leg list (the game is moving to one stage
    from Horseshoe Bay).

- Banff to Borden-Carleton, forty sections built on 24 December 2026 (`tools/hwy1/<id>.json`, orders 7 to 46,
  `node scripts/hwy1/build-leg.mjs --stage <id>`), 943,958.70 m to 5,844,050 m of the ottawa-v2 candidate, 4,901.1 km
  in all. Same alignment, refined road profile and MRDEM-30 ground as the sections before Banff, and the same builder.
  These stages carry `"surveyedCorridor": true`: the Horseshoe Bay to Calgary corridor survey ends at Calgary, so each has
  a survey of its own (`tools/corridor/hwy1-<id>.json`) made from data, not by hand, by
  `tools/geodata/build_east_corridor.py` (see "Making the surveys again" below). `scripts/hwy1/surveyed-stage.mjs`
  holds the builder's extra steps; nothing in it runs for the sections before Banff.
  - **Survey.** Lanes, divided sections, passing lanes and speed limits come from OpenStreetMap way tags (lanes, oneway,
    maxspeed; © OpenStreetMap contributors, ODbL 1.0) read along the planned line and from the road segments of the National
    Road Network (`national-tch-source.geojson.gz`: Alberta 17.0, Saskatchewan 15.0, Manitoba 6.0, Ontario 18.0, Quebec 9.0,
    New Brunswick 15.0, Prince Edward Island 22.1; Open Government Licence - Canada); structures from the network's
    structure codes. All of it is marked modelled: no span was checked on the ground, and a stretch without a speed tag
    takes the value before it. Median widths are the measured distance between the two carriageways' centre lines less
    lanes and shoulders, smoothed, 1.1 to 70 m; inside a bend they are narrowed so the mirrored carriageway keeps a radius.
  - **Eastbound line.** Where the candidate runs on the westbound carriageway (19 stretches, most of Manitoba and the
    autoroutes in Quebec), the line is moved to the eastbound one, `assets/geodata/national-eastbound-line-v1.json.gz`.
    Its ground heights are corrected by the difference of the terrain under the two lines.
  - **Repairs of the line.** 135 sideways jogs where two digitised pieces of road meet a few metres apart are eased over 50
    to 170 m (at most 12 m of shift, listed as `jogs` in each `report.json`), and 54 street corners drawn as a
    single vertex are rounded to about 32 m radius (`corners`): Winnipeg, Kenora, Thunder Bay, Cochrane, North Bay,
    Mattawa, Aulac and the Port Elgin roundabout.
  - **Structures with heights of their own.** The Confederation Bridge deck follows the project's lidar-backed
    reconstruction (`confederation-bridge-reconstruction-candidate.json.gz`), 12.95 km from 11.8 to 58.6 m above sea level.
    The Louis-H.-La Fontaine tunnel's dip under the St. Lawrence (to 14.5 m below sea level) is modelled: its profile is
    not in open data. Neither is a surveyed profile. One structure code is cleared: the network calls an underpass in
    Calgary (km 1,053.3, 88 m) a tunnel.
  - **Ground outside MRDEM.** Open sea and the United States have no pixels; they take the nearest ground (Edmundston to
    Grand Falls, along the border; counted as `filledGround`).
  - **Roadside.** A guardrail stands where the ground beside the road falls more than 3 m; the rest is open
    (`corridor.roadsideSections`, 77 to 100% open by section). Modelled from MRDEM, not an inventory.
  - Checked over all forty (`tests/surveyed-stage.test.ts`): one continuous road, no folded step, no grade above 8.6%.
    At 150 km/h the vertical acceleration stays below 0.3 g.
  - Place names of the checkpoints: Canadian Geographical Names Database (Natural Resources Canada, Open Government
    Licence - Canada), each community projected onto the road.
  - **Making the surveys again.** `python tools/geodata/build_east_corridor.py check` works out all 40 surveys, the 40
    stage files and the eastbound line from the inputs below and compares them byte for byte with the committed ones;
    it needs Python with numpy, takes under a minute and asks nothing of the network. Its steps are in
    `tools/geodata/east_corridor/`: the map's ways along the line, the other carriageway, the offsets that put the line
    on the eastbound one, lanes, speeds and divided stretches, where the sections end, the surveys, and the entries of
    the leg list (whose road names and the race's finish line were set by hand afterwards).

    | Input | Asked for | SHA-256 |
    | --- | --- | --- |
    | `national-route-candidate-ottawa-v2.json.gz` | in the repository before | `69997be4e39e74b1784a4279cd2255858acf6b10966f1119d641d0103bf11d7a` |
    | `national-tch-source.geojson.gz` | in the repository before | `6e1ccaa67616532a6146db078c755a5aaaff71b83730fff258dede653412ab1e` |
    | `east_corridor/sources/osm-valhalla-answers-v1.json.gz` | 24 December 2026, 22:41 to 23:03 UTC | `8000547fdbee509ec431af4ba5a11da2d6fb5d87f57702a152ceb7b6614ffea4` |
    | `east_corridor/sources/geographical-names-v1.json.gz` | 24 December 2026, 22:53 to 23:03 UTC | `703702980e2b0de6a54357c89823e190006b67644001ee117355c64c25fdc341` |

    The first of the two new files holds the 111 untouched answers of the OpenStreetMap routing server
    valhalla1.openstreetmap.de (Valhalla, run by FOSSGIS e.V.): the tags of the ways along the planned line and along the
    moved line (`trace_attributes`), and 17 drives along the eastbound road where the national source has a hole
    (`route`), the longest through the Whiteshell in Manitoba (km 2,506.8 to 2,526.6 of the candidate). The server does not
    say which day's map it answers from. The second holds the 2,069 names within 4 km of the road that the names service
    of Natural Resources Canada (geogratis.gc.ca) listed, without the outlines of municipalities (78 MB) that came with them.

### Race sections and their checkpoints

`tools/legs/highway-1-legs.json` lists the sections of the one race stage; `scripts/race-legs.mjs` checks it
against each leg's world and places its checkpoints (see RACE-ROUTE.md).

- Kamloops to Banff (22 December 2026): Pritchard, Sorrento, Sicamous, Revelstoke, Golden, Lake
  Louise and Castle Junction and the section lines (Highway 97B east of Salmon Arm,
  Meadows-in-the-Sky Parkway, Golden exit 780, Banff Avenue exit 69) are corridor survey
  junctions (about +/-0.3 km); Monte Creek, Chase, Salmon Arm and Field are its fuel
  communities; Eagle Pass (modelled: highest terrain sample), Rogers Pass and Kicking Horse
  Pass (checked) are its passes. All projected onto the section by position.
- Fuel stops from Savona to Lake Louise (`tools/fuel/hwy1-<section>-stations.json`): the
  survey's fuel communities projected onto each section; stations not checked one by one
  (Revelstoke, Golden and Field communities checked in the survey). Savona's stop is moved
  150 m off the Deadman River bridge approach. No fuel between Revelstoke and Golden (survey
  fuelGaps, Parks Canada).

- Banff to Borden-Carleton (24 December 2026): communities of the Canadian Geographical Names
  Database (Open Government Licence – Canada), projected onto the section by position; the
  section lines at the provincial borders are where the next province's road network begins.
- Road names (`roadName`, `roadChanges`): the route numbers of the National Road Network
  (`assets/geodata/national-tch-source.geojson.gz`); tests/race-country.test.ts compares them
  along the whole road. The Quebec edition still numbers part of Autoroute 85 as Route 185; the
  game says Autoroute 85 throughout.
- Regions, story chapters and regional temperatures (src/race/weather.ts) are modelled.

- Lytton (Highway 12 junction), Spences Bridge (Highway 8 junction) and the Cache
  Creek finish (Highway 97 junction): corridor survey junctions
  (`tools/corridor/hope-calgary-highway-1.json`, Wikipedia list of Highway 1
  intersections, about +/-0.3 km), projected onto the leg by position.
- Boston Bar: the survey's fuel community (checked there).
- Yale: BC Geographical Names (Province of British Columbia, Open Government
  Licence - British Columbia), community position 49 33 44 N, 121 25 50 W (the
  approximate population centre), 84 m from the road.
- Walhachin and Savona (stage 3): BC Geographical Names (Province of British
  Columbia, Open Government Licence - British Columbia), read 2026-12-13: Walhachin
  50 45 15 N, 120 59 23 W (approximate population centre, north of the Thompson,
  about 1.07 km from the road), Savona 50 45 10 N, 120 50 33 W (87 m from the road).
- Kamloops finish (stage 3): corridor survey junction Columbia Street, Sagebrush
  interchange, exit 369 (about +/-0.3 km), projected onto the leg by position.
  Stage 3 has no fuel stops: the survey lists Savona and Kamloops as fuel
  communities but their stations are not checked.
- Fuel stops (`tools/fuel/hwy1-hope-cache-creek-stations.json`): the survey's fuel
  communities; positions along the road and the stop beside the shoulder are
  modelled. Lytton and Spences Bridge stations are not checked.
- The start grid 15 m into the leg (`gridM`), the 90 km/h road speed used by the
  AI and the two-way traffic lanes are modelled.

## Route time zones

`src/world/time-zones.ts` chooses the HUD clock's zone from the player's
longitude (D12, G13; 08-GRAPHICS asks for time-zone labels).

- **British Columbia Pacific time — sourced.** Province of British
  Columbia, "B.C.'s new time zone (Pacific time)", www2.gov.bc.ca, read
  12 December 2026: the clock change of 8 March 2026 was the last one, and
  Pacific time is UTC-7 all year. The module applies UTC-7 from
  2026-03-08 10:00 UTC itself, so browsers whose time-zone database
  predates the law still show the right time; earlier dates use the
  browser's `America/Vancouver` rules. Glacier National Park is on Pacific
  time (Parks Canada, Glacier National Park "Hours of operation" page).
- **Everything east of Glacier National Park — modelled.** The BC page
  says Golden and the southeast stay aligned with Alberta. The longitude
  where Highway 1 crosses that line is modelled. A September 2026 news
  report says Golden council voted for permanent time; the report is
  inconsistent about which zone, so it is not applied. Which zone the
  other provinces keep (Saskatchewan's all-year Central standard time
  among them) is general knowledge, not a cited law. The boundaries of
  Saskatchewan (110.0055° W), Manitoba (101.4473° W) and New Brunswick
  (68.4845° W) are the longitudes where that province's National Road
  Network data begins on the highway. The Ontario Central/Eastern line
  on Highway 17 (90.6° W, between English River and Upsala, km 2,941 of
  the race) is modelled and unchecked: Upsala keeps Eastern time although
  it lies west of the 90th meridian.
