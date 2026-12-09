"""Build a two-tile offline collision candidate from an exposed Calgary road window."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import math
from pathlib import Path
import re

import numpy as np

from audit_calgary_approach_ground import read_native_ground_grid, read_road_window_strips, road_verge, section_extents
from audit_calgary_road_batch import MAX_WINDOWS
from audit_first_release import read_checked
from compile_calgary_bridge_fixture import transform
from compile_calgary_road_window import FLAGS
from compile_cypress_terrain_join import SEAM_TOLERANCE_M, terrain_boundary
from compile_terrain import CELL
from compile_world import atomic_write
from cypress_opening_ground import opening_corridor
from fit_approach_ground import ApproachCutLimitError, GROUND_MARGIN_M, MAX_CUT_M, reconcile_ground, regular_triangles
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


def read_exposed_road(window_dir, window_hash):
    window = read_checked(window_dir, "manifest.json", window_hash)
    require(window["kind"] == "offline-estimated-road-mesh-window"
            and all(window[k] == v for k, v in FLAGS.items())
            and not (window["crossingContacts"] or window["gradeReviewWindows"]
                     or window["reversedOrDegenerateRoadTriangles"]),
            "Expected an exposed window without unresolved crossing, grade or mesh findings")
    origin, axis, pavement, _ = read_road_window_strips(window_dir, window)
    section_extents(window["sourceSections"], axis)
    return window, origin, axis, pavement


def compile_exposed_fixture(build, window_dir, window_hash, output, *, expected_window=None, adjacent=None, third=None):
    build, window_dir, output = map(require_offline, (build, window_dir, output))
    sources = [build, window_dir]
    require(third is None or adjacent is not None, "A third window needs a preceding adjacent window")
    neighbors = [(require_offline(Path(directory)), digest) for directory, digest in
                 (spec for spec in (adjacent, third) if spec is not None)]
    sources.extend(directory for directory, _ in neighbors)
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(p) for p in sources),
            "Choose a fresh offline output outside the inputs")
    window, origin, axis, pavement = read_exposed_road(window_dir, window_hash)
    if expected_window is not None:
        interval, route_hash, grade_hash = expected_window
        require([axis[0], axis[-1]] == interval and window["canonicalRouteSha256"] == route_hash
                and window["gradeManifestSha256"] == grade_hash, "Road window does not match the batch interval, route and grade")
    seams = [window["seamChainageMetres"]] if not neighbors else []
    joined = {}
    for i, (next_dir, next_hash) in enumerate(neighbors):
        next_window, next_origin, next_axis, next_road = read_exposed_road(next_dir, next_hash)
        require(axis[-1] == next_axis[0] and all(window[key] == next_window[key] for key in (
            "canonicalRouteSha256", "gradeManifestSha256", "terrainManifestSha256", "attribution")),
            "Adjacent road windows must share a canonical station and pinned sources")
        next_road = transform(next_origin, origin, next_road.reshape(-1, 3)).reshape(-1, 2, 3)
        gap = float(np.linalg.norm(pavement[-1] - next_road[0], axis=1).max())
        require(gap <= SEAM_TOLERANCE_M, "Adjacent road caps differ by more than 2 mm")
        seams.append(axis[-1])
        axis = [*axis, *next_axis[1:]]
        pavement = np.concatenate((pavement, next_road[1:]))
        window = {**window, "terrainInputs": [*window["terrainInputs"], *next_window["terrainInputs"]]}
        if i == 0:
            joined = {"adjacentRoadWindowSha256": next_hash, "inputRoadCapGapMetres": gap}
        else:
            joined.update(thirdRoadWindowSha256=next_hash, secondInputRoadCapGapMetres=gap,
                          additionalSeamsMetres=seams[1:])
    grid, native_gap = read_native_ground_grid(build, window, origin, complete_rectangle=bool(neighbors))
    verge = road_verge(pavement).reshape(-1, 3)
    ground, faces, _ = opening_corridor(grid, pavement.mean(axis=1))
    layer_faces = regular_triangles(len(axis), 2)
    unprotected = np.zeros(len(layer_faces), dtype=bool)
    boundary = {i for edge in terrain_boundary(faces) for i in edge}
    flat = pavement.reshape(-1, 3)
    repaired, terrain = reconcile_ground(ground, faces, [(flat, layer_faces, unprotected), (verge, layer_faces, unprotected)],
                                         fixed_vertices=boundary, audit_support=True)
    centres = pavement.mean(axis=1)
    # Keep chainage and the native grid fixed. Use the existing verge recipe and cut limit.
    rows = [axis.index(seam) for seam in seams]
    face_centres = repaired[faces].mean(axis=1)[:, (0, 2)]
    tile_index = np.zeros(len(faces), dtype=int)
    for i, row in enumerate(rows):
        along = centres[row + 1, (0, 2)] - centres[row - 1, (0, 2)]
        after = (face_centres - centres[row, (0, 2)]) @ along >= 0
        require(not np.any(after & (tile_index != i)), "Terrain splits are out of order")
        tile_index[after] = i + 1
    partitions = [faces[tile_index == i] for i in range(len(seams) + 1)]
    borders = [terrain_boundary(partition) for partition in partitions]
    shared_edge_counts = []
    for i in range(len(seams)):
        left, right = partitions[i:i + 2]
        left_boundary, right_boundary = borders[i:i + 2]
        shared = left_boundary & {(b, a) for a, b in right_boundary}
        require(len(left) and len(right) and shared and not left_boundary & right_boundary
                and np.array_equal(np.unique(list(shared)), np.intersect1d(left, right)),
                "Terrain split does not share complete boundary edges")
        shared_edge_counts.append(len(shared))
    if third is not None:
        require(not np.intersect1d(partitions[0], partitions[2]).size, "Nonadjacent terrain tiles meet")
        joined["sharedTerrainEdgesBySeam"] = shared_edge_counts

    def tile(lo, hi, native_faces):
        ids, back = np.unique(native_faces.ravel(), return_inverse=True)
        first, last = 2 * lo, 2 * (hi + 1)
        strips = layer_faces[2 * lo:2 * hi] - first

        def layer(kind, positions, indices):
            return dict(kind=kind, positions=positions.ravel().tolist(), indices=indices.ravel().tolist())

        return [layer("road", flat[first:last], strips), layer("shoulder", verge[first:last], strips),
                layer("terrain", repaired[ids], back)]

    stations = [0, *rows, len(axis) - 1]
    surfaces = [tile(a, b, ground) for a, b, ground in zip(stations[:-1], stations[1:], partitions, strict=True)]
    bounds = list(zip((axis[0], *seams), (*seams, axis[-1]), strict=True))
    output.mkdir()
    refs = []
    for mesh, (lo, hi) in zip(surfaces, bounds, strict=True):
        data = encode({**FLAGS, "kind": "offline-calgary-exposed-collision-candidate-tile",
                       "canonicalRouteSha256": window["canonicalRouteSha256"],
                       "startChainageMetres": lo, "endChainageMetres": hi, "origin": origin, "surfaces": mesh})
        digest = sha(data)
        name = f"candidate-{digest}.json"
        atomic_write(output / name, data)
        refs.append(dict(path=name, sha256=digest, bytes=len(data), startChainageMetres=lo, endChainageMetres=hi))

    report = {**FLAGS, **joined, "kind": "offline-calgary-exposed-collision-candidate",
              "canonicalRouteSha256": window["canonicalRouteSha256"], "sourceRoadWindowSha256": window_hash,
              "gradeManifestSha256": window["gradeManifestSha256"], "terrainManifestSha256": window["terrainManifestSha256"],
              "intervalMetres": [axis[0], axis[-1]], "seamMetres": seams[0], "tiles": refs,
              "heightDatum": "WGS84 ellipsoidal in local east/up/north metres", "nativeSpacingMetres": CELL,
              "nativePatchSeamGapMetres": native_gap, "sharedTerrainEdges": sum(shared_edge_counts),
              "requiredSeparationMetres": GROUND_MARGIN_M, "terrainAudit": terrain,
              "attribution": window["attribution"], "structuralSupportVerified": False,
              "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
              "limitations": ["An estimated pavement and verge over repaired terrain, not verified support.",
                              ("The two internal seams match; no join to exterior road windows checked."
                               if third is not None else "Only the two internal tile caps match; no join to adjacent road windows checked."),
                              "Not a runtime world package. No vehicle, campaign or browser validation."]}
    data = encode(report)
    atomic_write(output / "manifest.json", data)
    return {"manifestSha256": sha(data), "intervalMetres": report["intervalMetres"]}


def screen(window):
    if window["structureIntervals"]:
        return "mapped-structure"
    if window["meshStatus"] != "GENERATED":
        return "road-mesh-not-generated"
    for field, reason in (("foldedTriangles", "invalid-road-triangles"),
                          ("crossingContacts", "unresolved-crossing"), ("gradeReviewWindows", "unresolved-grade")):
        if window[field]:
            return reason
    terrain = window["terrainComparison"]
    if terrain["missingGround"] or terrain["missingRoad"]:
        return "incomplete-probes"
    peak = terrain["highestGroundRelativeToRoad"]["terrainMinusRoadMetres"]
    require(finite(peak), "Missing terrain probe height")
    return "probe-exceeds-cut-limit" if peak + GROUND_MARGIN_M > MAX_CUT_M else None


def compile_batch(build, batch_dir, batch_hash, output, jobs=2):
    build, batch_dir, output = map(require_offline, (build, batch_dir, output))
    require(1 <= jobs <= 4 and output.parent.is_dir() and not output.exists()
            and all(not output.is_relative_to(p) for p in (build, batch_dir)), "Invalid batch output or worker count")
    batch = read_checked(batch_dir, "manifest.json", batch_hash)
    require(batch["kind"] == "offline-calgary-road-mesh-batch-audit" and all(batch[k] == v for k, v in FLAGS.items()),
            "Expected a pinned, offline road batch")
    windows = batch["windows"]
    start, end = batch["intervalMetres"]
    checkpoints = batch["checkpointsInIntervalMetres"]
    require(all(map(finite, (start, end, batch["sourceLengthMetres"]))) and 0 <= start < end <= batch["sourceLengthMetres"]
            and 1 <= len(windows) <= MAX_WINDOWS
            and checkpoints == [s for s in range(25000, int(batch["sourceLengthMetres"]) + 1, 25000) if start <= s <= end],
            "Invalid road batch interval or checkpoint schedule")
    station = start
    for index, window in enumerate(windows):
        lo, hi = window["intervalMetres"]
        label = f"window-{index:04d}"
        require(window["id"] == label and finite(hi) and lo == station < hi <= end
                and not any(lo < checkpoint < hi for checkpoint in checkpoints),
                "Road batch gaps, overlaps or crosses a checkpoint inside a window")
        if window["meshStatus"] == "GENERATED":
            require(window["reportPath"] == f"{label}/manifest.json"
                    and re.fullmatch("[a-f0-9]{64}", window["reportSha256"]), "Unbound road window report")
        station = hi
    require(station == end, "Road batch ends before its declared coverage")
    output.mkdir()

    def materialize(window):
        label = window["id"]
        interval = window["intervalMetres"]
        result = {"id": label, "intervalMetres": interval}
        reason = screen(window)
        if reason:
            return {**result, "status": "SCREENED OUT", "reason": reason}
        expected = (interval, batch["candidateContentSha256"], batch["gradeManifestSha256"])
        try:
            compiled = compile_exposed_fixture(build, batch_dir / label, window["reportSha256"], output / label,
                                               expected_window=expected)
        except ApproachCutLimitError as error:
            return {**result, "status": "REJECTED", "reason": "full-width-cut-limit", "requiredCutMetres": error.required_m}
        except ValueError as error:
            return {**result, "status": "REJECTED", "reason": str(error)}
        return {**result, "status": "BUILT", "reportPath": f"{label}/manifest.json",
                "reportSha256": compiled["manifestSha256"]}

    with ThreadPoolExecutor(max_workers=jobs) as pool:
        outcomes = list(pool.map(materialize, windows))
    counts = dict(Counter(result["status"] for result in outcomes))
    compiled_metres = math.fsum(row["intervalMetres"][1] - row["intervalMetres"][0]
                                for row in outcomes if row["status"] == "BUILT")
    report = {**FLAGS, "kind": "offline-calgary-exposed-collision-candidate-batch", "sourceRoadBatchSha256": batch_hash,
              "canonicalRouteSha256": batch["candidateContentSha256"], "gradeManifestSha256": batch["gradeManifestSha256"],
              "intervalMetres": [start, end], "checkpointsInIntervalMetres": checkpoints, "counts": counts,
              "builtWindowMetres": compiled_metres, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
              "windows": outcomes,
              "limitations": "Built metres sum independent two-tile windows, not a connected route. Adjacent terrain "
                             "and verge joins, structure support and physics have not been tested."}
    data = encode(report)
    atomic_write(output / "manifest.json", data)
    return {"manifestSha256": sha(data), "counts": counts, "builtWindowMetres": compiled_metres}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("build", "output"):
        parser.add_argument(f"--{flag}", required=True, type=Path)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument("--window", type=Path)
    target.add_argument("--batch", type=Path)
    parser.add_argument("--window-sha256")
    parser.add_argument("--adjacent-window", nargs=2, metavar=("FOLDER", "SHA256"),
                        help="Join an immediately following window on the same native terrain lattice")
    parser.add_argument("--third-window", nargs=2, metavar=("FOLDER", "SHA256"),
                        help="Join a third window for a two-resident-tile handoff test")
    parser.add_argument("--batch-sha256")
    parser.add_argument("--jobs", type=int, default=2)
    args = parser.parse_args()
    if args.window:
        if not args.window_sha256 or args.batch_sha256:
            parser.error("--window requires --window-sha256")
        result = compile_exposed_fixture(args.build, args.window, args.window_sha256, args.output,
                                         adjacent=args.adjacent_window, third=args.third_window)
    else:
        if not args.batch_sha256 or args.window_sha256 or args.adjacent_window or args.third_window:
            parser.error("--batch requires --batch-sha256")
        result = compile_batch(args.build, args.batch, args.batch_sha256, args.output, args.jobs)
    print(encode(result).decode(), end="")
