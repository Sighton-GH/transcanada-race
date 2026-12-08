"""Check the built terrain meshes in a common Earth-centred frame."""

import argparse
import gzip
import io
import json
from pathlib import Path
import re

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from package_refined_overlays import encode, finite, require, sha


MAX_PATCH_BYTES = 4 * 1024 * 1024
# This checks numerical agreement between representations of the same pixels,
# not the accuracy of the source raster or the height of a road.
SEAM_TOLERANCE_M = 0.00001


def patch_edges(path, descriptor, size):
    digest = descriptor["sha256"]
    require(isinstance(digest, str) and re.fullmatch(r"[0-9a-f]{64}", digest) is not None
            and descriptor["path"] == f"ground-{digest}.json.gz", "Invalid terrain patch address")
    path = path / descriptor["path"]
    with path.open("rb") as source:
        blob = source.read(MAX_PATCH_BYTES + 1)
    require(len(blob) == descriptor["bytes"] <= MAX_PATCH_BYTES and sha(blob) == digest, f"Corrupt patch: {path}")
    with gzip.GzipFile(fileobj=io.BytesIO(blob)) as compressed:
        raw = compressed.read(MAX_PATCH_BYTES + 1)
    require(len(raw) <= MAX_PATCH_BYTES, f"Expanded patch exceeds byte bound: {path}")
    patch = json.loads(raw)
    r, c = descriptor["row"], descriptor["column"]
    require(patch["kind"] == "offline-mrdem-ground-patch" and patch["schemaVersion"] == 1
            and patch["productionReady"] is patch["roadSurfaceVerified"] is False
            and (patch["row"], patch["column"]) == (r, c)
            and patch["pixelWindowSha256"] == descriptor["pixelWindowSha256"], f"Invalid patch metadata: {r}:{c}")
    mesh = patch["surface"]
    require(mesh["kind"] == "terrain" and len(mesh["positions"]) == size * size * 3
            and len(mesh["uvs"]) == size * size * 2 and len(mesh["indices"]) == (size - 1) ** 2 * 6,
            f"Unexpected terrain mesh topology: {r}:{c}")
    local = np.array(mesh["positions"], dtype=np.float64).reshape(size, size, 3)
    uv = np.array(mesh["uvs"], dtype=np.float64).reshape(size, size, 2)
    require(np.isfinite(local).all() and np.isfinite(uv).all(), f"Invalid terrain vertices: {r}:{c}")
    lat, lon, h = (patch["origin"][key] for key in ("lat", "lon", "height"))
    require(all(finite(v) for v in (lat, lon, h)) and abs(lat) <= 90 and abs(lon) <= 180,
            f"Invalid terrain frame: {r}:{c}")
    topocentric = Transformer.from_pipeline(f"+proj=topocentric +ellps=WGS84 +lat_0={lat} +lon_0={lon} +h_0={h}")

    def edge(points, uvs):
        east, up, north = points.T
        return np.stack(topocentric.transform(east, north, up, direction=TransformDirection.INVERSE,
                                               errcheck=True), axis=1), uvs.copy()

    return {name: edge(local[index], uv[index]) for name, index in (
        ("south", np.s_[0, :]), ("north", np.s_[-1, :]),
        ("west", np.s_[:, 0]), ("east", np.s_[:, -1]),
    )}


def audit(folder):
    raw = (folder / "manifest.json").read_bytes()
    manifest = json.loads(raw)
    plan_raw = (folder.parent / "terrain-plan.json").read_bytes()
    plan = json.loads(plan_raw)
    size = plan["patchIntervals"] + 1
    require(manifest["kind"] == "offline-first-release-terrain-manifest" and manifest["schemaVersion"] == 1
            and manifest["productionReady"] is False and sha(plan_raw) == manifest["planSha256"]
            and manifest["source"] == plan["source"] and 2 <= size <= 1024, "Unexpected terrain manifest")
    planned = [(p["row"], p["column"]) for p in plan["patches"]]
    descriptors = manifest["patches"]
    require(planned and sorted(set(planned)) == planned
            and planned == [(p["row"], p["column"]) for p in descriptors], "Unmeshed, repeated or unplanned patches")
    active, unsafe = {}, []
    previous_row, count, greatest = planned[0][0], 0, 0.0
    for p in descriptors:
        r, c = p["row"], p["column"]
        if r != previous_row:
            active = {key: edges for key, edges in active.items() if key[0] == r - 1}
            previous_row = r
        edges = patch_edges(folder, p, size)
        for neighbor, here, there in (((r - 1, c), "north", "south"), ((r, c - 1), "west", "east")):
            if neighbor not in active:
                continue
            here_xyz, here_uv = edges[here]
            there_xyz, there_uv = active[neighbor][there]
            error = float(np.linalg.norm(here_xyz - there_xyz, axis=1).max())
            uv_matches = bool(np.array_equal(here_uv, there_uv))
            count += 1
            greatest = max(greatest, error)
            if error > SEAM_TOLERANCE_M or not uv_matches:
                unsafe.append({"patch": [r, c], "neighbor": list(neighbor), "gapMetres": error, "uvMatches": uv_matches})
        active[r, c] = edges
    return {
        "schemaVersion": 1, "kind": "offline-terrain-seam-audit", "manifestSha256": sha(raw),
        "source": manifest["source"], "patches": len(descriptors), "adjacentEdgesChecked": count,
        "maximumGapMetres": greatest, "seamToleranceMetres": SEAM_TOLERANCE_M, "unsafeEdges": unsafe,
        "roadSurfaceVerified": False, "collisionVerified": False, "productionReady": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("terrain", type=Path, help="The first-release/terrain directory from compile_world.py")
    args = parser.parse_args()
    result = audit(args.terrain)
    print(encode(result).decode(), end="")
    return int(bool(result["unsafeEdges"]))


if __name__ == "__main__":
    raise SystemExit(main())
