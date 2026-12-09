"""Package the first Cypress east bridge and an optional headless handoff fixture."""

import argparse
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_first_release import read_checked
from audit_terrain_patches import SEAM_TOLERANCE_M
from compile_calgary_road_window import FLAGS, MAX_WINDOW_M, profile_rows, road_support
from compile_cypress_preview import point_at
from compile_terrain import CELL, PATCH
from compile_world import NATIONAL, atomic_write, cached, checked_tile, write_pilot_artifacts
from fit_approach_ground import ApproachCutLimitError, GROUND_MARGIN_M, reconcile_ground, refine_grid, regular_triangles
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


START, SEAM, END = 10248, 10320, 10416
START_SUPPORT_M = 24
BRIDGE_ID = "NRN_BC_14_0_ROADSEG:61c33abf8a1641b79d1430e9743d83d1:106707:0"
FIXTURE_ID = "cypress-lidar-bridge-fixture-v1"
SURFACE_RISE_M = .12  # The bootstrap route sits below the installed road, as in the game.


def transform(source, target, positions):
    def frame(p):
        return Transformer.from_pipeline(
            f"+proj=topocentric +ellps=WGS84 +lat_0={p['lat']} +lon_0={p['lon']} +h_0={p['height']}")

    e, n, u = frame(target).transform(*frame(source).transform(
        *positions[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE, errcheck=True), errcheck=True)
    return np.column_stack((e, u, n))


def surface(folder, ref, prefix, kind):
    name = f"{prefix}-{ref['sha256']}.json.gz"
    require(ref["path"] == name, "Bad bridge fixture mesh address")
    mesh = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
    require(mesh["kind"] == kind and mesh["schemaVersion"] == 1
            and mesh["productionReady"] is mesh["roadSurfaceVerified"] is False, "Wrong bridge fixture mesh")
    return mesh


def native_ground_grid(patches, origin, *, maximum_patches=4):
    by_cell = {(patch["row"], patch["column"]): patch for patch in patches}
    require(1 <= len(by_cell) == len(patches) <= maximum_patches,
            f"Expected one to {maximum_patches} distinct native terrain patches")
    keys = sorted(by_cell)
    north, west = np.min(keys, axis=0)
    south, east = np.max(keys, axis=0)
    require((south - north + 1) * (east - west + 1) == len(keys), "Native terrain patches must form a filled rectangle")
    shape = ((south - north + 1) * PATCH + 1, (east - west + 1) * PATCH + 1)
    grid = np.empty((*shape, 3))
    written = np.zeros(shape, dtype=bool)
    seam_gap = 0.
    for row, column in keys:
        patch = by_cell[row, column]
        raw = patch["surface"]
        require(raw["kind"] == "terrain"
                and np.array_equal(raw["indices"], regular_triangles(PATCH + 1, PATCH + 1).ravel()),
                "Wrong native terrain grid triangles")
        patch_grid = transform(patch["origin"], origin, np.array(raw["positions"]).reshape(-1, 3))
        patch_grid = patch_grid.reshape(PATCH + 1, PATCH + 1, 3)
        require(np.isfinite(patch_grid).all(), "Invalid native terrain vertices")
        # Patch addresses increase southward; vertices within a patch increase northward.
        r, c = (south - row) * PATCH, (column - west) * PATCH
        dest = grid[r:r + PATCH + 1, c:c + PATCH + 1]
        seen = written[r:r + PATCH + 1, c:c + PATCH + 1]
        if np.any(seen):
            seam_gap = max(seam_gap, float(np.linalg.norm(dest[seen] - patch_grid[seen], axis=1).max()))
            require(seam_gap <= SEAM_TOLERANCE_M, "Native terrain grid seam does not match")
        dest[~seen] = patch_grid[~seen]
        seen[:] = True
    require(written.all(), "Incomplete native terrain grid")
    return grid, seam_gap


def fixture_geometry(window, tiles, patches, origin, tile_origins, deck, *, start=START, handoff_seam=None):
    stations = np.array([p["chainageMetres"] for p in window["terrainComparison"]["samples"][::3]])
    split, = np.flatnonzero(stations == SEAM)
    extra_rows = [] if handoff_seam is None else [int(np.flatnonzero(stations == handoff_seam).item())]
    require(np.all(np.diff(stations) > 0) and stations[0] == start - START_SUPPORT_M and stations[-1] == window["endChainageMetres"]
            and all(bound in stations for bound in deck), "Missing exact road or structure boundaries")
    road_rows = []
    for tile, (tile_start, tile_end) in zip(tiles, ((0, split), (split, len(stations) - 1)), strict=True):
        road = tile["surface"]
        require(road["kind"] == "road" and (tile["startChainage"], tile["endChainage"]) == (stations[tile_start], stations[tile_end])
                and len(road["positions"]) == 6 * (tile_end - tile_start + 1)
                and np.array_equal(road["indices"], regular_triangles(tile_end - tile_start + 1, 2).ravel()),
                "Unexpected road strip format")
        road_rows.append(transform(tile["origin"], origin, np.array(road["positions"]).reshape(-1, 3)))
    require(np.linalg.norm(road_rows[0][-2:] - road_rows[1][:2], axis=1).max() <= .002, "Road edges do not meet")
    road = np.vstack((road_rows[0], road_rows[1][2:])).reshape(-1, 2, 3)
    side = road[:, 1] - road[:, 0]
    side[:, 1] = 0
    side /= np.linalg.norm(side, axis=1)[:, None]
    shoulder = road.copy()
    shoulder[:, 0] -= .75 * side
    shoulder[:, 1] += .75 * side
    shoulder[:, :, 1] -= .15

    grid, native_seam_gap = native_ground_grid(patches, origin)
    nearest = [np.unravel_index(np.argmin(np.sum((grid[:, :, (0, 2)] - p[[0, 2]])**2, axis=2)), grid.shape[:2])
               for p in shoulder.reshape(-1, 3)]
    row0, col0 = np.maximum(np.min(nearest, axis=0) - 5, 0)
    row1, col1 = np.minimum(np.max(nearest, axis=0) + 6, grid.shape[:2])
    cropped = grid[row0:row1, col0:col1]
    positions, faces = refine_grid(cropped, 2)
    lattice = np.arange(len(positions)).reshape(2 * cropped.shape[0] - 1, 2 * cropped.shape[1] - 1)
    boundary = np.r_[lattice[0], lattice[-1], lattice[1:-1, 0], lattice[1:-1, -1]]
    strip = regular_triangles(len(stations), 2)
    protected = np.repeat((stations[:-1] >= deck[0]) & (stations[:-1] < deck[1]), 2)
    try:
        positions, report = reconcile_ground(positions, faces, [
            (road.reshape(-1, 3), strip, protected),
            (shoulder.reshape(-1, 3), strip, protected),
        ], fixed_vertices=boundary)
    except ApproachCutLimitError as error:
        at = error.face_index // 2
        surface_kind = ('road', 'verge')[error.surface_index]
        raise ValueError(f'{error}; {surface_kind} at {stations[at]:.3f}-{stations[at + 1]:.3f} m canonical chainage') from error
    report["maximumNativeTerrainSeamGapMetres"] = native_seam_gap

    # Assign whole triangles from the common repaired grid, once each.
    centres = road.mean(axis=1)
    face_centres = positions[faces].mean(axis=1)[:, (0, 2)]
    tile_rows = [0, split, *extra_rows, len(stations) - 1]
    face_tiles = np.zeros(len(faces), dtype=int)
    for i, boundary_row in enumerate(tile_rows[1:-1]):
        tangent = (centres[boundary_row + 1] - centres[boundary_row - 1])[[0, 2]]
        after = (face_centres - centres[boundary_row, [0, 2]]) @ tangent >= 0
        require(not np.any(after & (face_tiles != i)), "Bridge terrain partition planes cross within the mesh")
        face_tiles[after] += 1

    def layer(kind, p, indices, uv, to):
        return {"kind": kind, "positions": transform(origin, to, p).ravel().tolist(),
                "indices": indices.ravel().tolist(), "uvs": uv.ravel().tolist()}

    meshes = []
    for i, (tile_origin, row_start, row_end) in enumerate(zip(tile_origins, tile_rows[:-1], tile_rows[1:], strict=True)):
        select = slice(row_start, row_end + 1)
        road_tile, shoulder_tile = (layer[select].reshape(-1, 3) for layer in (road, shoulder))
        road_indices = regular_triangles(row_end - row_start + 1, 2)
        road_uv = np.column_stack((np.tile([0, 1], row_end - row_start + 1)
                                   * np.linalg.norm((road[select, 1] - road[select, 0])[:, (0, 2)], axis=1).repeat(2) / 3,
                                   ((stations[select] - start) / 3).repeat(2)))
        selected = faces[face_tiles == i]
        require(len(selected) > 0, "Missing terrain on one side of fixture seam")
        ids, remap = np.unique(selected.ravel(), return_inverse=True)
        p = positions[ids]
        meshes.append({"origin": tile_origin, "surfaces": [
            layer("road", road_tile, road_indices, road_uv, tile_origin),
            layer("terrain", p, remap, p[:, (0, 2)] / 600, tile_origin),
            layer("shoulder", shoulder_tile, road_indices, shoulder_tile[:, (0, 2)], tile_origin),
        ]})
    return meshes, cropped.reshape(-1, 3).ravel().tolist(), cropped.shape[:2], report


def compile_fixture(build, window_dir, window_hash, output, cache, *, end=END, start=START, handoff_seam=None):
    build, window_dir, output, cache = map(require_offline, (build, window_dir, output, cache))
    require(output.parent.is_dir() and not output.exists() and all(
        output != p and output not in p.parents and p not in output.parents for p in (build, window_dir, cache)),
        "Choose a new fixture output separate from the inputs and cache")
    window = read_checked(window_dir, "manifest.json", window_hash)
    require(type(start) is int and START_SUPPORT_M <= start <= START, "Invalid bridge fixture starting chainage")
    support = start - START_SUPPORT_M
    require(finite(end) and END <= end <= support + MAX_WINDOW_M, "Invalid bridge fixture end chainage")
    end = int(end) if end == int(end) else end
    fixture_id = FIXTURE_ID if end == END else "cypress-lidar-bridge-east-fixture-v1"
    require(window["kind"] == "offline-estimated-road-mesh-window" and all(window[k] == v for k, v in FLAGS.items())
            and [window[k] for k in ("startChainageMetres", "seamChainageMetres", "endChainageMetres")] == [support, SEAM, end]
            and not window["crossingContacts"] and not window["reversedOrDegenerateRoadTriangles"]
            and not window["gradeReviewWindows"],
            f"Expected the unblocked {support:,}-{end:,} m bridge research window")
    fit = window["lidarBridgeGrade"]
    bridge, = (s for s in window["sourceSections"] if s["structure"] == "Bridge")
    deck = [bridge["startChainage"], bridge["endChainage"]]
    require(fit["bridgeSourceId"] == bridge["sourceId"] == BRIDGE_ID and fit["mappedBridgeMetres"] == deck
            and all(s["structure"] in ("None", "Bridge") for s in window["sourceSections"]), "Wrong mapped bridge fit")
    release = build / "first-release"
    grade_dir, terrain_dir = release / "estimated-grade", release / "terrain"
    grade = read_checked(grade_dir, "manifest.json", window["gradeManifestSha256"])
    terrain = read_checked(terrain_dir, "manifest.json", window["terrainManifestSha256"])
    source = json.loads(NATIONAL.read_bytes())
    require(grade["candidateContentSha256"] == terrain["candidateContentSha256"]
            == window["canonicalRouteSha256"] == source["candidateContentSha256"]
            and all(ref in terrain["patches"] for ref in window["terrainInputs"]), "Mismatched bridge sources")
    rows, sections, refs = profile_rows(grade_dir, grade, support - 32, end + 32)
    require(all(ref in window["profileInputs"] for ref in refs), "Wrong baseline profile tiles")
    geoid_offset = float(np.interp(start, [r[2] for r in rows], [r[5] - r[4] for r in rows]))
    corrections = {p["chainageMetres"]: p["reconstructedCGVD2013Metres"] - p["baselineCGVD2013Metres"]
                   for p in fit["fittedKnots"]}
    rows = [[*r[:5], r[5] + corrections.get(r[2], 0), r[6]] for r in rows]
    route_points = road_support(rows, sections, support, end)
    axis = [p["chainage"] for p in route_points]
    stations = {p["chainageMetres"] for p in window["terrainComparison"]["samples"]}
    if handoff_seam is not None:
        require(finite(handoff_seam) and SEAM < handoff_seam < end and handoff_seam in stations,
                "The handoff seam must be an existing road station after the bridge split")
        fixture_id = "cypress-lidar-bridge-handoff-fixture-v1"
    if start != START:
        fixture_id = f"cypress-lidar-bridge-approach-{start}{'-handoff' if handoff_seam is not None else ''}-fixture-v1"
    require(all(s in stations for s in axis if support < s < end), "Road profile is missing a source knot")
    clipped = []
    for s in sorted({start, *stations}):
        p = point_at(route_points, axis, s)
        clipped.append({**p, "height": p["height"] - SURFACE_RISE_M, "chainage": s - start})
    axis = [p["chainage"] for p in clipped]
    geo = lambda p: {key: p[key] for key in ("lat", "lon", "height")}
    origin = geo(point_at(clipped, axis, 0))
    seam = SEAM - start
    additional_seams = () if handoff_seam is None else (handoff_seam - start,)
    tile_boundaries = [0, seam, *additional_seams, end - start]
    tile_origins = [geo(point_at(clipped, axis, (a + b) / 2)) for a, b in zip(tile_boundaries, tile_boundaries[1:])]
    route = dict(schemaVersion=1, id=fixture_id, title="Cypress east bridge - isolated development fixture",
                 fullRouteComplete=False, origin=origin, elevationStatus="LiDAR-guided estimated deck and approaches",
                 sourceIds=list(dict.fromkeys([*(p["sourceId"] for p in clipped), fit["observationSourceId"]])),
                 points=[p for p in clipped if p["chainage"] >= 0], meshVertexJoinsFromM=0,
                 startApproach=[p for p in clipped if p["chainage"] <= 0])
    # Verify the upstream artifacts even on a cache hit.
    tiles = [surface(window_dir, ref, "road", "offline-estimated-road-mesh-tile") for ref in window["tiles"]]
    patches = []
    for ref in window["terrainInputs"]:
        patch = surface(terrain_dir, ref, "ground", "offline-mrdem-ground-patch")
        require(all(patch[key] == ref[key] for key in ("row", "column", "pixelWindowSha256")),
                "Mismatched native terrain grid metadata")
        patches.append(patch)
    compiler = sha(encode([sha(Path(__file__).with_name(name).read_bytes()) for name in
                           (Path(__file__).name, "fit_approach_ground.py", "compile_world.py", "compile_calgary_road_window.py",
                            "audit_terrain_patches.py", "compile_cypress_preview.py", "requirements.txt")]))
    cache.mkdir(parents=True, exist_ok=True)
    geometry, hit = cached(cache, [compiler, window_hash, start, handoff_seam], lambda: encode(
        fixture_geometry(window, tiles, patches, origin, tile_origins, deck, start=start, handoff_seam=handoff_seam)))
    meshes, positions, (nrows, columns), report = json.loads(geometry)
    world = output / ("fixture-bridge" if handoff_seam is None else "fixture-bridge-handoff") / "world"
    pilot = world / "stream-pilot"
    pilot.mkdir(parents=True)

    def write_payload(prefix, data):
        raw = encode(data)
        digest = sha(raw)
        path = world / f"{prefix}-{digest[:16]}.json"
        atomic_write(path, raw)
        return path, dict(url=f"/world/{path.name}", sha256=digest, bytes=len(raw))

    route_file, desc = write_payload("route", route)
    # Use the original grid for the engine bootstrap. The pilot installs the distinct refined terrain.
    native = dict(schemaVersion=1, id=fixture_id, sourceId="nrcan-mrdem-30-dtm", origin=origin, rows=nrows,
                  columns=columns, positions=positions, nativeResolutionMetres=CELL,
                  renderGridSpacingMetres=[CELL, CELL], heightDatum="WGS84 ellipsoidal to local east/up/north",
                  waterLevelLocal=geoid_offset - origin["height"])
    terrain_file, ground_desc = write_payload("terrain", native)
    attribution = window["attribution"]
    limitations = [f"Isolated test window. Zero is {start:,} m from Horseshoe Bay.",
                   "Estimated deck, verge and approach cuts; no surveyed clearance or abutment geometry.",
                   "Not for production. Lane connections and terrain outside the window are not verified."]
    length = end - start
    manifest = dict(schemaVersion=1, id=fixture_id, title=route["title"], fullRouteComplete=False,
                    totalLength=length, coverage=route["title"], attribution=attribution, knownLimitations=limitations,
                    route=dict(**desc, id=fixture_id, startChainage=0, endChainage=length), terrain=ground_desc)
    atomic_write(world / "route-manifest.json", encode(manifest))
    source_desc = source["tiles"][0]
    road_reference = {**route, "points": [{**p, "height": p["height"] + SURFACE_RISE_M} for p in route["points"]]}
    write_pilot_artifacts(source, source_desc, checked_tile(source_desc), pilot, cache, compiler, manifest, road_reference,
                          route_file, terrain_file, fit["windowManifestSha256"], seam_m=seam, chainage_offset=start,
                          mesh_arrays=meshes, ellipsoidal_road=True, estimates=limitations,
                          height_datum="CGVD2013 source estimates converted to WGS84 ellipsoidal metres",
                          additional_seams=additional_seams)
    audit = {**FLAGS, "kind": "offline-calgary-cypress-bridge-browser-fixture", "sourceWindowSha256": window_hash,
             "nativeTerrainPatches": window["terrainInputs"], "compilerSha256": compiler,
             "canonicalIntervalMetres": [start, end], "supportStartMetres": support, "bridgeMetres": deck,
             "seamMetres": SEAM, "reconstruction": report, "requiredSeparationMetres": GROUND_MARGIN_M,
             "pilotManifestSha256": sha((pilot / "manifest.json").read_bytes()),
             "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
    if handoff_seam is not None: audit["handoffSeamMetres"] = handoff_seam
    raw = encode(audit)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "meshCacheHit": hit}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("calgary-build", "road-window", "output", "cache"):
        parser.add_argument(f"--{arg}", type=Path, required=True)
    parser.add_argument("--road-window-sha256", required=True)
    parser.add_argument("--end-m", type=float, default=END, help="Canonical end matching the road window (default: 10416)")
    parser.add_argument("--start-m", type=int, default=START, help="Canonical fixture start after 24 m of road support")
    parser.add_argument("--handoff-seam-m", type=float, help="Optional extra split at an existing canonical road station")
    args = parser.parse_args()
    print(json.dumps(compile_fixture(args.calgary_build, args.road_window, args.road_window_sha256,
                                     args.output, args.cache, end=args.end_m, start=args.start_m, handoff_seam=args.handoff_seam_m)))
