"""Package one pinned, joined Calgary road candidate for the development loader."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from acquire_terrain_blocks import BLOCK_SIZE
from audit_calgary_approach_ground import read_native_ground_grid
from audit_first_release import read_checked, release_crossings
from build_horseshoe import local_frame
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_exposed_fixture import BOOTSTRAP_KIND, MAX_JOINED_WINDOWS, read_exposed_road
from compile_calgary_grade import SPACING_M
from compile_calgary_road_window import FLAGS, profile_rows, road_support
from compile_cypress_preview import point_at
from compile_terrain import CELL
from compile_world import NATIONAL, atomic_write, checked_tile, interpolation, mix, pilot_sections, write_pilot_artifacts
from fit_approach_ground import GROUND_MARGIN_M, MAX_CUT_M, regular_triangles
from lidar_approach_profile import fit_exposed_approach_profile
from lidar_bridge_profile import STRUCTURE_CONTACT_SCAN, read_bridge_window
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


def geo(point):
    return {key: point[key] for key in ("lat", "lon", "height")}


def read_candidate_tile(folder, ref, bounds, route_hash, origin, count):
    lo, hi = bounds
    path = f"candidate-{ref['sha256']}.json"
    require(ref["path"] == path and (ref["startChainageMetres"], ref["endChainageMetres"]) == bounds,
            "Invalid joined candidate tile address or interval")
    tile = read_checked(folder, path, ref["sha256"], ref["bytes"])
    require(tile["kind"] == "offline-calgary-exposed-collision-candidate-tile"
            and all(tile[k] == v for k, v in FLAGS.items())
            and (tile["startChainageMetres"], tile["endChainageMetres"]) == bounds
            and tile["canonicalRouteSha256"] == route_hash and tile["origin"] == origin,
            "Wrong joined candidate tile identity")
    result = {}
    for surface in tile["surfaces"]:
        kind = surface["kind"]
        vertices = np.array(surface["positions"], dtype=float).reshape(-1, 3)
        indices = np.asarray(surface["indices"])
        require(kind in {"road", "shoulder", "terrain"} and kind not in result
                and len(vertices) >= 3 and np.isfinite(vertices).all()
                and indices.ndim == 1 and len(indices) >= 3 and len(indices) % 3 == 0
                and np.issubdtype(indices.dtype, np.integer) and indices.min() >= 0 and indices.max() < len(vertices),
                "Invalid joined candidate surface")
        if kind != "terrain":
            require(len(vertices) == 2 * count
                    and np.array_equal(indices, regular_triangles(count, 2).ravel()),
                    "Joined road or shoulder strip does not match the source stations")
        result[kind] = (vertices, indices)
    require(len(result) == 3, "Missing joined candidate surface")
    return result


def pilot_source_span(national, start, end):
    refs = [ref for ref in national["tiles"] if ref["startChainage"] < end and start < ref["endChainage"]]
    require(refs and refs[0]["startChainage"] <= start and end <= refs[-1]["endChainage"],
            "The source tiles do not cover the pilot interval")
    samples, sections = [], []
    previous_end = refs[0]["startChainage"]
    for ref in refs:
        require(previous_end == ref["startChainage"], "The pilot source tiles are not contiguous")
        tile = checked_tile(ref)
        if samples:
            require(samples[-1] == tile["samples"][0], "The pilot source tiles disagree at their boundary")
        samples.extend(tile["samples"][1:] if samples else tile["samples"])
        sections.extend(tile["sourceSections"])
        previous_end = ref["endChainage"]
    return refs, {"samples": samples, "sourceSections": sections}


def read_span_bootstrap(build, candidate, report, origin):
    ref = report["nativeTerrainBootstrap"]
    path = f"bootstrap-{ref['sha256']}.json"
    require(ref["path"] == path, "Invalid native terrain bootstrap address")
    terrain = read_checked(candidate, path, ref["sha256"], ref["bytes"])
    rows, columns = terrain["rows"], terrain["columns"]
    r0, c0, r1, c1 = ref["pixelWindow"]
    positions = terrain["positions"]
    require(terrain["kind"] == BOOTSTRAP_KIND and all(terrain[k] == v for k, v in FLAGS.items())
            and terrain["origin"] == origin
            and all(terrain[k] == report[k] for k in ("canonicalRouteSha256", "terrainManifestSha256", "intervalMetres"))
            and type(rows) is type(columns) is int and 2 <= rows <= 512 and 2 <= columns <= 512
            and all(type(i) is int and i >= 0 for i in (r0, c0, r1, c1))
            and (rows, columns) == (r1 - r0, c1 - c0)
            and isinstance(positions, list) and len(positions) == 3 * rows * columns
            and all(map(finite, positions)), "Wrong native terrain bootstrap")
    native = read_checked(build / "first-release/terrain", "manifest.json", report["terrainManifestSha256"])
    require(native["kind"] == "offline-first-release-terrain-manifest" and native["productionReady"] is False
            and native["candidateContentSha256"] == report["canonicalRouteSha256"], "Wrong native terrain source")
    known = {(block["row"], block["column"]): block for block in native["sourceBlocks"]}
    covered = [(r, c) for r in range(r0 // BLOCK_SIZE, (r1 - 1) // BLOCK_SIZE + 1)
               for c in range(c0 // BLOCK_SIZE, (c1 - 1) // BLOCK_SIZE + 1)]
    require(len(known) == len(native["sourceBlocks"]) and all(key in known for key in covered)
            and ref["sourceBlocks"] == [known[key] for key in covered], "Bootstrap raster blocks do not match the pinned terrain")
    return np.asarray(positions, dtype=float).reshape(rows, columns, 3)


def lidar_approach_rows(grade_dir, grade, release, bounds, reports, lidar):
    """Reproduce the bounded fit from the same pinned observations as every road window."""
    folder, digest = lidar
    interval, returns, binding = read_bridge_window(folder, digest, grade["candidateContentSha256"])
    lo, hi = interval
    contacts, scan = release_crossings(grade_dir.parent, release, lo, hi)
    require(lo <= bounds[0] < bounds[1] <= hi and scan["status"] == STRUCTURE_CONTACT_SCAN and not contacts
            and not any(lo <= w["endChainage"] and w["startChainage"] <= hi for w in grade["gradeChangesForReview"]),
            "The pilot LiDAR fit needs an exposed observation interval without a crossing or flagged grade")
    rows, sections, _ = profile_rows(grade_dir, grade, max(0., lo - 3 * SPACING_M),
                                     min(grade["sourceLengthMetres"], hi + 3 * SPACING_M))
    revised, fit = fit_exposed_approach_profile(rows, sections, interval, returns)
    expected = {**binding, **fit, "structureContactScan": scan}
    require(all(report == expected for report in reports), "Road windows do not use the supplied exposed LiDAR fit")
    return revised, sections


def package_pilot(build, candidate, candidate_hash, before, after, output, *, third=None, following=(), lidar_approach=None):
    build, candidate, output = map(require_offline, (build, candidate, output))
    require(not following or (third is not None and len(following) <= MAX_JOINED_WINDOWS - 3),
            "Extended pilots require four to six ordered windows")
    specs = (before, after) if third is None else (before, after, third, *following)
    windows = [(require_offline(Path(directory)), digest) for directory, digest in specs]
    lidar = None if lidar_approach is None else (require_offline(Path(lidar_approach[0])), lidar_approach[1])
    inputs = (build, candidate, *(p for p, _ in windows)) + (() if lidar is None else (lidar[0],))
    require(not output.exists() and output.parent.is_dir()
            and all(not output.is_relative_to(path) for path in inputs),
            "Choose a fresh offline output outside the inputs")
    report = read_checked(candidate, "manifest.json", candidate_hash)
    start, end = report["intervalMetres"]
    seam = report["seamMetres"]
    extra = report.get("additionalSeamsMetres", [])
    has_bootstrap = "nativeTerrainBootstrap" in report
    boundaries = [start, seam, *extra, end]
    route_hash = report["canonicalRouteSha256"]
    require(report["kind"] == "offline-calgary-exposed-collision-candidate"
            and all(report[k] == v for k, v in FLAGS.items())
            and (report["sourceRoadWindowSha256"], report.get("adjacentRoadWindowSha256")) == (before[1], after[1])
            and report.get("thirdRoadWindowSha256") == (None if third is None else third[1])
            and report.get("followingRoadWindowSha256s", []) == [digest for _, digest in following]
            and (not following or has_bootstrap)
            and len(extra) == len(windows) - 2
            and all(map(finite, boundaries)) and start >= 0
            and all(a < b for a, b in zip(boundaries, boundaries[1:]))
            and len(report["tiles"]) == len(windows)
            and report["collisionVerifiedMetres"] == report["continuouslyPlayableMetres"] == 0
            and report["requiredSeparationMetres"] == GROUND_MARGIN_M
            and 0 <= report["terrainAudit"]["maximumCutMetres"] <= MAX_CUT_M
            and report["sharedTerrainEdges"] > 0, "Expected a pinned joined exposed candidate")
    loaded = [read_exposed_road(*spec) for spec in windows]
    west, origin, _, _ = loaded[0]
    axes = [axis for _, _, axis, _ in loaded]
    require(all((axis[0], axis[-1]) == (lo, hi)
                for axis, lo, hi in zip(axes, boundaries[:-1], boundaries[1:], strict=True))
            and all(window[key] == report[key] for window, *_ in loaded for key in (
                "canonicalRouteSha256", "gradeManifestSha256", "terrainManifestSha256", "attribution")),
            "Joined candidate does not match its road windows")
    grade_dir = build / "first-release/estimated-grade"
    grade = read_checked(grade_dir, "manifest.json", report["gradeManifestSha256"])
    release = read_checked(grade_dir.parent, "manifest.json", grade["releaseManifestSha256"])
    national = json.loads(NATIONAL.read_bytes())
    require(grade["kind"] == "offline-first-release-estimated-road-profile" and grade["schemaVersion"] == 1
            and grade["productionReady"] is grade["roadSurfaceVerified"] is False
            and release["kind"] == "offline-first-release-source-manifest" and release["schemaVersion"] == 1
            and release["productionReady"] is False and release["checkpointSpacingMetres"] == 25000
            and grade["candidateContentSha256"] == release["candidateContentSha256"] == national["candidateContentSha256"] == route_hash
            and end <= release["highwayEndChainageMetres"], "Source manifests do not bind this highway candidate")
    source_refs, source = pilot_source_span(national, start, end)
    source_span = ([dict(id=ref["id"], startChainageMetres=ref["startChainage"],
                         endChainageMetres=ref["endChainage"], contentSha256=ref["contentSha256"])
                    for ref in source_refs] if len(source_refs) > 1 else None)
    fits = [window.get("lidarApproachGrade") for window, *_ in loaded]
    if lidar is None:
        require(all(fit is None for fit in fits), "Supply pinned LiDAR returns for the fitted road windows")
        rows, sections, _ = profile_rows(grade_dir, grade, max(0, start - 3 * SPACING_M),
                                         min(grade["sourceLengthMetres"], end + 3 * SPACING_M))
    else:
        require(all(isinstance(fit, dict) for fit in fits), "Each pilot road window must use the same exposed LiDAR fit")
        rows, sections = lidar_approach_rows(grade_dir, grade, release, (start, end), fits, lidar)

    def provenance(sections):
        spans = pilot_sections({"sourceSections": sections}, start, end)
        return [(s["sourceId"], s["startChainage"], s["endChainage"], s["structure"]) for s in spans]

    spans = provenance(sections)
    require(spans == provenance(source["sourceSections"]) and all(s[3] == "None" for s in spans),
            "The exposed grade and source tile disagree on road section provenance")
    points = road_support(rows, sections, start, end)
    stations = [p["chainage"] for p in points]
    reference = [point_at(points, stations, s) for i, axis in enumerate(axes) for s in axis[bool(i):]]
    route_points = [{**p, "height": p["height"] - SURFACE_RISE_M, "chainage": p["chainage"] - start} for p in reference]
    local_axis = [p["chainage"] for p in route_points]
    length, local_seam = end - start, seam - start
    frame = local_frame(origin)
    mesh_tiles = []
    max_gap = 0.
    i = 0
    for ref, axis in zip(report["tiles"], axes, strict=True):
        points_at_tile = reference[i:i + len(axis)]
        i += len(axis) - 1
        tile = read_candidate_tile(candidate, ref, (axis[0], axis[-1]), route_hash, origin, len(axis))
        expected = frame(*[[p[k] for p in points_at_tile] for k in ("lon", "lat", "height")]).T
        centres = tile["road"][0].reshape(-1, 2, 3).mean(axis=1)
        max_gap = max(max_gap, float(np.linalg.norm(centres - expected, axis=1).max()))
        require(max_gap <= .02, "Joined pavement is over 2 cm from its pinned profile")
        midpoint = (axis[0] - start + axis[-1] - start) / 2
        tile_origin = geo(point_at(route_points, local_axis, midpoint))
        surfaces = []
        for kind in ("road", "terrain", "shoulder"):
            vertices, indices = tile[kind]
            if kind == "road":
                width = np.array([p["width"] for p in points_at_tile]) / 3
                along = np.array(axis) / 3
                uvs = np.column_stack((np.zeros(len(axis)), along, width, along)).reshape(-1, 2)
            else:
                uvs = vertices[:, (0, 2)] / (600 if kind == "terrain" else 1)
            surfaces.append(dict(kind=kind, uvs=uvs.ravel().tolist(), indices=indices.tolist(),
                                 positions=transform(origin, tile_origin, vertices).round(6).ravel().tolist()))
        mesh_tiles.append(dict(origin=tile_origin, surfaces=surfaces))
    if has_bootstrap:
        grid = read_span_bootstrap(build, candidate, report, origin)
    else:
        terrain_inputs = [ref for window, *_ in loaded for ref in window["terrainInputs"]]
        grid, _ = read_native_ground_grid(build, {**west, "terrainInputs": terrain_inputs}, origin, complete_rectangle=True)
    ground = source["samples"]
    datum = interpolation(start, [p[2] for p in ground], [p[4] - p[3] for p in ground], mix)
    checkpoints = [p["chainageMetres"] for p in release["checkpoints"] if start <= p["chainageMetres"] <= end]
    require(checkpoints == [s for s in range(25000, int(end) + 1, 25000) if start <= s],
            "Source checkpoint positions do not match the canonical interval")
    if has_bootstrap:
        require(all(s - start in local_axis for s in checkpoints), "Native block pilot must keep each exact checkpoint station")
    name = f"calgary-exposed-pilot-{candidate_hash[:16]}"
    title = "Calgary highway - isolated development fixture"
    limits = [
        f"Local 0 m is at canonical {start:,} m. This fixture has no connection to Horseshoe Bay.",
        "Road and verge are estimates. Support, turn permissions and checkpoint recovery are unverified.",
        ("Three tiles with a two-resident-tile budget in the headless handoff loader. Not a release or surveyed pavement."
         if third is not None else "Two fixed resident tiles. This is not a release or surveyed pavement."),
    ]
    if following:
        limits[-1] = f"{len(windows)} tiles with a two-resident-tile budget. Not a release or surveyed pavement."
    route = dict(schemaVersion=1, id=name, title=title, origin=origin, fullRouteComplete=False,
                 elevationStatus="Estimated road profile, not surveyed", meshVertexJoinsFromM=0,
                 sourceIds=list(dict.fromkeys(p["sourceId"] for p in route_points)), points=route_points)
    if source_span is not None or has_bootstrap:
        route["nationalChainageOffsetMetres"] = start
    terrain = dict(schemaVersion=1, id=name, sourceId="nrcan-mrdem-30-dtm", origin=origin,
                   rows=grid.shape[0], columns=grid.shape[1], positions=grid.ravel().tolist(),
                   heightDatum="WGS84 ellipsoidal in local east/up/north metres", nativeResolutionMetres=CELL,
                   renderGridSpacingMetres=[CELL, CELL], waterLevelLocal=datum - origin["height"])

    with TemporaryDirectory(dir=output.parent, prefix=".calgary-pilot-") as temporary:
        staged = Path(temporary) / "output"
        world = staged / "fixture-calgary-exposed/world"
        pilot = world / "stream-pilot"
        pilot.mkdir(parents=True)

        def write_package(kind, document):
            raw = encode(document)
            checksum = sha(raw)
            path = world / f"{kind}-{checksum[:16]}.json"
            atomic_write(path, raw)
            return path, dict(url=f"/world/{path.name}", sha256=checksum, bytes=len(raw))

        route_path, route_ref = write_package("route", route)
        terrain_path, terrain_ref = write_package("terrain", terrain)
        manifest = dict(schemaVersion=1, id=name, title=title, totalLength=length, fullRouteComplete=False,
                        coverage=title, attribution=report["attribution"], knownLimitations=limits, terrain=terrain_ref,
                        route=dict(**route_ref, id=name, startChainage=0, endChainage=length))
        atomic_write(world / "route-manifest.json", encode(manifest))
        road_reference = {**route, "points": [{**p, "height": r["height"]}
                                             for p, r in zip(route_points, reference, strict=True)]}
        write_pilot_artifacts(national, source_refs[0], source, pilot, None, sha(Path(__file__).read_bytes()),
                              manifest, road_reference, route_path, terrain_path, candidate_hash, seam_m=local_seam,
                              chainage_offset=start, mesh_arrays=mesh_tiles, ellipsoidal_road=True,
                              estimates=limits, height_datum="WGS84 ellipsoidal; estimated Calgary road profile",
                              additional_seams=tuple(s - start for s in extra), source_span=source_span)
        source_binding = (dict(sourceTileContentSha256=source_refs[0]["contentSha256"])
                          if source_span is None else dict(sourceTiles=source_span))
        result = {**FLAGS, "kind": "offline-calgary-exposed-development-pilot",
                  "candidateManifestSha256": candidate_hash, "canonicalRouteSha256": route_hash,
                  "canonicalIntervalMetres": [start, end], "canonicalSeamMetres": seam, "checkpointMetres": checkpoints,
                  "routeManifestSha256": sha((world / "route-manifest.json").read_bytes()),
                  "pilotManifestSha256": sha((pilot / "manifest.json").read_bytes()),
                  **source_binding, "maximumProfileCentreGapMetres": max_gap,
                  "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
        if extra:
            result["additionalCanonicalSeamsMetres"] = extra
        if lidar is not None:
            result["lidarApproachManifestSha256"] = lidar[1]
        raw = encode(result)
        atomic_write(staged / "manifest.json", raw)
        require(not output.exists(), "Output already exists")
        staged.rename(output)
    return {"manifestSha256": sha(raw), **result}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("build", "candidate", "output"):
        parser.add_argument(f"--{flag}", type=Path, required=True)
    parser.add_argument("--candidate-sha256", required=True)
    for flag in ("before", "after"):
        parser.add_argument(f"--{flag}", nargs=2, metavar=("ROAD_WINDOW", "SHA256"), required=True)
    parser.add_argument("--third", nargs=2, metavar=("ROAD_WINDOW", "SHA256"))
    parser.add_argument("--next-window", action="append", default=[], nargs=2, metavar=("ROAD_WINDOW", "SHA256"))
    parser.add_argument("--lidar-approach-window", nargs=2, metavar=("DIR", "SHA256"),
                        help="Pinned exposed-road returns used by all of the fitted road windows")
    args = parser.parse_args()
    print(json.dumps(package_pilot(args.build, args.candidate, args.candidate_sha256, args.before, args.after,
                                  args.output, third=args.third, following=args.next_window,
                                  lidar_approach=args.lidar_approach_window)))
