# Offline geographic pipeline

These tools build and validate actual licensed geographic input. The packaged first section is a development excerpt; it is not the full TransCanada campaign. No runtime third-party data requests are necessary.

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

## Actual starting-grid support and fine terrain

`build_start_support.py` attaches the preserved real upstream NRN/HRDEM support samples to the current route, requiring an exact seam at canonical zero. `build_horseshoe.py` retains that support on deterministic rebuild. The original source observations and reconstruction method are in `horseshoe-start-support.json`; no synthetic apron or race-distance change is introduced.

For adaptive near-road terrain, export the actual mesh vertices with `TCR_WRITE_CORRIDOR_REQUESTS=1 npx vitest run tests/terrain-road-clearance.test.ts`. `sample_corridor_ground.py` acquires native HRDEM1m ground at those vertices. `attach_corridor_ground.py` validates source/request/frame consistency without changing the runtime by default; `--attach` updates the immutable terrain package and manifest when the preceding runtime increment is integrated. Rerun all actual collider clearance, vehicle-launch and browser visual checks on that changed package. The necessary ground cut under reconstructed road surfaces remains an explicit engineering reconstruction.

The first excerpt is selected by Dijkstra traversal of actual Highway 1 source segments between source nodes closest to the documented start and current development boundary. All original source vertices are retained, with geodesic densification at no more than 12 m spacing. This does not invent curvature between source observations. Checksum manifests and the build report identify what is and is not complete.

Raw packages, whole-town inventory, bridge/tunnel profiles, direction/lane graph, continuous streaming and full-route traversal remain mandatory. Do not reinterpret this tooling or selected data as a release PASS.
