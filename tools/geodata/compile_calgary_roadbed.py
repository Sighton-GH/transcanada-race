"""Build offline retaining fills for pinned, exposed Calgary road candidates."""

import argparse
from collections import Counter
import math
from pathlib import Path
import re

import numpy as np
from shapely import Polygon, coverage_is_valid

from audit_calgary_road_batch import MAX_WINDOWS
from audit_first_release import read_checked
from compile_calgary_road_window import FLAGS
from compile_cypress_terrain_join import terrain_boundary
from compile_world import atomic_write
from fit_approach_ground import GROUND_MARGIN_M, MAX_CUT_M, reconcile_ground, regular_triangles
from package_calgary_exposed_pilot import read_candidate_tile
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


MAX_FILL_DEPTH_M = 3.0
UP_FLIP = np.array([1., -1., 1.])


class RoadbedGeometryError(ValueError):
    pass


def roadbed_geometry(road, verge, ground, ground_faces):
    # A single top triangulation joins the unchanged pavement and outer verge.
    rows = np.stack((verge[::2], road[::2], road[1::2], verge[1::2]), axis=1)
    top = rows.reshape(-1, 3)
    faces = regular_triangles(len(rows), 4)
    fixed = np.ones(len(faces), dtype=bool)
    try:
        require(coverage_is_valid([Polygon(t[:, (0, 2)]) for t in top[faces]]),
                "Roadbed footprint overlaps itself")
        _, top_check = reconcile_ground(ground, ground_faces, [(top, faces, fixed)], audit_support=True)
        gap = top_check["maximumSurfaceAboveNative"][0]["gapMetres"]
        depth = math.ceil((gap + GROUND_MARGIN_M + 1e-7) * 100) / 100
        require(0 < depth <= MAX_FILL_DEPTH_M,
                f"Retaining fill needs {depth:.2f} m extrusion (method limit {MAX_FILL_DEPTH_M:g} m)")
        bottom = top - [0, depth, 0]
        # Flip the heights to reuse the full-area separation test below ground.
        _, bottom_check = reconcile_ground(ground * UP_FLIP, ground_faces, [(bottom * UP_FLIP, faces, fixed)])
    except ValueError as error:
        raise RoadbedGeometryError(str(error)) from error
    offset = len(top)
    walls = [(b, a, a + offset, b, a + offset, b + offset) for a, b in sorted(terrain_boundary(faces))]
    indices = np.concatenate((faces.ravel(), (faces[:, ::-1] + offset).ravel(), np.asarray(walls).ravel()))
    return {
        "positions": np.vstack((top, bottom)).ravel().tolist(),
        "indices": indices.tolist(),
    }, {
        "repairedGroundOverlapChecks": top_check["intersectionTests"],
        "maximumTopAboveRepairedGroundMetres": gap,
        "minimumTopAboveRepairedGroundMetres": -top_check["nativeMaximumTerrainMinusSurfaceMetres"],
        "extrusionDepthMetres": depth,
        "minimumBaseBelowRepairedGroundMetres": -bottom_check["nativeMaximumTerrainMinusSurfaceMetres"],
    }


def read_exposed_candidate(folder, digest, expected=None):
    manifest = read_checked(folder, "manifest.json", digest)
    interval = manifest["intervalMetres"]
    bounds = [interval[0], manifest["seamMetres"], *manifest.get("additionalSeamsMetres", []), interval[1]]
    require(manifest["kind"] == "offline-calgary-exposed-collision-candidate"
            and all(manifest[k] == v for k, v in FLAGS.items())
            and manifest["structuralSupportVerified"] is False
            and manifest["collisionVerifiedMetres"] == manifest["continuouslyPlayableMetres"] == 0
            and manifest["requiredSeparationMetres"] == GROUND_MARGIN_M
            and 0 <= manifest["terrainAudit"]["maximumCutMetres"] <= MAX_CUT_M
            and manifest["sharedTerrainEdges"] > 0
            and 3 <= len(bounds) <= 4 and all(map(finite, bounds)) and bounds[0] >= 0
            and all(a < b for a, b in zip(bounds, bounds[1:]))
            and len(manifest["tiles"]) == len(bounds) - 1, "Expected a pinned exposed road and terrain candidate")
    route_hash = manifest["canonicalRouteSha256"]
    if expected is not None:
        require((interval, route_hash, manifest["gradeManifestSha256"]) == expected,
                "Exposed candidate does not match its batch")
    origin = None
    strips = {"road": [], "shoulder": []}
    positions, triangles = [], []
    offset = 0
    for ref, lo, hi in zip(manifest["tiles"], bounds[:-1], bounds[1:], strict=True):
        name = f"candidate-{ref['sha256']}.json"
        require(ref["path"] == name, "Invalid exposed candidate tile path")
        tile = read_checked(folder, name, ref["sha256"], ref["bytes"])
        if origin is None:
            origin = tile["origin"]
            require(set(origin) == {"lat", "lon", "height"} and all(map(finite, origin.values()))
                    and abs(origin["lat"]) <= 90 and abs(origin["lon"]) <= 180, "Invalid roadbed frame")
        pavement, = (layer for layer in tile["surfaces"] if layer["kind"] == "road")
        count = len(pavement["positions"]) // 6
        require(2 <= count <= 16_384, "Invalid roadbed strip row count")
        decoded = read_candidate_tile(folder, ref, (lo, hi), route_hash, origin, count)
        for kind, parts in strips.items():
            vertices, _ = decoded[kind]
            require(not parts or np.array_equal(parts[-1][-2:], vertices[:2]), f"Unmatched {kind} seam")
            parts.append(vertices[2:] if parts else vertices)
        terrain, indices = decoded["terrain"]
        positions.append(terrain)
        triangles.append(indices.reshape(-1, 3) + offset)
        offset += len(terrain)
    return manifest, origin, tuple(np.concatenate(parts) for parts in (*strips.values(), positions, triangles))


def compile_roadbed(folder, digest, output, *, expected=None):
    manifest, origin, layers = read_exposed_candidate(folder, digest, expected)
    mesh, audit = roadbed_geometry(*layers)
    raw = encode({**FLAGS, "kind": "offline-calgary-retaining-fill-mesh", "origin": origin, **mesh})
    mesh_hash = sha(raw)
    name = f"fill-{mesh_hash}.json"
    report = {**FLAGS, "kind": "offline-calgary-retaining-fill", "sourceExposedCandidateSha256": digest,
              "canonicalRouteSha256": manifest["canonicalRouteSha256"],
              "intervalMetres": manifest["intervalMetres"], "origin": origin,
              "mesh": {"path": name, "sha256": mesh_hash, "bytes": len(raw)}, "audit": audit,
              "structuralSupportVerified": False, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
              "limitations": "Estimated vertical retaining fill, not observed civil structure. "
                             "Top contacts the source road and verge; do not install it over their colliders. "
                             "Terrain and source endpoints are unchanged. Exterior joins are not checked."}
    output.mkdir()
    atomic_write(output / name, raw)
    data = encode(report)
    atomic_write(output / "manifest.json", data)
    return {"manifestSha256": sha(data), "intervalMetres": report["intervalMetres"], "audit": audit}


def compile_batch(folder, digest, output):
    batch = read_checked(folder, "manifest.json", digest)
    windows = batch["windows"]
    lo, hi = batch["intervalMetres"]
    require(batch["kind"] == "offline-calgary-exposed-collision-candidate-batch"
            and all(batch[k] == v for k, v in FLAGS.items())
            and batch["collisionVerifiedMetres"] == batch["continuouslyPlayableMetres"] == 0
            and finite(lo) and finite(hi) and 0 <= lo < hi and 1 <= len(windows) <= MAX_WINDOWS,
            "Expected a pinned exposed road candidate batch")
    checkpoints = batch["checkpointsInIntervalMetres"]
    first_checkpoint = max(25_000, math.ceil(lo / 25_000) * 25_000)
    require(checkpoints == list(range(first_checkpoint, int(hi) + 1, 25_000)),
            "Invalid canonical checkpoint schedule")
    previous = lo
    for index, row in enumerate(windows):
        start, end = row["intervalMetres"]
        label = f"window-{index:04d}"
        require(row["id"] == label and finite(end) and start == previous < end <= hi
                and not any(start < c < end for c in checkpoints)
                and row["status"] in ("BUILT", "SCREENED OUT", "REJECTED"), "Invalid exposed batch window")
        if row["status"] == "BUILT":
            require(row["reportPath"] == f"{label}/manifest.json" and re.fullmatch("[a-f0-9]{64}", row["reportSha256"]),
                    "Unbound exposed candidate report")
        previous = end
    require(previous == hi, "Exposed batch has missing coverage")
    output.mkdir()
    results = []
    for row in windows:
        label, interval = row["id"], row["intervalMetres"]
        record = {"id": label, "intervalMetres": interval}
        if row["status"] != "BUILT":
            results.append({**record, "status": "NOT RUN", "sourceStatus": row["status"], "reason": row["reason"]})
            continue
        try:
            built = compile_roadbed(folder / label, row["reportSha256"], output / label,
                                    expected=(interval, batch["canonicalRouteSha256"], batch["gradeManifestSha256"]))
        except RoadbedGeometryError as error:
            results.append({**record, "status": "FAIL", "reason": str(error)})
        else:
            results.append({**record, "status": "PASS", "reportPath": f"{label}/manifest.json",
                            "reportSha256": built["manifestSha256"], "audit": built["audit"]})
    report = {**FLAGS, "kind": "offline-calgary-retaining-fill-batch", "sourceExposedBatchSha256": digest,
              "canonicalRouteSha256": batch["canonicalRouteSha256"], "intervalMetres": batch["intervalMetres"],
              "checkpointsInIntervalMetres": checkpoints, "counts": dict(Counter(r["status"] for r in results)),
              "generatedSpanMetres": math.fsum(r["intervalMetres"][1] - r["intervalMetres"][0]
                                             for r in results if r["status"] == "PASS"),
              "windows": results, "structuralSupportVerified": False, "collisionVerifiedMetres": 0,
              "continuouslyPlayableMetres": 0, "limitations": "Independent retaining-fill meshes. No exterior joins, "
                                                             "mapped structures, collision or drive tests."}
    data = encode(report)
    atomic_write(output / "manifest.json", data)
    return {"manifestSha256": sha(data), "counts": report["counts"], "generatedSpanMetres": report["generatedSpanMetres"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    selection = parser.add_mutually_exclusive_group(required=True)
    selection.add_argument("--window", type=Path, help="Pinned exposed road/terrain candidate directory")
    selection.add_argument("--batch", type=Path, help="Pinned exposed candidate batch directory")
    parser.add_argument("--sha256", required=True, help="SHA-256 of the input manifest.json")
    parser.add_argument("--output", type=Path, required=True, help="New offline directory")
    args = parser.parse_args()
    source, destination = map(require_offline, (args.window or args.batch, args.output))
    require(destination.parent.is_dir() and not destination.exists() and not destination.is_relative_to(source),
            "Choose a new offline output outside the inputs")
    build = compile_roadbed if args.window else compile_batch
    print(encode(build(source, args.sha256, destination)).decode(), end="")
