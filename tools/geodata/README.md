# Offline geographic pipeline

These tools build and validate actual licensed geographic input. The packaged first section is a development excerpt; it is not the full TransCanada campaign. No runtime third-party data requests are necessary.

### Horseshoe Bay lane and carriageway records (G02, G24)

Use `python3 tools/geodata/acquire_bc_highway_inventory.py` from the repository
root to fetch the BC Ministry of Transportation's Highway Profile and Road
Features Inventory. This does not require an API key. The tool reads the
licence from each catalogue record, requests the IDs of features intersecting
the opening highway's bounding box, then checks that it received every ID and
the complete polyline for each feature. It retains the provider's BC Albers
coordinates and route measures. A third ordinate is a **measure, not a height**.

The [December 2026 snapshot](../../assets/geodata/bc-mot-horseshoe-inventory-2861b32abd46a157.json)
has 77 highway profiles and 34 road inventory lines. Records `21424` and
`21118` identify the eastbound and westbound Trans-Canada carriageways,
respectively. The 21 profile records labelled Highway 1 are marked divided.
They are not 21 lanes, and they need not align one-to-one with federal road
segments. Do not use the nearest line alone to set traffic direction, especially
at the ferry approaches, ramps and overpasses. Neither dataset verifies deck
heights or legal turns. The query is for the highway excerpt, not a town boundary.

Contains information licensed under the
[Open Government Licence - British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61).

### National source pipeline

Install the pinned Python preprocessing requirements with `python -m pip install -r tools/geodata/requirements.txt`.

1. Run `python tools/geodata/acquire_nrn.py --cache /tmp` to acquire official provincial GeoPackages. The download cache is outside the repository. Download checksums and source edition names are preserved in the national source report. Existing valid archives are reused; failed partial downloads are never treated as complete.
2. Run `python tools/geodata/extract_national.py --cache /tmp`. This extracts real source-labelled route data, tests connectivity and records gaps. It does not fill a missing source edge with a straight line or claim a lane-valid campaign. Calgary's 16 Avenue connector is additionally source-selected: the City confirms its Trans-Canada identity at https://www.calgary.ca/planning/projects/calgary-west-trans-canada-corridor.html .
3. Run `python tools/geodata/acquire_manitoba.py` to acquire the separately licensed official Manitoba 2024 road geometry, then `python tools/geodata/reconcile_route.py`. The latter constructs a known-direction graph, records every source endpoint reconciliation, requires a PE-source endpoint beyond the bridge, and retains unverified source-direction states. It writes an offline candidate, never a production-world flag.
4. Run `python tools/geodata/extract_town.py` for the full source-named West Vancouver road inventory. Polygon/access/playability verification remains a separate required stage.
5. Run `python tools/geodata/build_horseshoe.py --nrn /tmp/nrn-bc/NRN_BC_14_0_GPKG_en.gpkg`. This reconstructs the 7.914 km excerpt from the exact input road geometry, committed LiDAR samples and the required MRDEM raster window. It checks the coordinate hash before accepting the committed road-height samples. Its cached MRDEM window defaults to `/tmp/tcr-mrdem-horseshoe.tif`.
6. To refresh the road-height observations for an unchanged horizontal route, run `python tools/geodata/sample_hrdem.py`, then rebuild. This streams only required 1 m HRDEM DTM/DSM raster blocks; it never downloads the national raster. Changing the horizontal route intentionally invalidates the old sample hash.
7. Run `python tools/geodata/archive_sources.py` to deterministically gzip the source snapshots and national candidate (`mtime=0`, no embedded filename), preserve both raw and compressed SHA-256/byte counts, and remove decompressed intermediates. Readers accept either raw JSON or the compressed committed copy. No generated source archive exceeds 24 MiB.
8. Run `python tools/geodata/audit_national.py`, `npx vitest run tests/world-geodesy.test.ts tests/world-tiles.test.ts` and the root verification commands. Manually inspect the actual road/collision rendering. Tests do not establish surveyed geographic fidelity or finished visuals.

## Full-length build inputs

Run `python tools/geodata/sample_national_elevation.py --workers 3 --spacing 30` for resumable, bounded native MRDEM acquisition along the entire actual candidate. It reads only touched raster blocks, persists incomplete acquisition explicitly, and records source versions and zero/missing sample counts. The default cache is `/tmp/tcr-mrdem-national`; on this execution host that path points to a workspace disk cache because the 4.9 GB `/tmp` filesystem filled. Do not store caches in Git. `vertical.py` checks the exact licensed geoid input checksum before converting orthometric observations to WGS84 ellipsoidal height.

Run `python tools/geodata/package_national.py`, then `python tools/geodata/audit_packages.py`. The output is an offline **build-input** manifest/tiles, not the runtime RoutePackage schema. It preserves 1:1 geometry, exact 25 km boundaries/checkpoints and source metadata while leaving unverified road/deck heights null. The resulting 232 tiles must not be promoted to the browser as complete driving coverage until road/structure/collision/town/visual verification is complete. Run `python tools/geodata/test_audit_national.py` for adversarial tests against the actual acquired source candidate.

## Municipal polygons and whole-town roads

Run `python tools/geodata/acquire_bc_boundaries.py` to acquire the official provincial polygons after checking their declared licence. Run `python tools/geodata/inventory_towns.py` to build the nationwide source-name inventory and extract every NRN road segment intersecting each matching/intersected BC municipal polygon. There is no town-distance clipping. The current outputs retain access/junction/road-age uncertainty rather than claiming full playability. Run `archive_sources.py` and `audit_national.py` after new source acquisition to refresh and verify archive hashes. All other provincial and unincorporated/ambiguous town boundaries remain required work.

For Manitoba, run `acquire_mb_boundaries.py`, `prepare_mb_boundaries.py`, then `inventory_manitoba_towns.py` from this directory. The first preserves all183 official records. The second crosschecks original native Esri rings against the GeoJSON export, records GIS-004 topology/inner-ring findings and produces strictly valid derived polygons without moving their coordinates. The third extracts full NRN records throughout each included municipality, including rural polygons and boundary-crossing links. Raw source responses and the initial BC inventory remain unchanged.

## Versioned Ottawa branch and source profiles

The initial shortest candidate misses Ottawa, so the mandatory Capital Run chapter cannot be placed there truthfully. Run `python tools/geodata/reconcile_route.py --via-ottawa --output-tag ottawa-v2` to create a separate source-based branch through actual known-eastbound Highway417. Versioned candidates are automatically archived as deterministic gzip with zero mtime; run `audit_national.py --candidate-version ottawa-v2` afterward. The old source candidate is historical evidence and must not be overwritten. The audit now rejects skipped source bends and inconsistent traversal orientation, beyond checking source-point membership.

Use `--candidate-version ottawa-v2` with `sample_national_elevation.py`, `sample_structure_elevation.py`, `build_road_profiles.py`, `package_national.py` and `audit_packages.py`, in that order. Every result has a versioned path and matching source hash. Structure acquisition reads actual native1m DTM/DSM pixels with persisted block caches, five lateral samples, at most4m longitudinal spacing and source approach anchors. Missing data remain missing. Ground reconstructions, exposed DSM candidates and covered-road portal hypotheses have distinct evidence classes; covered floors remain independently blocked. Build tiles keep these numeric proposals in `reconstructionCandidates`, separate from null verified-road fields.

`build_geographic_anchors.py --candidate-version ottawa-v2` exports all twelve story IDs using real source places, province entries and the actual bridge exit, plus structure markers, settlement candidates and a clearly fictional/unverified finale envelope. `sample_road_repairs.py --candidate-version ottawa-v2` targets measured grade/seam defects with further native source observations; it does not mutate the preceding profile snapshot or automatically certify a repair.

Run `python -m unittest discover -s tools/geodata -p 'test_*.py'` for the independently derived geoid checks and adversarial source, profile, story-anchor and municipal-hole regressions. These checks do not replace visual, collision or full-world acceptance.

Run `refine_road_profiles.py --candidate-version ottawa-v2` after targeted source acquisition to produce a separate native-source refinement. It records every bounded transition pin, rejects unsupported pins, and reports both physical suspect-grade distance and tangent discontinuities. The existing build tiles are not silently changed to use this derived revision. Run `sample_structure_supplement.py --candidate-version ottawa-v2` to acquire actual native2m observations only at missing1m locations; retain the different native resolutions and source assets.

For the independently discovered coarse Confederation Bridge trace, `sample_bridge_alignment.py` preserves full native1m cross-sections and generates the diagnostic JSON/PNG. `build_bridge_reconstruction.py` writes a separate measured-axis/profile candidate with unchanged shore endpoints and both real approach supports. It never mutates the source route or forces the rounded published bridge length. `audit_bridge_reconstruction.py` independently recomputes source deck selection, centre displacement, measured widths, geodesic length, height support, signed grades and approach joins. The failed median-only height candidate and negative evidence remain committed. Published builder roadway dimensions are a separate factual reference, not inferred from the wider LiDAR return footprint. Any adoption of the corrected bridge requires an explicitly new canonical geometry version and recalculated downstream chainage.

Run `snapshot_geodata.py --version ottawa-v2` only after source writes finish to preserve the current raw/decompressed checksums, deterministic gzip headers and byte bounds without rewriting the historical `source-archives.json` ledger. Native raster caches, downloaded provincial GeoPackages and temporary preprocessing files remain outside Git.

## Actual starting-grid support and fine terrain

`build_start_support.py` attaches the preserved real upstream NRN/HRDEM support samples to the current route, requiring an exact seam at canonical zero. `build_horseshoe.py` retains that support on deterministic rebuild. The original source observations and reconstruction method are in `horseshoe-start-support.json`; no synthetic apron or race-distance change is introduced.

For adaptive near-road terrain, export the actual mesh vertices with `TCR_WRITE_CORRIDOR_REQUESTS=1 npx vitest run tests/terrain-road-clearance.test.ts`. `sample_corridor_ground.py` acquires native HRDEM1m ground at those vertices. `attach_corridor_ground.py` validates source/request/frame consistency without changing the runtime by default; `--attach` updates the immutable terrain package and manifest when the preceding runtime increment is integrated. Rerun all actual collider clearance, vehicle-launch and browser visual checks on that changed package. The necessary ground cut under reconstructed road surfaces remains an explicit engineering reconstruction.

The first excerpt is selected by Dijkstra traversal of actual Highway 1 source segments between source nodes closest to the documented start and current development boundary. All original source vertices are retained, with geodesic densification at no more than 12 m spacing. This does not invent curvature between source observations. Checksum manifests and the build report identify what is and is not complete.

Raw packages, whole-town inventory, bridge/tunnel profiles, direction/lane graph, continuous streaming and full-route traversal remain mandatory. Do not reinterpret this tooling or selected data as a release PASS.
