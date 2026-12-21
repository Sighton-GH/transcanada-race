# Complete municipal building source acquisition

Development work for D01/D02/D27/D28 and G02/G03/G04/G24. No town or release gate is accepted by this document.

## Actual acquired coverage

The adopted West Vancouver municipal polygon selects 14,714 whole building footprints from Natural Resources Canada's optimized building dataset. There is no distance-to-highway cut, and five footprints crossing the municipality boundary retain their complete original geometry. The selected Parquet preserves the original WKB and every source attribute; a separate GeoJSON export preserves coordinates and properties exactly. The complete municipal public-road extract remains a separate 2,332-segment NRN source inventory. Neither source inventory constitutes a finished playable town.

Primary sources:

- [NRCan open-data catalogue](https://open.canada.ca/data/en/dataset/7a5cda52-c7df-427f-9ced-26f19a8a64d6).
- [Official selective GeoParquet access documentation](https://nrcan.github.io/CanElevation/optimized_building_footprint/acces-python-gdal/).
- [Original versioned source bytes](https://ftp.maps.canada.ca/pub/nrcan_rncan/extraction/auto_building/auto_building_opti_2/auto_building_opti_2.parquet).
- [NRCan product specifications](https://ftp.maps.canada.ca/pub/nrcan_rncan/extraction/auto_building/pdf/AutoExtractBuilding_en_Specifications.pdf).
- [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

Required attribution: **Contains information licensed under the Open Government Licence – Canada.** Catalogue metadata, original specifications, raw byte ranges, version/ETag, lengths and SHA-256 hashes are preserved under `assets/geodata/building-sources/`. The whole-town selection and inventory are under `assets/geodata/town-buildings/`.

The source uses NAD83(CSRS), EPSG:4617. Its ground elevations use CGVD2013. They must pass through the explicit CGG2013a and horizontal datum conversion before sharing a WGS84 frame with road/terrain assets. Treating orthometric elevation as ellipsoidal height would place source buildings incorrectly.

## Bounded acquisition and reproducibility

`tools/geodata/http_ranges.py` accepts exact HTTP 206 responses only, checks the strong ETag on every request, rejects changed versions/full-body responses/incorrect ranges/truncation/unexpected content encoding, and enforces request and total byte budgets. Original source blocks are retained with hashes. Cache paths and cached content are checked before reuse. Only transient 429/502/503/504 responses and transport failures retry, with bounded backoff; 403 does not retry. The first actual source acquisition's 503 failure is retained, alongside the successful cached continuation. No access control was bypassed.

`acquire_town_buildings.py` uses official row-group and per-feature bounding boxes only as conservative candidate filters. A small float32 lookup allowance cannot change the final exact polygon intersection. Whole intersecting polygons are never cut to the boundary. Invalid source geometry would receive a separate predicate repair record while preserving original WKB; this extraction required none. Duplicate identities are rejected.

Reproduce with the pinned offline geodata requirements:

```sh
python tools/geodata/test_building_acquisition.py
python tools/geodata/acquire_town_buildings.py --boundary-id 121 --town-id west-vancouver
python tools/geodata/audit_town_buildings.py --town-id west-vancouver
```

The independent audit reads **every geometry in all 24 candidate row groups**, including rows rejected by the acquisition's per-feature bbox filter. It inspected 239,487 original records and found exactly the same 14,714 matches: zero missing, extra or changed source records. Original WKB and attributes compare exactly, and every GeoJSON geometry compares at zero coordinate tolerance. Nine transport/selection tests cover corrupt ranges/cache, explicit error responses, resource bounds, cross-boundary geometry, holes and disconnected parts. The actual source audit is distinct from those synthetic tests.

## Source quality and reconstruction limits

The actual records are 1,544 **Fair** and 13,170 **Poor** under NRCan's classification. Their observations date from 2016 and 2018–2019. This verifies complete selection from that source version; it does not prove present-day completeness. NRCan explains that height extrema come from classified LiDAR points and may include chimneys, tree branches and other objects. They are not guaranteed wall bases or roof surfaces; the source also does not consistently delimit courtyards.

The independent metric audit found five small footprint overlap pairs and no overlap exceeding half the smaller footprint. Some ground ranges exceed 30 m, and the largest connected footprint spans about 123,143 m². These are review targets, not permission to blindly extrude a giant constant-height block or to discard inconvenient buildings. `evidence/buildings/west-vancouver-source-audit.json` records exact identities, ranges, source quality and input hashes; the accompanying source map shows the full municipal selection and two detailed areas.

The municipality advertises a more detailed building layer with classification and estimated ground/roof elevations in its [open-data catalogue](https://mapping.westvancouver.ca/OD/dbo_OPENDATA_FILES_list.php). Direct acquisition of its download and public topography-service endpoints returned HTTP403 in this environment. That independent source remains unavailable here; no credentials or challenge bypass were attempted. The NRCan source remains usable for documented reconstruction work, with its limitations intact.

Roadside use (21 December 2026): footprints of this selection whose centroid is 16–240 m from the route are converted to WGS 84 and drawn beside the Hope drive as flat-roofed boxes at their LiDAR `heightmax` (2.5–60 m), clear of the road ([OSM-ROADSIDE.md](OSM-ROADSIDE.md)). That is scenery beside the highway, not a town: no street, interior or access is added, and the flags below stay false.

Remaining work includes terrain/vertical reconciliation; source-specific exterior reconstruction and uncertainty review; complete connected public streets, junctions and structures; shared visual/collision geometry; bounded loading; actual browser exploration; and geographic/visual acceptance. `fullTownPlayable`, `renderedBuildings` and `releaseAcceptance` remain false in this source inventory.
