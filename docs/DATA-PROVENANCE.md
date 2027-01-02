# Data provenance and geographic reconstruction

## Acquired inputs

The game contains no Google Maps, Google Earth, Street View or commercial game assets. It uses no paid APIs or runtime government-service proxy. Geographic downloads are offline preprocessing inputs. The browser uses checked, same-origin immutable packages.

### Land from above on the maps

`scripts/satellite-map.mjs build` paints `public/map/land-*.webp` from the far terrain and the mountain tiles described below, with the code the game paints closer squares with
(`src/ui/satellite-paint.ts`). No outside imagery is used. The generated module holds the sum of both lists of tiles, and the tests fail when they change.

### Far terrain (distant mountains)

`scripts/far-terrain.mjs fetch` downloads zoom-9 Terrain Tiles (terrarium PNG, AWS Open Data) around every leg of the drive present in `assets/geodata` (Horseshoe Bay to Banff) into `artifacts/temp/far-terrain/`; `build` resamples them bilinearly into 0.75° x 0.5° tiles of 0.006° x 0.004° Int16 samples (metres above sea level, sea and lakes clamped to -2 m), keeping each tile that comes within 115 km of the route, in `public/art/far-terrain/`, and writes their hashes and the attribution to `src/render/generated/far-terrain.ts`. In Canada these tiles come from the Canadian Digital Elevation Model (Natural Resources Canada): contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada); south of 49 N from USGS 3DEP; SRTM courtesy of NASA. The game converts sea-level heights to the route's ellipsoidal frame with the median difference along the route itself (about -17 m, the geoid). The tiles are only drawn beyond the streamed corridor and are not used for driving or collision.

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
- Port Mann Bridge: five lanes each way in total, three through plus two separate collector lanes. The NRN gave two (7.2 to 9.2 m); the source-supported game model now uses three through lanes and two mapped collector lanes, rather than drawing both five main lanes and the two collectors.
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
- **Both carriageways.** The package has one centreline, surveyed along the westbound road
  from Vancouver to Hope. The game drives the mapped eastbound road there and draws the other
  direction on its own mapped line (© OpenStreetMap contributors, ODbL 1.0), with the package's
  own heights. Km 0–2 and the last kilometre at Hope keep a mirrored carriageway (modelled).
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
    baked package retains it. See the Golden eastbound correction below for the loaded line.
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

## Land, water, streets, railways, poles and farther buildings (Horseshoe Bay to Banff)

[SURROUNDINGS.md](SURROUNDINGS.md) describes the pipeline and lists every rule that is modelled.

- **OpenStreetMap (sourced, 23 December 2026).** Geofabrik's British Columbia and Alberta extracts, cut to
  1.5 km each side of the route by `tools/surroundings/surround.py` and `roadside.py`, which the owner ran in
  Google Colab. SHA-256 of the two results: `4c3a481fd1a76bef8a456f68b7e19c4d849a01da32c1899a747bbf0b392cd40f` and
  `fa8998c2fd533365b5900fd67e7417d31a3092fc131628d14cc5b543a876f7bf`. They are not in the repository. The land
  cells compiled from them (`assets/geodata/*/world/land`) are a derived database, © OpenStreetMap contributors,
  ODbL 1.0, credited in the game. No contributor names or ids are in them.
- **Modelled:** the crop of a field that the map does not name, pole and lamp spacing, filled-in houses, parked
  cars, trains, animals, fences along the highway, season colours and regional weather.
- **Google Street View (looked at only).** Used on 23 December 2026 to see what stands beside the road at about
  thirty places. Four stretches of pole line got their side from it (`SEEN_POLES`). No image, position or outline
  was saved or traced.
- **Railways, makers and brands:** none is named or copied. Rolling stock has invented shapes and colours.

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
- **Golden and Area A — sourced time rule, modelled boundary.** The Town of
  Golden's [22 September 2026 decision](https://www.golden.ca/town-hall/news-notices/council-reconsiders-supports-permanent-mountain-daylight-time-utc-6-golden)
  superseded its earlier UTC-7 plan. Its [29 October 2026 notice](https://www.golden.ca/town-hall/news-notices/no-time-change-weekend-golden)
  confirms Golden and Area A stayed on UTC-6 instead of changing clocks
  on 1 November. The module fixes the offset from 2026-11-01 08:00 UTC,
  including on devices with obsolete time-zone databases. The exact
  Highway 1 boundary east of Glacier National Park remains modelled.
- **Alberta — sourced time rule, modelled boundary.** The [Government of
  Alberta](https://www.alberta.ca/albertas-new-time-system-abt) confirms
  that the province uses year-round UTC-6, officially Alberta Time (ABT),
  starting 1 November 2026. Apply the offset and HUD label from the
  cancelled 02:00 MDT change (08:00 UTC) regardless of device tzdata.
- **Further east — modelled boundaries.** Saskatchewan's all-year
  Central standard time, Manitoba, the Ontario Central/Eastern line on
  Highway 17 and Atlantic time still need exact boundary sources. The
  current longitude bands remain estimates.

## Roadworks and junctions for the scenes (23 December 2026)

- **Real projects.** Four stretches in `src/world/road-scenes.ts` (`REAL_WORKS`) follow public notices of the Province of British Columbia, read on 23 December 2026: the Fraser Valley Highway 1 Corridor Improvement Program, spring 2026 update (264 Street to Mt. Lehman Road; west of Clearbrook Road to east of McCallum Road), and the Highway 1 Kamloops to Alberta travel delays page, updated 16 November 2026 (R.W. Bruhn Bridge and approaches; Selkirk). Only the place and the kind of work are used, to about 1 km. No text, drawing or picture is copied, and the layouts are modelled.
- **Junctions.** `src/world/junction-spans.ts` lists where exits, ramps and side roads are, worked out once from data already in this repository: OpenStreetMap `highway=motorway_junction` nodes (ODbL 1.0, as attributed above), the exit list of `src/world/road-signs.ts` and the corridor surveys in `tools/corridor`.
- **Everything else** (crashes, machines, vehicles, signs) is invented and drawn by the game's own code. No real company, police force or ambulance service is shown.

## Highway 1 road signs

`tools/signs/highway-1-signs.json` holds facts about the eastbound road signs of
Highway 1 in British Columbia: kilometre, side, and what each tells drivers.

- **Source.** BC Ministry of Transportation and Transit, *Landmark Kilometre
  Inventory*, edition 202607 (`lki_bc_202607.pdf`, www2.gov.bc.ca). The owner
  supplied its text on 23 December 2026; the SHA-256 of that text is in the file.
  The document itself is not in the repository.
- **Licence: open question for the owner.** No licence statement was found in the
  document. The Province publishes much of its data under the Open Government
  Licence – British Columbia, but that was not confirmed for this one. Only facts were
  taken, rewritten in the game's own terms.
- **Place on the road — derived.** Kilometres are shared out between bridges and
  junctions both the inventory and the game have (`highway-1-anchors.json`).
- **Alberta — modelled.** See `docs/ROAD-SIGNS.md`.

## Ramps, crossroads and the land away from the road

- **Roads near Highway 1 — sourced.** OpenStreetMap through the Overpass API, fetched 23 December 2026
  by the owner: ways and nodes within 800 m of the route, kept in
  `tools/road-links/highway-1-roads.json.gz` and compiled to `src/world/generated/road-links/`.
  © OpenStreetMap contributors, ODbL 1.0. The road past the finish (`src/world/road-beyond.ts`) is
  from the same file.
- **Heights along those roads and of the mountains — sourced.** Terrain Tiles on AWS Open Data
  (terrarium; in Canada from the Canadian Digital Elevation Model, Open Government Licence – Canada),
  zoom 10 for the mountains. Heights of ramps between the points where they meet or cross another road
  are solved from grades and clearances, not surveyed.
- **Cover of the far land — sourced.** Land use, water, glaciers and built-up areas from OpenStreetMap
  (ODbL 1.0). Where the map says nothing inside Metro Vancouver below 150 m it is taken as town.
- **Tree lines, snow lines, climate borders and forest rules — modelled** from general descriptions of
  the regions; no survey was used.
- Google Maps, Street View and satellite pictures were looked at only to see what is missing. Nothing
  was traced, measured or saved from them.

### Golden eastbound correction (G02/G03)

At load, the Golden package uses a replacement line from the repository's
`tools/road-links/highway-1-roads.json.gz`, © OpenStreetMap contributors,
[ODbL 1.0](https://www.openstreetmap.org/copyright). Run
`node scripts/hwy1/canyon.mjs` to regenerate the table and add `--check`
to compare. The way IDs in traversal order are in that script. The original
NRN package remains the tile reference and legacy save reference.

The line, eastbound lane counts and bridge tags are mapped. End blends, width
tapers, sampling at the existing stations and centreline easing are modelled.
The new line measures 119.47 m shorter over 16,447.28 station metres before
easing. Station numbers are retained to preserve tile seams, saves and the
rest of the route. Heights are a smoothed historic profile (260 m Gaussian,
blended approaches, straight grades across decks before easing), not surveyed
elevations. The standard corridor grader builds the shoulders, cuts and fills.
The westbound pavement and concrete median still use the modelled cross-section.

### Further Highway 1 corrections

Run `node scripts/hwy1/alignments.mjs` before `npm run road-links:build`.
The way sequences in scripts/hwy1/alignments.json come from the same
© OpenStreetMap contributors ODbL 1.0 extract. Negative IDs traverse
two-way roads in reverse. Each entry gives joined km and a connected
sequence checked in driving order. The generator projects the approach
stations onto the mapped line, blends the ends over 200 m, measures the
blended curve and distributes the change in length across the original
stations. The old profile supplies modelled heights. Bridge and tunnel
tags are sampled from the traversed ways. From Vancouver to Hope the line
moves up to 185 m, so its heights change by the difference of the package's
30 m ground (MRDEM) under the two lines, limited by how far apart they are.
A crossing road tagged as a tunnel keeps the package's deck above it. The
covered stretches and the two great bridges keep the package's limits.
`scripts/hwy1/corrected-route.mjs` gives the moved line to the scripts that
place buildings, planting, walls, structures and signs. The 50 m audit checks the
loaded road with `node scripts/audit-highway.mjs --check`.

### Through lanes and the opposing road (G02/G03)

Run `node scripts/hwy1/lane-survey.mjs` after generating the alignments.
It reads the same © OpenStreetMap contributors extract, licensed under
[ODbL 1.0](https://www.openstreetmap.org/copyright), at 10 m stations.
The first leg uses through counts from tools/corridor/hope-highway-1.json
where available. That survey distinguishes through lanes from turning
lanes. For missing totals, use directional sums or the original width.
For a third lane with no reliable directional split, assume eastbound.
Short count runs under 90 m and median runs under 200 m are modelled as
part of the adjacent road. Allow 180 m to taper each lane. Preserve the
opening grid and the approach to the Water Avenue finish.

Then run `node scripts/hwy1/westbound.mjs` and `npm run road-links:build`.
See [the design](WESTBOUND.md) for the paired terrain samples and
transition treatment. Both lane and westbound
generators support `--check`. Heights are estimates, including at decks.

### Rogers Pass snow sheds

The corridor inventory names Bench, Len's, Tupper No. 1, Tupper No. 2
and Tupper Timber. The five NRN tunnel intervals in Revelstoke–Golden
local km 70–74 supply their limits. OSM marks both directions separately
here. These remain lined passages over the pavement, including the split
approaches. The lining width to the far verge and underground clearance
are modelled. The station inventory distinguishes them from wildlife
arches so they do not acquire trees as wildlife structures.


### Three Valley Lake shoulder concrete barriers (1 January 2027)

The archived `assets/geodata/bc-mot-three-valley-guardrails-source.geojson.gz` contains the original 46 records returned by the [BC MOT Guardrail inventory](https://open.canada.ca/data/en/dataset/05f715cf-3fea-47f8-a2b2-c98362dc78f3), licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Query: `https://openmaps.gov.bc.ca/geo/pub/wfs`, WFS 2.0 GetFeature, `pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_GUARDRAILS_SP`, CQL `HIGHWAY_NUMBER='1' AND BBOX(GEOMETRY,-118.490,50.920,-118.440,50.950,'EPSG:4326')`, count 1000, output application/json, EPSG:4326. Gzip SHA-256: `957b0458326bb1b434725e7fc691dde3494111b043f13d8b17e87f18d0d93aeb`; uncompressed SHA-256: `e35ae7621975d2c0ac0e97c3641946953f1c2a4dcada81b0b910706b2e9de010`.

The records describe asset intervals on the reference centreline, not measured lateral barrier offsets. The inventory has 23 exact duplicate event/side/type pairs. For the nine confirmed concrete runs on the south shore (anchor 3284450), project every original coordinate against all segments of the actual `hwy1-salmon-arm-revelstoke-dev-v1` route in BC Albers (EPSG:3005), using clamped orthogonal segment projection and interpolate package chainage. The selected records project within 1.30 m; duplicate asset IDs are listed in `src/world/three-valley-barriers.ts`. The [BC inventory code table](https://docs.openinfo.gov.bc.ca/Response_Package_TRA-2017-72109.pdf#page=26) confirms that 690 mm NP Old/New Style are concrete roadside barriers, with lifting holes on the New Style. The patch represents their documented height and positive mapped presence even when the uphill side is not a high fill; uses existing shoulder edge, openings, yard exclusions, mesh row spacing and rectangular cross-section. It does not claim precise lateral placement, lifting-hole construction, exact endpoint meshes, complete guardrail inventory elsewhere, or rockfall net endpoints. Google Street View August 2026 was inspected only as qualitative confirmation; no imagery or geometry derived from Google is bundled.

### Three Valley centreline rumble strips (1 January 2027)

The [BC MOT Linear Safety Feature inventory](https://open.canada.ca/data/en/dataset/ea131935-ca39-4692-ad4d-2dc8dea927a2), Open Government Licence – British Columbia, records five centreline rumble strip runs in the corridor. Original WFS feature collection archived in `assets/geodata/bc-mot-three-valley-rumble-source.geojson.gz` (SHA-256 `bda88eef0875d4fbed02d51fc83fa4207b74cbb69aac4a89143633b84c82530e`), layer `pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_LINEAR_SAFETY_FEATURES_SP`, Highway 1 near Three Valley Gap. The five CHRIS IDs 3348781–3348785 are projected to the actual Salmon Arm–Revelstoke package centreline, maximum original-coordinate drift 1.42 m. This is positive event evidence, not a surveyed groove-by-groove inventory. The [2019 BC TAC supplement, section 650](https://www2.gov.bc.ca/assets/gov/driving-and-transportation/transportation-infrastructure/engineering-standards-and-guidelines/highway-design-and-survey/tac/tac-2019-supplement/bctac2019-chapter-0600.pdf#page=44) specifies nominal transverse 300 mm, longitudinal 140 mm and 300 mm repeat spacing. The model uses those proportions on the correct two-way centreline, with a repeated fine texture rather than separate groove meshes, and clears known bridges/tunnels, divided sections and mapped level access points. It is a visual representation only: no reconstructed actual milling profile, precise individual groove locations, access completeness, wheel vibration, sound or collision changes. No Google imagery is used as geometry or texture data.

### North Vancouver directional carriageways (1 January 2027)

The retained `tools/road-links/highway-1-roads.json.gz` extract was made on 23 December 2026 from BC/Alberta OSM data (© OpenStreetMap contributors, ODbL). The Highway 1 eastbound traversal uses eight one-way motorway ways with exact matching consecutive endpoints: 681785113, 1276386786, 1276386785, 682010968, 682010967, 45337007, 844479703 and 682010969. Their reviewed source alignment in `scripts/hwy1/alignments.json` spans km 19.6–21.75 and retains source stationing (length change 0.79 m, 0.037%; maximum calculated height adjustment −0.23 m). At 71 equally spaced stations from km 19.8 to 21.55, closest directed-source segment worst eastbound distance improves from 9.444 to 0.155 m, and westbound from 13.665 to 4.834 m. Near the original crossover, five 25 m stations at km 20.925–21.025 improve from 9.444 to 0.121 m eastbound and 13.665 to 4.391 m westbound. These are source-map distances, not surveyed physical lane centres.

The full westbound compiler also regenerated unrelated centimetre-level values. To avoid touching those other sections, the pinned v2 table (commit 01ed41f3709a7159368071cfbb4986ca863d9956) is preserved except the local `apart` and `lift` columns at 19550–21810 m. The explicit one-time helper `scripts/hwy1/scope-north-van-westbound.mjs BEFORE CANDIDATE OUTPUT LEGACY_OUTPUT` reproduces the scoped table and exact archived v2 westbound slice from the original table and the full regenerated output. Its baseline SHA-256 guard prevents accidental later use on a different table. Existing unrelated alignment rows and westbound structure metadata are unchanged. No Google imagery or vector geometry is used. Westbound inside-shoulder widths and minimum median safety spacing still limit exact correspondence; a measured cross-section is required before narrowing the model.


**Rogers Pass eastern galleries (geometry v4, January 2027).** Source: repository-pinned OpenStreetMap Highway 1 extract (ODbL). Connected route IDs -88317143, 296958330, 296958324, 160547802, 296958334, 296958328, 268517420, 296958317, 296958319, 296958321 and 590222009. The 2.97 km station window has an abreast, length-limited horizontal fit (+3.73 m, 0.126%); source package grade stays because terrain under snow galleries cannot be isolated. Only westbound local km 71.3–73.4 is replaced by the regenerated cut profile; exact v3 profile archived for migration. Independent plan comparison: 28 consecutive 50 m samples at km 728.91–730.26, maximum east 0.979 m, west 1.983 m. At km 729.01 east line error was 10.634 m, now 0.029 m; these distances are map-line fit, not physical survey precision. Street View (August 2026) and satellite imagery were consulted for a qualitative visual check only; no Google geometry, pixels or elevation imported.


**Yoho divided highway near Field Brake Check (geometry v5, January 2027).** Source: repository-pinned OpenStreetMap Highway 1 extract (ODbL); connected eastbound IDs 655450589, 892595856, 1266926146, 892595850 and 303716146. Horizontal abreast fit over 4.50 km retains existing package grade, length change -3.65 m (-0.081%). At local 64.1–68.75 km only the paired westbound separation is replaced; v4 lane profile archived. 77 sampled map-line distances east max 8.190→2.492 m, west 8.831→2.070 m, not physical survey precision. Roadside regeneration uses the same pinned source, 104 water station groups changed solely local km 64.20–68.30; exactly one building station moved by 14.7 m, all 123 IDs/footprints/heights unchanged. Satellite imagery confirmed the divided road and water near Field Brake Check qualitatively; no Street View imagery was available at the attempted coordinate. No Google data imported.

**Western Rogers Pass (geometry v6, January 2027).** Source: repository-pinned OpenStreetMap Highway 1 extract (ODbL), connected eastbound IDs -1421926555, 270272508, 1032975995 and 1421926556. Horizontal abreast fit from global km 697.00–699.95 retains original elevations; length change +1.08 m (0.037%). Westbound profile replacement is limited to local km 39.64–41.85 and only changes paired separation ('apart'); archived v5 profile is exact at source stations. Eleven 50 m samples at km 698.21–698.71 improve worst eastbound map-line distance 9.477→0.130 m and westbound 7.880→0.237 m. These are source-map distances, not physical survey precision. Exact roadside recompile retains 139 building records and confines changed water groups to indices 3940–4204. The full lane-survey generator produced only an unrelated North Vancouver change, which was not included. No Google imagery or geometry imported or consulted for this correction.

**North Vancouver roadside refresh (January 2027).** Recompiled the existing pinned 29 OSM chunks and two existing open building sources after the geometry v3 correction. No new source data imported. The 393 existing building records whose chainage changes are confined to km 19.60–21.75; their footprints, heights, and use fields are identical. Six records enter and four leave the local corridor classifier, within km 20.59–21.28. The 43 changed water groups lie between km 20.41 and 21.51; one local residential vegetation override shortens by 100 m. The generated asset hash, index and report now match the corrected alignment; full roadside unit file passed. These are mechanically reprojected source placements, not a surveyed set of roadside building heights.

**Savona divided highway (geometry v7, January 2027).** Existing repository-pinned OpenStreetMap Highway 1 extract (ODbL), directed connected ways 1435399033, 1466529534, 1466529537 and 1466529531. Global km 414.05–415.16 horizontal fit, length change -0.03 m (-0.002%), original grade preserved. Only local km 50.24–50.76 paired separation changes, with v6 archived; all other generated survey fields and unrelated aligned rows unchanged. Thirteen 50 m eastbound samples improve max 8.131→0.193 m. Eight interior westbound samples improve max 6.257→0.568 m, with taper max 4.198 m. Existing source roadside data is reprojected: all 1,405 building identities/footprints/heights unchanged, 3 local station changes only; 12 water row groups at local indices 5005–5021. No Google imagery consulted or imported. These are source-map line comparisons, not survey precision.

**Divided highway west of Golden (geometry v8, January 2027).** Existing pinned OpenStreetMap Highway 1 extract (ODbL), connected traversal including 590245411 and 852239472; opposing way 1334911709. The previously separate 775.3–781.5 and 781.6–783.6 fits remain explicit in the compiler inputs, with a third continuous source traversal used only to project previous stations locally onto the same directed road at km 781.05–782.0. Smooth 250 m boundaries, no longitudinal shift inherited from the long fit. 46 changed source station rows (indices 10907–10956), all outside this scope exact unchanged with no structure/grade changes; max adjacent eased scale error 1.381%. Original two v7 patches are archived for saved-pose migration. 11 consecutive eastbound samples maximum 7.616→0.060 m; westbound 8.100→2.342 m including transition, central six max 0.743 m. 65 paired separation values changed at local 123550–124220 m, original lift and all other metadata preserved. Existing roadside compile: all 139 building records exactly identical, 42 water row groups changed at indices 12367–12412. No Google geometry or imagery imported or consulted for this correction.

**Mountain Highway underpass projection refresh (January 2027).** The same pinned BC Ministry of Transportation and Transit road structure inventory, Open Government Licence – British Columbia, regenerates the relative deck skew of structure 01595 after North Vancouver alignment v3: 89.1°→88.2° at chainage 21,094 m. All 95 overpasses and one tunnel remain, with no other generated fields changed. The source inventory and dimensions are unchanged; this corrects the deck orientation relative to the newly aligned highway.

**Golden north divided highway (geometry v9, January 2027).** Existing pinned OpenStreetMap Highway 1 extract (ODbL), connected IDs -626889369 (two-way), 478881578, 478881577, 478881576, 478998040. Global km 801.98–802.96 horizontal abreast fit, length change +0.47 m (+0.049%), grade and all unrelated packed alignment rows unchanged. Thirteen sampled interior eastbound positions km 802.16–802.76 worst 10.814→0.179 m, 802.21 old 10.814/new 0.123 m. Paired westbound separation 77 values replaced local 144590–145350 m, other metadata and original elevations unchanged; exact v8 profile archived. Westbound sampled maximum 4.351→3.818 m, though local residuals worsen at some taper points (e.g. 802.31 0.510→2.744 m) with minimum width/median preserved. Roadside compiler reprojects 21 building stations by at most 1.7 m, 139 identities and all footprints/heights/use fields preserved, no water changes. One 100 m local forest override at 144600–144700 m falls outside the updated roadside classifier; three nearby fuel-station review-report positions reproject locally. No Google imagery or geometry consulted/imported. This map-line fit alone does not certify physical survey, complete mapping, or visual hardware acceptance.

**North Vancouver westbound lane-survey refresh (January 2027).** Running the existing pinned OSM lane survey against the corrected v3 road shifts a single three-to-two-lane transition from local chainage 20,955 m to 20,945 m. No other lane, passing or divided-span entries change. Existing 180 m taper limits width change to 0.20 m compared with the prior table and maintains the continuity of the paved lane envelope. The generator output is checked directly by the regression test.

**Lake Louise eastbound highway (geometry v10, January 2027 audit).** Two previously uncorrected intervals are now generated from connected, forward Highway 1 OSM ways, filling the 878.3–881.0 and 885.4–893.5 km gaps in `scripts/hwy1/alignments.json`. The exact way sequences include bridges 1028559017, 53026839 and 269994566. The existing alignment compiler keeps source stationing and the package grade, while its taper and length limiter fit the mapped through carriageway. The paired westbound profile is refitted from the same pinned OSM source, preserving every row outside the derived correction ranges; the old v9 slice is archived for saved vehicles, opposing traffic and replay pose migration. No new survey elevation or Google imagery is imported. Deck span and surrounding terrain work is independently reviewed.

**Lake Louise paired highway decks (January 2027 audit).** The pinned OSM directed ways 1028559017/1028559015, 53026839/53026847 and 269994566/269994543 generate individual deck-end stations instead of a single undirected bridge flag. The compiled profiles use the current fitted road and preserve real median openings, separately scoped slab/abutment/guardrail geometry and pavement expansion joints. Railway centreline segments come from the pinned land-cell rails: concrete supports avoid those corridors, without claiming a measured bed or deck elevation. Where the mapped terrain or elevation is incomplete, subsequent source-based modelling and actual mesh tests are required.

**Lake Louise railway overpasses (geometry v11, January 2027 audit).** The pinned OSM deck and railway centrelines define independent deck bounds and rail crossing points. The 2007 Parks Canada Phase IIIB construction photographs confirm the twin CP Rail bridge, reinforced concrete structure and space for a pedestrian crossing; they are qualitative evidence rather than measured elevation drawings. NRCan HRDEM mosaic 1 m and 2 m returned no data at the reviewed crossing points. The retained source is the existing packaged NRCan MRDEM terrain, sampled on the rail approaches; `scripts/hwy1/rail-overpass-grades.mjs` computes a continuous **modelled** railway grade and the minimum smooth highway grade rise for a nominal modelled 6.7 m clearance with an additional margin. The geometry regression checks 6.7 m above a conservative maximum of 0.75 m for rail and smoothed ballast; this is not a regulatory compliance or surveyed deck-height claim. The railway bed terrain and concrete supports are generated from the same source paths. This correction keeps original stationing and horizontal alignment, and includes an explicit v10-to-v11 pose migration (v9 horizontal correction uses its intermediate geometry). The remaining local structure details and river bank habitat must still be visually checked.

**Outer parapet cap rails at the Lake Louise CPR crossing (January 2027 audit).** The August 2026 Google Street View at 51.4046763, −116.1597288 and the older opposite-road panorama at 51.4038653, −116.1583861 show a narrow galvanized top rail fixed to the outer concrete parapets of OSM ways 53026839 and 53026847, with plain concrete toward the median in the later imagery. The generator marks this reviewed pair only; the .28 m top rail height, .075 m width and 2.5 m post spacing are illustrative game dimensions, not measured engineering details. The rail follows the separate mapped deck limits, leaves both lane envelopes and median clear, and is rendered and collidable along the deck. No source imagery is incorporated into game assets.

**Moraine Creek at the paired Highway 1 bridges (January 2027 audit).** OpenStreetMap way 356877445 (NRCan-CanVec-10.0 source) is pinned in `tools/surroundings/waterway-supplements.json` because the original surroundings extract omits its channel here. The reusable fit-land supplement adds only uncovered mapped centreline sections, retaining existing water polygons, holes and brook records. Its 4 m half-width is a model because the source has no width survey. Checked directional bridge corridors receive finer terrain shoreline sampling for narrow watercourses rather than artificial water planes. In the true open median only, the runtime interpolates the observed terrain bed approaches across the gap and protects each separate parapet, road link and building. The terrain provides the bed; no surveyed elevation is implied. The regression uses actual drawn water below both deck lanes and through the open median, not a survey or a screenshot match.

**Lake Louise circular treatment basins (January 2027 audit).** OSM ways 1328568639/40/41 already exist as three diameter-matched tank records in the pinned land extract. Satellite imagery and the publicly documented clarifiers at the Lake Louise wastewater treatment facility indicate low circular basins rather than tall generic storage drums. `thing-style-supplements.json` pins the original source ways and classifies only these matching existing records. The rendered exterior uses their existing diameters and modeled low concrete walls (1.05 m where no height is mapped); no measured wall height or internal plant layout is asserted. Sources: OSM ODbL 1.0, Parks Canada Lake Louise Visitor Use Management Plan, and the engineering firm's published Lake Louise WWTP condition assessment (ramwater.ca/wastewater-treatment). No image assets were copied from Google.

**Port Mann Bridge stay planes (January 2027 audit).** The Province's 2012 opening announcement confirms 288 stays, a 470 m principal span, 190 m side spans and towers approximately 75 m above the deck. The bridge designer TYLin and construction engineer SYSTRA describe four cable planes from the single central pylons, two at the edges of each roadway. Google Maps satellite imagery and May 2025 Street View at 49.219942, −122.813402 corroborate the four roadway lines and stays beside concrete deck-edge parapets. No imagery was copied into the game. The game now models all four deck-edge planes in both longitudinal directions from each tower (144 stays per tower, equally distributed for the visual model). Anchors follow the existing model deck cross-sections, not the median; this is not an engineering or surveyed anchor schedule. Sources: https://news.gov.bc.ca/releases/2012PREM0152-001945 and https://www.tylin.com/work/projects/port-mann-bridge-highway-1-project and https://www.systra.com/ibt/project/port-mann-bridge-vancouver-b-c-canada/.

**Port Mann shared-deck collector layout (geometry v12, January 2027 audit).** The pinned OSM through ways 190721968/191165108 are each three lanes; OSM 270786062/270786069/467057285/567004145 provide two additional separate collector lanes per direction. The official Google satellite and May 2025 Street View at 49.219942, −122.813402 and the TYLin/SYSTRA bridge descriptions confirm the roadway separation. The lane survey now reflects three through lanes, and the mapped collector spans receive a compact shared-deck fitting rule rather than the separate frontage-road allowance. The existing model shoulder/parapet clearance is retained, so the fitted collectors are not an exact surveyed position. At 25 stations spaced 50 m apart between 44.9 and 46.1 km, the mean absolute lateral discrepancy of the two collector centrelines against the pinned OSM lines falls from 12.59 m to 3.08 m; the remaining modeled shoulder/verge separation is about 0.62–0.68 m. The four stay planes attach to the two inner through-deck and two outer collector-deck edges with a simple outboard bucket model; the three-span cable-stayed unit does not grow additional independent collector piers within the supported span. The original 288 cable count and the east axis and stationing are unchanged. The archive-port-mann-v11.mjs script pins sampled v11 game road poses so saves/replays on the old through and collector lane layout migrate once without moving unrelated terrain. The archived source, model guard clearances and dimensions are not an engineering drawing or survey. Sources: https://www.tylin.com/work/projects/port-mann-bridge-highway-1-project and https://www.systra.com/ibt/project/port-mann-bridge-vancouver-b-c-canada/ and https://www.constructioncanada.net/specifying-structural-steel-for-bridges/.

**Pacific Way / Hillside ramp-host grade (January 2027 audit).** Over the OSM-derived westbound connector way 42115380 (Kamloops, group 367), the previous fit left a 0.563 m drop across the first 5 m station after its parallel highway lane, despite the source way rising through the connection. The adjacent host ramp shares its outside pavement; moving the connector alone would create a ledge. The generator now gives the level-zero, non-bridge host a local vertical-curve reachability envelope at its first shared nose rows. The existing stronger crossing/clearance rules still apply. Against all 1,824 fitted links, only the two adjoining ramps changed vertically, by at most 0.583 m; the horizontal line, bridge flags, widths and all other links remain unchanged. The modeled ballistic maximum at 100 km/h fell from 1.176 m to 0.217 m (forward 0.726 to 0.217 m); that is a screening measure, not a physical measurement. Satellite imagery corroborates the parallel ramp and nearby mall, not the exact heights; no imagery was copied. Elevated and mapped bridge ramps are excluded from this correction pending independent structural review. Geometry v13 archives the v12 vertical profiles of the two exact fitted ramps; older on-ramp saves and replays follow the local surface correction once, while off-pavement poses remain untouched. Source OSM ODbL 1.0; BC highway linear inventory July 2025, p.58 (Exit 367 Pacific Way/Hugh Allan).

**Port Mann Bridge multi-use path (January 2027 audit).** The Province's 2011 project announcement describes a five-metre-wide multi-user path with three metres of pedestrian/cyclist clearance; TYLin places the barrier-separated three-metre path on the east side. The pinned OSM bridge cycleway 338712566 and connected ways 338712567/199554685 supply the route, rather than a scenic duplicate or a guessed line. The compiler retains the full bridge even though it runs parallel to Highway 1, and trims the separate northern access path at the shared source junction so that the two paths do not overlap. The renderer keeps the actual road's outer barrier and the outboard cable-anchor allowance separate from the three-metre walking/cycling pavement; the model uses approximately five metres from the outer roadway pavement edge to the path's outer pavement edge. Where the road has been fitted wider than the OSM line, the path follows the fitted deck edge rather than crossing into live lanes. On land it retains the mapped route where clear of the widened pavement and eases sideways on the same mapped side where necessary. The path inherits the adjacent collector's deck height, uses its shared cable-span support (not a second row of river piers), and joins the northern access at its fitted end. These are source-supported visual dimensions, not surveyed bridge or access grades; the overall deck width and pylon spacing remain subject to separate geometric audit. Sources: https://archive.news.gov.bc.ca/releases/news_releases_2009-2013/2011PREM0099-001056.htm and https://www.tylin.com/work/projects/port-mann-bridge-highway-1-project and OSM ODbL 1.0. No reference imagery was copied.

### Port Mann south approaches – provincial concrete guardrails

The pinned [BC MOT Guardrail inventory](https://open.canada.ca/data/en/dataset/05f715cf-3fea-47f8-a2b2-c98362dc78f3) (Open Government Licence – British Columbia) response is archived in `assets/geodata/bc-mot-port-mann-guardrails-source.geojson.gz`; 19 records were returned from WFS 2.0 `pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_GUARDRAILS_SP` using CQL `HIGHWAY_NUMBER='1' AND BBOX(GEOMETRY,-122.840,49.194,-122.789,49.233,'EPSG:4326')`, count 1000, output application/json, EPSG:4326. Gzip SHA-256 `33ecc273ba8d1f27565dbcfad3fa485b060a2d44c80c6aae02ff3dd6ac9dc1ce`; raw SHA-256 `9fdb62bc147d2ad2dbf45768880df13c367ff3b17838847f42c61c6b150f9ed1`. The geometry is referenced to the directional carriageway, not the physical barrier edge. The source endpoints were projected to the corrected route station and assigned to east/west by proximity to their respective centres. Concrete right-shoulder records use the stated 690 or 810 mm height. The eastbound record 3213659 spans two anchor sections and includes the short 3213660 record; contiguous 3213661 pieces are combined. Westbound 3213707 is a distinct outside shoulder run. Other/unknown types, internal median records, and unlisted intervals do not establish an additional outside concrete barrier. Existing merge and yard opening exclusions take precedence so that a barrier never extends across a usable connection.
### Cache Creek package-join ground fallback (1 January 2027)

A bounded southern hillside was compared at real geographic coordinates with the
same NRCan MRDEM 30 m DTM used by both compiled legs. The independently spaced
500 m whole-leg grids extrapolate significantly different heights where neither
raw road-strip terrain mesh has coverage. The retained 77 × 77 native-pixel crop
`assets/geodata/cache-creek-join-ground/mrdem-30-crop.f32` is row-major little-endian
CGVD2013 metres from raster tile row222/column46 (source ETag and range, original
block digest, exact crop window and checksum in `source.json`). It is licensed
under Open Government Licence – Canada; source attribution retained. Provincial
LiDAR index returned no intersecting DEM tiles; the federal HRDEM block at the
join was nodata. No finer source resolution is claimed.

`python3 tools/geodata/compile_cache_creek_join.py` regenerates the localized
patch using the existing CGG2013a conversion and published route station samples.
Both package frames query the same geographical native-point triangles. The patch
fades at its outer 240 m, at 450–550 m from the nearest source highway station,
and north of the verified southern hillside. Detailed corridor survey and
unchanged package manifests remain in place. This is a correction of the fallback
terrain representation, not surveyed road geometry or a change of save datum.

### Fraser Canyon tributary bank at race km 225.835 (1 January 2027)

The mapped steep tributary (OpenStreetMap way 202843672 v2) enters the
Fraser gorge about 86 m left of the highway. The native 1 m NRCan HRDEM bare
earth data gives a bank elevation of about 154 m WGS84 ellipsoidal here, while
the procedural high-bank gorge cut lowered the bank to about 77 m. This left an
unsupported 82 m water edge. The raw highway package's sampled ground is near
161 m; it is the later high-bank cut, not the original survey or road, at fault.
The FWA nearest mapped line is displaced from the OSM tributary; no name,
culvert or surveyed water stage is inferred.

The retained 97 × 97 native source pixels in
`assets/geodata/fraser-tributary-bank/hrdem-1m-crop.f32` are licensed NRCan
CanElevation HRDEM mosaic, EPSG3979 and CGVD2013. Exact source ETag, block range
and SHA, crop window/hash, CGG2013a transformation and open licence are in
`source.json`. `python3 tools/geodata/compile_fraser_tributary_bank.py` makes
a 4 m sampled vertex guard. The guard caps the amount of procedural gorge-bank
excavation against native source heights, with a 16 m perimeter fade and normal
creek-bed allowance. It never raises ground or supplies a water level. No road
coordinates, raw route or terrain package, source stream path, save edition, or
river-crossing datum is changed.


## Fraser gorge far-bank native elevation supplement (1 January 2027)

Two off-highway sites on hwy1-hope-cache-creek-023 (race km 223.375 and
224.051) fall outside the source package terrain mesh. The previous 500 m
fallback and survey-edge blend misrepresented the gorge floor. Source:
NRCan CanElevation native MRDEM 30 m DTM, the range-read block row 229,
column 42 of the pinned mosaic. Exact ETag, compressed and decoded hashes,
global crop window, source CRS and CGVD2013-to-WGS84 conversion, as well
as independent native HRDEM 1 m validation samples and hashes at both
sites, are in `assets/geodata/fraser-west-bank/source.json`. The retained
little-endian float32 crop is reproduced by
`python tools/geodata/compile_fraser_west_bank.py`. Its two graded masks
fade at the source-window margins and towards the highway; the existing
source package and neighbouring detailed survey triangles remain dominant.
No proprietary imagery, fabricated elevation, road/rail alignment, stream
centreline, or source package hash changes. The mapped streams are OSM ways
202843666 and 313328188 (v3), ODbL © OpenStreetMap contributors. No crossing
type or water level is inferred from the nearby railway tags. Federal
elevation source terms: Open Government Licence – Canada.


## New Afton industrial mine terrain classification (1 January 2027)

OSM source way 843551594, version 7, explicitly identifies an industrial
mine, not an entirely paved yard. Its complete 35-node outline, source URL,
SHA-256 and tags are retained in `assets/geodata/new-afton-mine/source.json`;
the licensed native geodetic boundary generates
`src/world/generated/new-afton-mine.ts` via
`python tools/geodata/compile_new_afton_mine.py`. OSM contributors, ODbL 1.0.
The boundary excludes only the industrial-class open mine ground from the
parking-lot grading pass; explicitly mapped parking and existing road or
building grades are unchanged. Independent native MRDEM 30 m DTM source
block metadata, hash and vertical-transformation provenance are included in
the same source receipt. The 1 m HRDEM source check did not supply a validated
block at this site; no sub-metre survey claim is made. No proprietary imagery
or inferred mine-access/structures are used.


## New Afton far mine-pit native terrain supplement (1 January 2027)

Separate from the mine-land classification, the far source-estimated pit
floor near km430.281 is outside the detailed package mesh. Exact native
MRDEM 30 m DTM range-read block225,49 metadata, sample comparison, raw
terrain-package hash and geoid conversion are retained in
`assets/geodata/new-afton-far-ground/source.json`. Its 25×25 native
float32 crop is compiled by `python tools/geodata/compile_new_afton_far_ground.py`.
The additional survey is consulted only on the correct route, where the
existing detailed own/neighbor mesh has no triangle, away from the highway
and with a smooth perimeter feather. No source geometry changes or
invented earthworks. Federal elevation data under the Open Government
Licence – Canada; no Google imagery or proprietary source used. 1 m
terrain coverage not validated here.


## Unnamed lake near Harper Creek, coarse bank supplement (1 January 2027)

Native federal MRDEM 30 m DTM range-read block226,52, exact source datum,
CGG2013a transform, compressed/decoded pixel hashes and 24×21 retained
float32 crop in `assets/geodata/harper-wetland-ground/source.json`. Source
lake OSM way121193347 v1 and adjacent wetland121193354 v1 (no name), ODbL,
independently matched by provincial Freshwater Atlas lake poly700191368
and wetland poly700191672; the mapped lake contains the actual measured
target. Original raw terrain triangle spans400 m at this bank, and native
source is higher than the inaccurate interpolated terrain. The retained
native crop, generated via `python tools/geodata/compile_harper_wetland_ground.py`,
supplements only coarse or absent terrain on the bounded far hillside.
No proprietary imagery, new lake elevation, moved outline, invented
structure, road or rail geometry, or raw package changes. Federal source
under Open Government Licence – Canada; 1 m coverage not validated.

## Fraser Canyon unnamed tributary near km232.332 (Jan 1 2027)
Retained 65×65 original HRDEM 1 m bare-earth crop in assets/geodata/fraser-232-tributary, source and SHA receipt adjacent. NRCan CanElevation, Open Government Licence – Canada. The 1 m source and MRDEM30 independently indicate the small unnamed channel and bank lie far above the main Fraser datum here. Source OSM way 202852228 v2 (ODbL) and provincial Freshwater Atlas reach 701221631 identify the tributary, not an assigned water level. Compile with tools/geodata/compile_fraser_232_tributary.py; source-specific callback supplements only missing detailed terrain and caps mistaken high-bank lowering toward the much lower main river. Feathered at the crop boundary, no change to mapped water outlines, highway or rail alignment. Source sample/actual map receipts and remaining local flow flags in the WR015 handoff.

### Petch Creek upstream terrain (Fraser Canyon, km 230.07–230.145)

The Petch Creek reach beside Highway 1 is mapped in OpenStreetMap
[way 202852209](https://www.openstreetmap.org/way/202852209) version 3
(NRCan-CanVec-10.0; ODbL) and British Columbia Freshwater Atlas stream
network blue line key 356262650 (Open Government Licence – British Columbia).
A local 89×51 native CanElevation HRDEM 1 m DTM crop is retained in
`assets/geodata/petch-creek-ground/` (Open Government Licence – Canada).
Its source manifest records the object ETag, exact source pixel window and
compressed-block/pixel hashes and CGVD2013→WGS84 conversion. The crop is
compiled every second pixel by `tools/geodata/compile_petch_creek_ground.py`.
The pre-existing rendered ground at ten sampled source sites was
6.7–8.8 m above the native ground; the underlying old raw triangles
were also elevated. The bounded
replacement is applied in the corridor terrain generator, feathered over
12 m at its edge and kept outside 12 m of the mapped highway centreline,
with full weight only beyond 24 m. Normal road formation and inland-water
construction still follow; no highway, track, culvert or rail alignment,
mapped water outline, or assigned water level is changed. This is a
bare-earth terrain correction, not a surveyed water stage, complete creek
reconstruction, or guarantee that the remaining steep rendered water
facets are physically accurate.

### Lytton Railway Underpass, BC 12 Main Street

The south access road is mapped in OpenStreetMap way 30689314 (version 10,
Main Street / BC 12) and the two grade-separated railway bridge lines in
ways 62209438 (version 10) and 1347252583 (version 1), ODbL. The BC Ministry
of Transportation and Transit Linear Highway Inventory (July 2023,
Highway 12 distance 0.58 km) identifies the CPR Main Line Railway Underpass
structure 2177. The public [Commercial Vehicle Routing Tool](https://twm.th.gov.bc.ca/?c=cvrt)
was inspected January 2, 2027 UTC: Location ID 436, Lytton Railway Underpass,
network segment 1780072, east lane vertical restriction 5.16 m, west lane
5.25 m, horizontal restriction 10.37 m. These are published clearances,
not an absolute survey of the rail level or actual girder thickness.
The nearby NRCan geodetic levelling marker 89C123 confirms an approximate
CGVD2013 elevation of 208.432 m beside the road; its coordinates are map
scaled and the marker is not the road surface itself.

The local modeled rail deck is adjusted in the rail scene generator from
the existing fitted Main Street pavement and these published clearances,
retaining the existing modeled 2.3 m girder depth. Both mapped track
centre lines and the road's surface geometry are retained. Approaches
are modeled at a bounded gentle grade and faded towards the pre-existing
ground; they are not surveyed rail profiles. Existing modeled support dimensions are reused at source-mapped bridge
endpoints where they safely clear the road. Piers are excluded from the
opening and the invisible extra downward collision allowance is removed
only on these source-mapped bridge pieces, not on other rail bridges.
The source bridge is qualitatively confirmed in Google Street View (May
2026, 55 BC-12, Lytton); no imagery or geometry derived from that imagery
is used in the game. Native detailed DTM/DSM coverage could not be
validated at the site; the 30 m source is useful for broad terrain but
cannot determine the opening. The modeled vertical clearance is derived
from the official published source, not an invented absolute elevation.

### North Vancouver Keith Creek short footbridge (Sea to Sky Trail)

The source OSM footway bridge way 915973912 v1 (`bridge=yes`, `layer=1`,
`surface=unpaved`, bicycle and foot access) has endpoint coordinates
49.3135919, -123.0339887 and 49.3136558, -123.0339080, approximately
9.20 m apart. Keith Creek is recorded in OSM ways 398440529 v1,
398440533 v1 and 398440534 v4. The existing p22 source-defined interval
is 31–40 m on the mapped trail (`nrn-bc-hope-offline-v1`, group
21-21337). OpenStreetMap contributors, ODbL; live read-only source
receipt `https://api.openstreetmap.org/api/0.6/map?bbox=-123.03490303704443%2C49.3126362271651%2C-123.03290303704442%2C49.314636227165096`,
response SHA-256 `a2cf37adc03d197d08ab63eebd97c9131793248a81257023789ba62da6d14826`.
The normal five-metre fitted rows previously contained just one bridge
station and could draw no suspended span. Split the already fitted
path at the two existing converted source boundaries, without
extending the bridge, changing its fitted road profile, or inventing
a new crossing. This restores the modeled span rather than surveying
its deck height or material. NRCan HRDEM 1 m DTM 2_3 observations
(native CGVD2013 converted to ellipsoidal height) indicate the existing
fitted path is several metres too low; DSM is obscured by vegetation.
Absolute deck/creek datum and source alignment remain separate open
verification matters; these observations are not used to invent a
surveyed underside. The source map's narrow stream passes near the
fitted span; rendered flow directly beneath the path was not established.

### Kamloops Pacific Way exit ramp pavement material

OSM way 42115380 v4 (`highway=motorway_link`, `oneway=yes`,
`destination:street=Pacific Way`, `surface=asphalt`) is the retained
source for r15 of group 367-77557, with rounded retained endpoints
50.653659, -120.369848 and 50.653086, -120.373608. OpenStreetMap
contributors, ODbL; read-only source receipt
`https://api.openstreetmap.org/api/0.6/map?bbox=-120.37513760054784%2C50.65070201608844%2C-120.37013760054785%2C50.65570201608843`,
response SHA-256 `fc757a7c4ba8e2606424b657c4e7c61c9871c078c5d2eac74f2c4916cd7493aa`.
At roughly link distance 206–221 m the asphalt generator previously
subtracted pavement where it met existing gravel. The resulting physical
surface was present but classified as shoulder. The generator now transfers
only existing triangles whose vertices, edge midpoints and centre are
within the source-confirmed fitted lane at its grade. It retains exactly
one physical triangle, with asphalt UVs and road collision material, not a
second overlaid mesh. The scope is guarded by the exact mapped link and
source endpoints. Gravel verges and independent ramp profile corrections
are not modified. This is material correction, not a surveyed real-world
width, grade, lane geometry or posted-speed claim.

### Kamloops recessed retail fascia

The retained OSM commercial footprint way 125570344 v2 (height 5.083 m,
`source=City of Kamloops`) and way 136256021 v6 (mapped retail/building
footprint, `source=City of Kamloops`) contain actual recessed corners.
The exact generated placed footprints and frontage metadata are in the
regression fixture `tests/fixtures/kamloops-retail-facades.json`.
OpenStreetMap contributors, ODbL; read-only source responses
`https://api.openstreetmap.org/api/0.6/way/125570344/full` and
`https://api.openstreetmap.org/api/0.6/way/136256021/full` (response
SHA-256 respectively
`7523a141711345884bef5a97a59bda294541bb1d621ccafce6d629ac60fb7380` and
`d22ed8af95b22011e7e8aab2013fa5a041a755d144b7327307d37945b5e22fdd`). Decorative fascia was procedurally drawn as
full-edge rectangles, including at concave corners where two of them could
cover the same plane. Keep the preferred frontage band, shorten other bands
only if their rectangle overlaps the mapped footprint or an existing band,
and mount signs on their retained band or wall. This keeps the source
footprint, walls, roofs and colliders unchanged. Storefront fascia and signs
are generic visual models; this is not evidence of the actual buildings'
materials, shop signs or exact overhang dimensions.


**Port Mann/Cape Horn connected lane transfers (geometry v16).** The pinned OpenStreetMap way-node connections and lane tags in `tools/corridor/hope-highway-1.json` define the transfer chainages and the through/collector lane counts in each direction. The mapped connector intervals share a single width budget with the eastbound mainline, including the 38.88 m median-side HOV departure immediately after the south collector arrives. The 12 m source station spacing alone cannot preserve this short five-lane apex: extra width knots are placed on the already eased centreline at the exact modelled transfer boundaries; existing station coordinates, route length and source tile sections are retained. The auxiliary lane is the complement of the current mainline width and is limited to the actual available median reserve, rather than shifting the whole mapped connector taper. Lane widths and taper lengths are a game model and are not surveyed engineering dimensions. The frozen v15 road-pose archive is sampled from the prior published version for save/replay migration; no OSM imagery or new road elevation samples are synthesized here.

### Native Fraser far-bank terrain near km 228.253 and 228.705 (2 January 2027)

Two formerly coarse far-bank areas 414–479 m from the highway reported hanging water of 3.947 m and 11.131 m (tiles 025/026). The pinned CanElevation MRDEM 30 m terrain source is the same verified row 229, column 42 tile used in the earlier Fraser gorge correction. The 33×36 native float32 crop, full source tile compressed/decoded SHA-256, byte range, ETag, geoid conversion, independent 21-point comparison and bounded feather windows are retained in `assets/geodata/fraser-228-bank/source.json`. The original source is licensed under the Open Government Licence – Canada; no survey-grade precision is claimed. Rebuild `src/world/generated/fraser-228-bank.ts` with `python tools/geodata/compile_fraser_228_bank.py` using the documented geoid; the generated output was verified byte-identical. `NaturalGround` applies this native supplement only to the coarse fallback inside the windows, leaving existing detailed terrain triangles and the source road/water outlines unchanged. This is not a surveyed water level or an independent stream-flow reconstruction.
**Cape Horn / Port Mann north bank water relation (January 2027 audit).** A source-matched render at 49.2289959, −122.8320572 showed broad false water over the dry industrial interchange and rail/street ground. The original OSM area extract contains a partial Fraser River polygon in eight land cells; 141 of 155 interior dry probes were falsely classified as exact water-sheet hits although the land painter rejected the incomplete scanlines. The shared water outline now rejects odd total intersections, just as the ground painter does, keeping ordinary closed rings and island holes unchanged. The real river is retained through `water-relation-supplements.json`: OSM relation [6597561](https://www.openstreetmap.org/relation/6597561), from the existing pinned Overpass response `hope-highway-1/raw/chunk-007.json.gz` (ODbL), contains all 37 way members. Their endpoints form one complete outer ring and 18 inner rings. All 948 interior vertices of the eight replaced rows match those source banks within 4 m (maximum approximately 1 m); the generator validates the source digest, stitches exact endpoints, and replaces only the fingerprinted area rows before terrain fitting. Native terrain inputs, mapped street and rail geometry, buildings, unrelated water source features and the highway alignment are unchanged; the generated ground no longer receives the spurious flood carving. True Fraser navigation channel probes and mapped inner island 133897806 retain their water/dry classification. This corrects incomplete source geometry and its scanline interpretation, not a measured new shoreline.

### IR 17 Road ground profile, Lytton

IR 17 Road at the Highway 1 junction uses OSM way 42006693 (version 3,
residential, two lanes) and its unpaved continuation 42006728 (version 2);
the opposite Transition Road is way 42006733 (version 3, unpaved). All are
attributed to OpenStreetMap contributors under ODbL. Natural Resources
Canada CanElevation HRDEM Mosaic **2_4** DTM contains valid native 1 m
observations on all 22 fitted centreline locations. The immutable source
ETag is 3d6982efcf1c8c28b111e8128e67796d-569. The native data block,
bilinear interpolation, CGVD2013 to WGS84 height conversion, source
license and exact samples are recorded in
src/world/generated/ir17-road-ground.json. The prior fitted road
profile differed by up to 2.32 m relative to this source.

The fitter's ground targets now use these actual native observations only
when the current mapped road, fitted row count and positions still match.
The existing constraints retain the highway and Transition Road mouth
heights, without moving the actual highway or making a speculative
junction cut. The source is bare earth, not a certified engineering
survey; generic vertical datum and horizontal uncertainty remain. Google
Maps imagery was used only for qualitative confirmation of the broad
connected access and terrain context; no proprietary imagery or geometry
was copied. The adjacent wider residential road continuation, surface
material and full highway-height survey remain separate scope.

A linked terrain crop around the built road's distal end is also retained
from the same native DTM, global pixel window rows 474973–475054 and
columns 166676–166739. The road-only trial lowered the built road toward
its actual source but made the adjacent coarse terrain tie steeper. The
crop compiler tools/geodata/compile_ir17_terminus_ground.py converts
every second native pixel to WGS84 heights; the corridor ground sampler
smoothly feathers its boundary while existing pavement formation runs
normally. The rendered ground sampled from the terminus for 20 m in the mapped
continuation direction moves closer to the native source and no new pavement is
drawn beyond the former built terminus. A pre-existing visual paint gap
between that terminus and more distant painted residential roads remains
a distinct issue; no full loop traversability is asserted.

### Port Mann south collector outside concrete guardrail (2 January 2027)

The unfiltered [BC MOT Guardrail Inventory](https://open.canada.ca/data/en/dataset/05f715cf-3fea-47f8-a2b2-c98362dc78f3) WFS query uses the same licensed layer as the mainline records but removes `HIGHWAY_NUMBER='1'`: `BBOX(GEOMETRY,-122.806,49.194,-122.790,49.205,'EPSG:4326')`, 46 records, original archived `assets/geodata/bc-mot-port-mann-collector-guardrails-source.geojson.gz` (raw SHA-256 `fd44a66c342e6570decdf0387e2881e38035bf9f1489d6091a7ded6f5085685c`). Record CHRIS 3213690 (anchor 3205045; highway number null), 294.2223 m, specifically Shoulder – Right, 690 mm NP New Style. Its reference centreline projects to local highway km 47.99542–48.28604 and collector r310 throughout. Use its actual generated outside shoulder, not the linked through-road centrelines; retain existing walls and prevent conflicting barrier faces in the merge. Unknown record types and other links are not inferred. No claim that the inventory exhaustively maps all barriers.
**Cape Horn / Port Mann north collector link barriers (January 2027 audit, source data).** The source-matched May 2025 Street View at 49.2289959, −122.8320572, heading 120° shows the three eastbound through lanes, two collector lanes, gore, concrete median, overhead flyover and a concrete outer barrier. The game matches the lane split and gore topology, but the outer concrete shoulder barrier was absent or unclear. The original numbered Highway 1 inventory omitted connector assets; the unfiltered [BC MOTT Guardrail inventory](https://open.canada.ca/data/en/dataset/05f715cf-3fea-47f8-a2b2-c98362dc78f3) WFS query `pub:WHSE_IMAGERY_AND_BASE_MAPS.MOT_GUARDRAILS_SP`, CQL `BBOX(GEOMETRY,-122.840,49.225,-122.825,49.234,'EPSG:4326')`, count 1000, output application/json, EPSG:4326, returned 115 records (service response timestamp 2027-01-02T03:50:20.968Z). The unmodified response is archived as `assets/geodata/bc-mot-port-mann-north-link-guardrails-source.geojson.gz` (OGL-BC); raw SHA-256 `9b30bcfb5bc63514168df5198654ba7ff86b7a6d063e99adc269e882a06455f2`, gzip SHA-256 `ac517bc01ab0f374d417f0d1d0c748064a65755ac0e4dd1f22fe46723a3b284f`. All eight selected positive 690mm NP concrete records have null `HIGHWAY_NUMBER`. Their centreline vertices match the mapped eastbound links r309 and r310 independently of the through carriageway. In particular r309 right-shoulder CHRIS 3213869 / guardrail ID 31694830, anchor3205138 (271.9826 m), maps to route chainage 43557.22–43819.31 m (link u12.46–281.75 m); original mapped-centreline mean0.91/max2.59 m and fitted-lane-centre mean1.29/max2.89 m residual. It covers the matched 43697.28 m view. r310 positive right-shoulder records begin only at 43766.19 m; no barrier is asserted at its earlier transfer solely by visual inference. The data keeps individual source IDs, recorded side, measured reference-centreline lengths and overlapping runs; a genuine 6.03 m source gap at chainage44091.38–44097.41 remains. The source is a linear inventory, not surveyed lateral barrier coordinates. The link mesh consumes the r309 positive runs on the actual exposed shoulder, clipping hidden/shared-edge and bridge-parapet overlaps, preserving lane openings and reusing existing walls where present. The separately retained r310 north source records are not activated: the tested combined mesh has unresolved shoulder gaps and a potential lane obstruction; these require separate verification.
### Shuswap Lake completed source boundaries (2 January 2027; G02, G03, G16, G23)

The complete pinned OpenStreetMap relation 2903415 (Shuswap Lake; ODbL 1.0, NRCan CanVec-10.0 attribution) is retained in `assets/geodata/osm-roadside/hwy1-kamloops-salmon-arm/raw/chunk-010.json.gz`, SHA256 `648c9c4d7247e3bf584ce6fb730ac9294fce2121426fdb295692fc85a5f0de92`. Its 58 exact source ways stitch into one outer and five inner closed rings. Nine incomplete shipped water rows independently match all 752 non-rim vertices within 0.44m of the simplified projected source banks; their original SHA256 fingerprints, source receipt and relation geometry are recorded in `tools/surroundings/water-relation-supplements.json`. The existing supplement and land fitting generators restore the closed source rings, including the two source islands in the affected cells, changing exactly those nine water rows and no other fitted field, street, rail or road sources. Complete source geometry confirms all 388 originally ambiguous wet highway stations in three affected cell rows are outside the lake; restored source membership agrees at all 388. The formerly odd scanline bands contain 13.9353 km² of legitimate source lake area; restored clipped polygons recover 13.9345 km² (source-plan comparison, not rendered area). The existing odd-scanline guard remains unchanged. Other incomplete water relations are not implicitly repaired. Paired actual streamed verification restored all six missing wet probes and preserved 96 dry lane probes. Exact road/shoulder/structure/rail geometry and existing pavement flags were unchanged, no hanging water introduced. Water stage in the three newly covered Sorrento points remains 328.14–328.62m WGS84 ellipsoid, below the 329.04m scene target at the other seven probes; this source-outline repair does not certify a survey-level water elevation. Hardware visualization remains open.

### Revelstoke–Golden complete mapped river relation (2 January 2027; G02, G03, G16, G23)

Pinned OpenStreetMap water multipolygon relation 10693231 (ODbL 1.0; source tag NRCan-CanVec-10.0; no name in the pinned record), `assets/geodata/osm-roadside/hwy1-revelstoke-golden/raw/chunk-019.json.gz`, SHA256 `8b1f7c20654a83567602946ae9eb28b94651ed880d18a7f4e86f786771ed5613`, consists of 131 complete way geometries joining exactly into one closed outer and 91 closed inner rings. Five incomplete old rows in cells `3,4`, `5,2`, `4,3`, `7,-2`, `2,4` match the full source at all 806 unique non-rim vertices (818 recorded counting repeats, maximum bank distance 0.485m). The existing generator preserves the source's even-odd topology including mapped islands rather than guessing individual banks or redefining the stage. The pinned source has an existing local self-intersection, so source-area correspondence is evaluated with even-odd scanlines, not an invented polygon repair. A 0.5m source/candidate scan across the five whole cell buffers finds 99.65–99.86% area intersection-over-union and no legitimate source water in their formerly odd scanline bands; all 39 ambiguous wet highway stations remain dry in complete source and candidate, at least 1110.68m from the complete relation bank. All 111 fitted cells were generated, exactly five changed, and precisely one water row in each changed; every non-land field and all other land rows are identical. The parity guard is unchanged. This is source topology correction, not evidence that a visible leak or missing river existed after the prior parity guard. Actual streamed verification remains pending.

### Shuswap Lake continuation across Salmon Arm–Revelstoke (2 January 2027; G02, G03, G16, G23)

The same complete OSM relation 2903415 (ODbL 1.0; NRCan-CanVec-10.0) is independently pinned in the adjacent section `assets/geodata/osm-roadside/hwy1-salmon-arm-revelstoke/raw/chunk-000.json.gz`, SHA256 `b2f9b32b7aeeb7f36c6b468a8917367c8db2e637842b33ede462281d07679d9d`, with 58 complete ways joining one outer and five inner closed rings. In the Salmon Arm–Revelstoke frame, four incomplete old water rows (`-6,-4`, `-7,-5`, `-8,-5`, `-6,-3`) match all 548 unique non-rim vertices within 0.3698m of the complete projected source banks. Each corrected cell row contains one closed ring; no other island or shore is inferred. The 0.5m even-odd plan comparison finds 13.225398 km² actual source lake within the formerly odd bands, 13.224823 km² recovered after quantized clipping (99.99565% overlap, whole-buffer area IoU 99.9882–99.9926%). No old ambiguous wet highway stations occurred in these four rows. The existing source supplement is selected by route ID and the four exact SHA-fingerprints; the pinned west-section source is unchanged. All 78 adjacent fitted land cells were regenerated, exactly four changed, only one water row each, and every non-land field and all other land rows are identical. Four source wet points (each at least 141m inside the full source shore) and three source dry points validate the restored membership; existing parity guard remains. No stage value was changed; actual paired streams on four representative tiles restored eight missing true-source wet points (2/10 to 10/10), retaining all 54 dry lane samples and exact road/shoulder/structure/rail geometry. Rendered triangle area increased 13.394963 to 24.510742 km² within those four tiles; no new surface diagnostics, hanging or uphill flags. Current sampled stages vary 328.114–329.680m ellipsoid, so stage accuracy and hardware imagery remain separate outstanding checks.

### Little Shuswap Lake complete source boundary (2 January 2027; G02, G03, G16, G23)

Distinct OSM water relation 11359982 (Little Shuswap Lake; ODbL 1.0) is pinned at `assets/geodata/osm-roadside/hwy1-kamloops-salmon-arm/raw/chunk-009.json.gz`, SHA256 `53d57a1f5951ea35e2c06e66e71a16c5875d5d76219646f135122b8a84fbf298`. Four exact source member geometries form one closed outer ring and no inner rings. Two incomplete raw water rows (`0,0` and `0,1`) match all 164 unique non-rim vertices within 0.3344m of the complete simplified projected bank. The 0.5m even-odd source-plan comparison finds 4.136194 km² genuine water in their former odd scanline bands; corrected clipping retains 4.136085 km² (99.99735%, whole buffered-cell area IoU 99.9888–99.9931%). No old ambiguous wet highway station flagged in these two cells. The generator changes precisely two water rows after fitting all 84 Kamloops–Salmon Arm cells, preserving the already restored larger Shuswap Lake relation and every other land, road, rail and scenery field. Source membership, exact generated-row parity and idempotence regressions pass. No stage change made. Actual paired tile027 restored all three missing source-true water probes (2/5 to 5/5), increasing the drawn water triangle area 2.162081 to 5.005000 km²; all 27 dry lane samples and road/shoulder/structure/rail geometry hashes are identical, no surface flags or hanging edges, uphill max remains 0.385926m.

Stage evidence is separately scoped: the [Water Survey of Canada historical station 08LE057 at Chase](https://wateroffice.ec.gc.ca/report/data_availability_e.html?parameter_type=Level&station=08LE057&type=historical) has data from 1949–1987, not a modern real-time gauge. The [1985 surface water data report, p.187](https://publications.gc.ca/collections/collection_2022/eccc/En36-407-1985.pdf#page=187) documents a 343.613m adjustment from the local gauge to historical GSC datum; May mean 2.285m and June mean 3.830m on the local gauge illustrate meaningful seasonal variation (345.898m and 347.443m historical GSC, not ellipsoidal). The pinned CGG2013a grid described above gives approximately −16.266m at the gauge coordinate, but the historic GSC realization/epoch has not been tied to CGVD2013 in this audit, so this conversion cannot certify the game's absolute lake elevation. The existing Little Shuswap scenery profile is primarily 328.39m WGS84 ellipsoid; it is distinct from the larger lake's 329.04m estimated scene profile. Do not conflate the two or substitute a historic observed stage without datum and seasonal design decisions. The actual five source-wet probes near local60.6km give 327.1498–327.2991m WGS84 ellipsoid (the existing scenery run ends local60km; the nearer scene profile is mostly328.39m). Exact stage accuracy, broader source coverage and hardware imagery remain open.

### Revelstoke–Golden km114.1 far pond native stage estimate (2 January 2027; G02, G03, G16, G23)

The actual tile051 water audit reports nine unsupported bank edges, maximum 7.556m, at race XZ(156408.155,131916.199), approximately 51.46446°, −117.19911° and 1.94km from the nearest highway station (section km114.100). The exact mapped water body is the first closed ring of cell `4,3` water row38 (raw row SHA256 `d0ba121c5b88f2f03b582b5028c21d4837d01b9f89105467a0432eb66fb6c862`, ring SHA256 `c3b2220c9683b593fdd6913e6ad6f7839cc68d4aa7ec7771f8bf42d22ea438b2`); it is distinct from repaired river row37. The maximum edge location is within approximately 0.18m of this mapped bank at the inferred source terrain height; the earlier report lacks the actual vertex Y. The existing kind0 pond profile generated 986.22m WGS84 ellipsoid using sparse terrain, with nearest raw pilot terrain vertices 270–282m away. An exact pinned native MRDEM range request recovered block225,65 (ETag and total source bytes as described above, 1,117,034 compressed bytes, compressed SHA256 `1c1c4586e7728b9da476b40844d25dd34482463191f424c7b0cc7577d6a41f6f`, decoded SHA256 `c7ff904f823a58d0ce0e95d5dd8aba8288a481a0e715500c3246cbc82feb2982`). Retained source crop 29×29 native 30m float pixels, `assets/geodata/revelstoke-051-pond/`, crop SHA256 `b262f2c9a616e214c9af82c90924e8c09db8310b0fa5eba3e25346e2d5eef250`, has 11 pixel centres inside the exact source pond (WGS84 ellipsoid range 975.292–979.540m). Nearby dry native banks at 978.43/978.97m explain the unsupported water excess. The native source generator uses the same still-water 30th-percentile estimator as the existing compiler, producing 975.94m estimated stage, not a surveyed free surface. Only the exact source-matched pond's five stage values change; centreline, widths, all other 739 encoded bodies in the section and all other route strings remain identical. Full compiler's `centre` path reproduces the exact five quantized positions/widths; targeted regeneration and `--check` are deterministic and use the same source helper. Static source course queries at all 43 mapped native-wet sample centres within the crop changed exclusively the 11 target pond centres, all 32 unrelated queries unchanged. No natural terrain generator, bank geometry or water outline is changed. Paired actual tile051 streams on the exact source correction remove all nine unsupported edges (max7.556m to zero); exact union-clipped pond water coverage increases 9359.944 to 9412.042m² (99.05 to 99.60% of mapped9449.75m²), interior5m wet samples372/377 to375/377 and all11 native wet samples remain visibly supported. Actual target level975.9385–975.9431m ellipsoid, depth0.120–2.535m at the native sample centres. All32 unrelated source-native mapped water samples retain exact water/ground/depth values; no new wet dry-bank sample, prior one edge triangle now sits0.102m below actual ground rather than0.472m above. Exact road/shoulder/structure/rail arrays and pavement warning unchanged; uphill max unchanged. Focused actual regression tests the real tile area coverage, dry bank and unrelated sample preservation. Hardware visual acceptance remains open.


### Burnaby Lake complete source water boundary (2 January 2027; G02, G03, G16, G23)

[OSM water relation2392999](https://www.openstreetmap.org/relation/2392999) (Burnaby Lake; ODbL 1.0) pinned `assets/geodata/osm-roadside/hope-highway-1/raw/chunk-005.json.gz`, SHA256 `9a8e76d68881a3a7c7fb8650caf857eaa905a2fd6f8abe5a439a457b3313a223`. Eight complete way geometries stitch exactly into one outer and two inner rings. Raw cell5,-4 row647 SHA256 `e7b973a6f1feb42f51cec851a65e2124c6caa32055d85382dbff0af9333ea348` (fitted row648) matches all662 unique non-rim vertices within0.352759m of the projected complete shoreline. The existing three open pieces cause750.5m of odd-crossing scanline bands; exact complete-source clipping restores506848.43 of507204.36m² legitimate lake area on those bands. Buffered-cell geographic plane IoU99.81247%. Existing adjacent cell6,-4 already has even crossings; unchanged neighbor disagrees with corrected source row by80.25m² in the 64m overlap strip, down from8345.75m², comparable to source versus existing neighbor94.25m². No other land, road, rail, scenery, or stage data changed. All119 Hope fitted cells regenerated; exactly one row of one asset changes to SHA256 `b17554c735a473c3da320b1ffbad7f0c68132463fb3b66e40a2cfb44ff1f3ad4`. Focused source regression and paired actual streaming at joined km33.2–35.4 verify restored six real-water probes, dry two source islands and two banks, identical115 road samples, identical pavement/structure/rail hashes, zero hanging water edges and unchanged existing pavement flags. Actual sheet area increased490368.274m². Estimated ellipsoidal surface variation remains a separately unresolved stage accuracy issue; no change to water profile.


### Schkam Lake complete source water boundary (2 January 2027; G02, G03, G16, G23)

[OSM water relation6796077](https://www.openstreetmap.org/relation/6796077) (Schkam Lake, locally Lake of the Woods; ODbL 1.0) pinned `assets/geodata/osm-roadside/hwy1-hope-cache-creek/raw/chunk-000.json.gz`, SHA256 `416a6cd7166bd6660d38ae13693e8f41b8992ea3863fb41790a0c209d149a747`. Five complete source ways stitch one exact closed outer ring, no inner rings. Raw and fitted cell1,-20 row12 SHA256 `cb6546f4bb88de3412111214598d8b0ff1f21c9a85caec8cee922f4119cd9aa1` matches all24 old unique non-rim vertices within0.4553m of the projected complete shoreline; three incomplete old pieces cause128.5m of odd bands. 0.5m source-plane comparison recovers34740.84 of34743.12m² legitimate water in formerly odd bands, whole buffered-cell IoU99.90796%. Adjacent cell2,-20 already has even crossings and remains unchanged; disagreement with neighboring cell across64m overlap drops8235.25 to20.5m² (complete source versus existing neighbor29.25m²). Unrelated adjacent Fraser River row11 is not changed. The exact targeted generator fits all137 Hope–Cache Creek cells with only one area row of one asset changed to SHA256 `842889e4e9e0ce7840d0959ddc3943e2855d5425ed58bee3bbe23b82ba29f778`. Source regression and paired actual local km3.8–5.1 on tiles001/002 demonstrate restored five mapped wet probes, unchanged two wet controls, four dry banks, all70 road probes and road/shoulder/rail/structure hashes. Drawn water area +26348.502m²; existing unsupported edges improve seven(max7.44374m) to four(max6.36116m), uphill maxima unchanged. No stage, road or other land modification. Actual stage variation remains unresolved.


### Schkam Lake complete native source profile and bounded dry-bank cap (2 January 2027; G02, G03, G16, G23)

The complete mapped OSM lake is the exact union of fitted source water rows cell1,-20 row12 asset SHA842889e4e9e0ce7840d0959ddc3943e2855d5425ed58bee3bbe23b82ba29f778 and cell2,-20 row27 asset SHA861569e42cbe4743ed75d30177583857790fe1d2ad5786f0ea87f12ab023ec96, normalized polygon area169156.125m², bounds(7892,−80182.5,8630.5,−79783.5). Complete connected lake component was verified against near-cell fitted water rows. Native MRDEM 30m DTM official HTTPS COG `https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif`, ETag `"1bf055857edce86b1311967c8d88395e-9997"`, size83854027098B; exact If-Match range read HTTP206 bytes70131385642–70132560424,1174783B, native block231/41. Compressed SHA256 `e665596fb03a7ee590c216f36e5f0fbf7e2828d4f291058358d11cdd76bfa028`, decoded little-endian float32 pixel SHA `cc17fa802443339b34e901550c3f053bb11c58074a6ffe6c88b776b1c14a0191`. Retained bounded48x48 crop9216B SHA256 `8f48b2e1e3b20d99b8fc83657d8c72d3a5b7b9332429f5528776b13fc3c959ff` in `assets/geodata/schkam-lake-stage`, source EPSG3979 CGVD2013 orthometric; existing licensed CGG2013a vertical conversion. Exact fitted source polygon includes191 native pixel centres; existing 30th-percentile still-water estimator141.395311m WGS84 ellipsoid, min141.386570 and median141.400792m. The 130 core pixels >30m inside lake independently corroborate flat source support. Existing body5 means141.47m at its stale eastern reach; regenerate full source-based14-station centreline x7913–8614m instead of11 stations x8180–8619m, encode141.40m, no surveyed hydrometry or bathymetry. Exactly body5 of1224 Hope–Cache Creek encoded profiles replaced (old SHA69613fe428d3150771c0d861660b1e1618f3cf39b6ee4d621e9351559876efc7 → new SHA7991b90ce879232d9be1d2ba5b38ec1a098eaddcbca76ff332e39941ebe0f1ff), all six other route strings and untouched bodies byte-identical. Full water compiler and targeted `schkam_native_stage.py --check` use same exact source geometry and profile rules. `schkam_native_bank.py --check` deterministically renders the same retained native crop into a bounded dry-bank guard with native source tolerance5m and smooth outer2-cell fade; only still-water bank excavation local3.8–5.1km, never raises source terrain. Actual before/after combined stage and guard at tiles001/002: eight true source wet points flat141.39988–141.40064m, four dry bank heights exact (rejected isolated stage trial cut28.945m at a source dry hillside; native interpolated187.550m, prior and corrected actual181.606m), eight mapped surrounding brook actual stage/ground/depth exact, all70 lane probes exact dry, physical road/shoulder/rail/structure hashes exact. Remaining4 unsupported edges max6.361m eliminated, both uphill maxima and pavement faults unchanged. All176 native dry centre ground queries remain dry; mean elevation error9.3231→8.2674m, max residual43.5139m, 18 improve >1m,10 >5m, only one worsens >1m(2.09984m), none >5m. Permanent actual regression includes those controls and ≥98% actual wet supported coverage of130 native core points; no hardware FPS or surveyed level claim.


**Schkam matched actual visual and save-support checks.** Live Google satellite [source viewer](https://www.google.com/maps/@49.410159,-121.450152,1453m/data=!3m1!1e3) and July 2026 [Street View source pose](https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=49.4088268,-121.4470753&heading=326&pitch=0&fov=90) examined qualitatively by the reviewer, no Google imagery/geometry copied. Matched game shots use exact own413 code049c840d plus diagnostic runtime-only pre-outline cell/index reversal to original asset SHA b1a51d898703e28141ddf0687f67283f5d821d006f6a6e57078770d536b067d9 and stage/guard absent; candidate tested combined6dc146d with corrected cell SHA842889e4e9e0ce7840d0959ddc3943e2855d5425ed58bee3bbe23b82ba29f778. Identical temporary diagnostic camera/harness patch SHA63872eb8050585d6916bf25983074c18f96f36dbda818ef0b7414850cd50f5aa, baseline build SHA69306116b9d9b241a3820ae436cd78168ce2f056adc8824bf87372a146498fb8 and combined build SHA17888c978ed69308a10d887fc5f958b34e12790b78c84181ff599244d744920b. Genuine imported drives initially driving, then real Pause action for both CPU SwiftShader views; same north-up and road-facing camera readbacks, source center/heading, July11h clear,960×540 output/672×378 internal Minimum, no browser or game diagnostic errors. Actual joined chainages overhead175479.4464/175479.4477m and road175699.8223/175699.8067m. Overhead uses approximate1453m horizontal model footprint, road source eye49.4088268,−121.4470753 heading326°, estimated2.4m above nearest modeled road and4.91m from centerline; not exact Google sensor calibration. Water partition and severe false sheet-water cliff disappear. Minimum atmospheric haze, striped water appearance, sparse visible roadside trees and unclear source barrier remain; no hardware visual acceptance. Temporary hooks/data reversal not committed.

Separate actual terrain/save support pair exact own413049c vs combined6dc: `canSave` onRoad horizontal distance ≤ the sampled route width/2 + ROADSIDE_M (3m shoulder+1m verge), vertical road/CG clearance <5m and valid grounded/hop condition. Actual tile001/002 corridor local2.22–6.60km widths9–16.2m (max lateral envelope12.1m). 10m longitudinal/0.5m lateral grid tests actual terrain and highest support in road-height band −8/+5m across legal lateral envelope +2m wheel margin. All20,391 samples present; all16,455 sampled legal-envelope ground/support bit-identical;3,934/3,936 additional wheel-margin points exact, two outside legal envelope differ max2.343mm, none >5mm; road/shoulder/rail/structure hashes exact. Measured run31.82s/35.69s. No changed ground observed inside sampled eligible save envelope, but very far off-road historic replay trajectories may not match corrected terrain (largest sampled dry ground changes −27.9045m at422.543m lateral and +18.1283m at356.431m lateral). No physics/save format change, no blanket compatibility claim for every continuous surface point or far off-road replay.

### Cache Creek–Kamloops complete mapped river relation 1343703 (2 January 2027; G02, G03)

[OSM relation1343703](https://www.openstreetmap.org/relation/1343703) complete 17 source ways (one outer/six inner rings) pinned in `assets/geodata/osm-roadside/hwy1-cache-creek-kamloops/raw/chunk-005.json.gz` SHA256 `dd9dbd465f985afeefb8d9cc056fef2b1e100a0daf4f18f8adf46a90b024be67`. Independently matched all157 raw non-rim vertices within0.334751m; exact fingerprinted cell−4,−1 raw row24/fitted row26 replaced with five closed clipped rings. Source 0.5m parity scan restores60661.63 of60730.38m² genuine water within formerly odd bands, IoU99.82348%; east neighbor unchanged, common true wet area12070.25m² and overlap disagreement13.75m² versus source18.0m². Exact own428 targeted generator all57 section cells changed only this asset (when considered independently; second independent row generated separately), old SHA `0203895548f4a75c2b9e6ed0a851b7b84ea9cf9ebe88e4ae106392dde715a959` to `d7fa62f179ed5730a29ca65293be83f5adfd4160b44f14ef78ec719872ba32db`; all690 indexed asset hashes verified. No stage change or surveyed elevation. Paired actual baseline/candidate native installer (23.25s/19.62s, each focused test1/1) restores all eight independently mapped wet points at 305.407–306.162m WGS84 ellipsoid, depth1.869–2.975m; four mapped source-island controls remain dry, of which two outside loaded surface and two actual height exact. Two other controls outside relation1343703 are independently confirmed wet in neighboring complete [OSM relation12576249](https://www.openstreetmap.org/relation/12576249) (pinned chunk003 SHA `fcae47ca5c5a62cf7f26c668271bf86036ab88e0bf9b287366f93ed8529010ef`, two complete ways stitched into one outer/one inner; all37 non-rim fitted row27 vertices match within0.326001m). Their actual stages and near-shore bed unchanged; farther submerged bed lowers0.705434m with depth4.494724→5.201094m, not a dry-bank flood or established surveyed bed discrepancy. Drawn water tile011 +60963.036m², tile012 unchanged; hanging/maximum uphill and existing pavement faults unchanged. All120 lanes exact/dry and road/shoulder/rail/structure hashes exact. All9933 sampled near-road terrain and support heights identical (8085 legal save envelope,1848 +2m wheel margin), no missing; far offshore bed changes not a universal historic off-road replay guarantee.
