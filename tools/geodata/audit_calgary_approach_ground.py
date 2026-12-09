"""Check an exposed road and verge against native ground over whole triangles."""

import argparse
from pathlib import Path

import numpy as np

from audit_first_release import read_checked
from compile_calgary_bridge_fixture import native_ground_grid, surface, transform
from compile_calgary_road_window import FLAGS
from compile_cypress_terrain_join import SEAM_TOLERANCE_M, VERGE_DROP_M, VERGE_M, terrain_boundary
from cypress_opening_ground import opening_corridor
from fit_approach_ground import ApproachCutLimitError, reconcile_ground, regular_triangles
from package_refined_overlays import encode, finite, require
from sample_copc_road_window import require_offline


def read_road_window_strips(window_dir, window):
    begin, seam, end = (window[k] for k in ("startChainageMetres", "seamChainageMetres", "endChainageMetres"))
    probes = window["terrainComparison"]["samples"]
    axis = [p["chainageMetres"] for p in probes[::3]]
    require(len(axis) >= 3 and len(probes) == 3 * len(axis) and all(map(finite, axis))
            and (axis[0], axis[-1]) == (begin, end) and begin < seam < end and seam in axis
            and all(a < b for a, b in zip(axis, axis[1:]))
            and all(p["chainageMetres"] == axis[i // 3] for i, p in enumerate(probes)),
            "Invalid road window stations")
    origin = window["terrainComparison"]["frameOrigin"]
    split = axis.index(seam)
    road_tiles = []
    for ref, (a, b) in zip(window["tiles"], ((0, split), (split, len(axis) - 1)), strict=True):
        tile = surface(window_dir, ref, "road", "offline-estimated-road-mesh-tile")
        mesh = tile["surface"]
        require(mesh["kind"] == "road" and (tile["startChainage"], tile["endChainage"]) == (axis[a], axis[b])
                and len(mesh["positions"]) == 6 * (b - a + 1)
                and np.array_equal(mesh["indices"], regular_triangles(b - a + 1, 2).ravel()),
                "Unexpected road strip topology")
        road_tiles.append(transform(tile["origin"], origin, np.array(mesh["positions"]).reshape(-1, 3)))
    seam_gap = float(np.linalg.norm(road_tiles[0][-2:] - road_tiles[1][:2], axis=1).max())
    require(seam_gap <= SEAM_TOLERANCE_M, "Road window edges do not meet")
    road = np.vstack((road_tiles[0], road_tiles[1][2:])).reshape(-1, 2, 3)
    return origin, axis, road, seam_gap


def road_verge(road):
    side = road[:, 1] - road[:, 0]
    side[:, 1] = 0
    widths = np.linalg.norm(side, axis=1)
    require(np.isfinite(road).all() and np.all(widths > 0), "Invalid approach edges")
    side /= widths[:, None]
    verge = road.copy()
    verge[:, 0] -= VERGE_M * side
    verge[:, 1] += VERGE_M * side
    verge[:, :, 1] -= VERGE_DROP_M
    return verge


def audit_approach(build, window_dir, window_sha):
    build, window_dir = map(require_offline, (build, window_dir))
    window = read_checked(window_dir, "manifest.json", window_sha)
    sections = window["sourceSections"]
    require(window["kind"] == "offline-estimated-road-mesh-window"
            and all(window[k] == value for k, value in FLAGS.items())
            and sections and all(s["structure"] == "None" for s in sections)
            and not (window["reversedOrDegenerateRoadTriangles"] or window["crossingContacts"]
                     or window["gradeReviewWindows"]), "Expected an unblocked exposed road window")
    origin, axis, road, seam_gap = read_road_window_strips(window_dir, window)
    verge = road_verge(road)
    folder = build / "first-release/terrain"
    terrain = read_checked(folder, "manifest.json", window["terrainManifestSha256"])
    refs = window["terrainInputs"]
    require(terrain["candidateContentSha256"] == window["canonicalRouteSha256"]
            and terrain["productionReady"] is False
            and all(ref in terrain["patches"] for ref in refs), "Unbound native terrain inputs")
    patches = [surface(folder, ref, "ground", "offline-mrdem-ground-patch") for ref in refs]
    require(all(all(ref[k] == patch[k] for k in ("row", "column", "pixelWindowSha256"))
                for ref, patch in zip(refs, patches, strict=True)), "Mismatched native terrain patch metadata")
    grid, native_gap = native_ground_grid(patches, origin)
    vertices, ground, _ = opening_corridor(grid, road.mean(axis=1))
    boundary = {index for edge in terrain_boundary(ground) for index in edge}
    triangles = regular_triangles(len(axis), 2)
    unprotected = np.zeros(len(triangles), dtype=bool)
    layers = [(layer.reshape(-1, 3), triangles, unprotected) for layer in (road, verge)]
    report = {
        **FLAGS, "kind": "offline-calgary-approach-ground-audit", "roadWindowManifestSha256": window_sha,
        "nativeTerrainManifestSha256": window["terrainManifestSha256"], "nativePatchSeamGapMetres": native_gap,
        "roadSeamGapMetres": seam_gap, "intervalMetres": [axis[0], axis[-1]], "collisionVerifiedMetres": 0,
        "continuouslyPlayableMetres": 0,
        "limitations": "Cuts are simulated for this report only. A positive gap measures road or verge above native "
                       "bare earth, not embankment geometry or structural support. No game surfaces are emitted.",
    }

    def station_span(face):
        return axis[face // 2:face // 2 + 2]

    names = ("road", "verge")

    def support_peaks(support):
        return {names[i]: dict(gapMetres=peak["gapMetres"], intervalMetres=station_span(peak["surfaceFaceIndex"]))
                for i, peak in support.items()}

    try:
        _, measurements = reconcile_ground(vertices, ground, layers, fixed_vertices=boundary, audit_support=True)
    except ApproachCutLimitError as error:
        return {**report, "cutCheck": "FAIL", "reason": str(error), "surface": names[error.surface_index],
                "failedIntervalMetres": station_span(error.face_index), "requiredCutMetres": error.required_m,
                "maximumSurfaceAboveNative": support_peaks(error.maximum_surface_above_native)}
    report.update(measurements, cutCheck="PASS")
    report["maximumSurfaceAboveNative"] = support_peaks(measurements["maximumSurfaceAboveNative"])
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calgary-build", type=Path, required=True)
    parser.add_argument("--window", type=Path, required=True)
    parser.add_argument("--sha256", required=True, help="Pinned SHA-256 of the road window manifest")
    args = parser.parse_args()
    print(encode(audit_approach(args.calgary_build, args.window, args.sha256)).decode(), end="")
