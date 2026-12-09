"""Compare the Calgary highway grade with pinned LiDAR and 1 m raster heights."""

import argparse
from pathlib import Path

import numpy as np
from pyproj import Transformer

from acquire_hrdem_ground_crop import AFFINE, read_crop
from audit_first_release import read_checked, release_crossings
from compile_calgary_road_window import FLAGS, GRADE_SPACING_M, MAX_WINDOW_M, profile_rows
from lidar_bridge_profile import BIN_M, HALF_WIDTH_M, MIN_RETURNS, STRUCTURE_CONTACT_SCAN, read_bridge_window
from package_refined_overlays import encode, finite, require
from sample_copc_road_window import require_offline
from sample_lidar_road_window import source_legs
from structure_requests import candidate


def bilinear(array, col, row):
    j, i = np.floor(col).astype(int), np.floor(row).astype(int)
    require(((0 <= j) & (j + 1 < array.shape[1]) & (0 <= i) & (i + 1 < array.shape[0])).all(),
            "The 1 m crops must cover each centre station and all four surrounding pixels")
    w, t = col - j, row - i
    return ((1 - t) * ((1 - w) * array[i, j] + w * array[i, j + 1])
            + t * ((1 - w) * array[i + 1, j] + w * array[i + 1, j + 1]))


def compare(build, grade_sha, interval, lidar, dtm, dsm):
    start, end = interval
    require(all(map(finite, interval)) and 0 <= start < end <= start + MAX_WINDOW_M and (end - start) % BIN_M == 0,
            "Use an exposed interval of at most 2000 m containing whole 4 m bins")
    release_dir = require_offline(build) / "first-release"
    grade_dir = release_dir / "estimated-grade"
    grade = read_checked(grade_dir, "manifest.json", grade_sha)
    release = read_checked(release_dir, "manifest.json", grade["releaseManifestSha256"])
    route, route_sha = candidate("ottawa-v2")
    require(grade["kind"] == "offline-first-release-estimated-road-profile"
            and release["kind"] == "offline-first-release-source-manifest"
            and grade["schemaVersion"] == release["schemaVersion"] == 1
            and grade["productionReady"] is grade["roadSurfaceVerified"] is release["productionReady"] is False
            and grade["candidateContentSha256"] == release["candidateContentSha256"] == route_sha
            and end <= release["highwayEndChainageMetres"] <= release["sourceLengthMetres"] == grade["sourceLengthMetres"],
            "Expected a Calgary grade bound to the matching source highway before the connector")
    contacts, scan = release_crossings(release_dir, release, start, end)
    rows, sections, _ = profile_rows(grade_dir, grade, max(0, start - 3 * GRADE_SPACING_M),
                                    min(grade["sourceLengthMetres"], end + 3 * GRADE_SPACING_M))
    require(scan["status"] == STRUCTURE_CONTACT_SCAN and not contacts
            and all(s["structure"] == "None" for s in sections if s["startChainage"] < end and start < s["endChainage"]),
            "The centreline comparison requires exposed road without mapped structure contacts")

    (lo, hi), returns, lidar_ref = read_bridge_window(require_offline(Path(lidar[0])), lidar[1], route_sha)
    require(lo <= start < end <= hi, "The pinned LiDAR window must cover the full comparison interval")
    dtm_ref, ground = read_crop(require_offline(Path(dtm[0])), dtm[1])
    dsm_ref, visible = read_crop(require_offline(Path(dsm[0])), dsm[1], product="dsm")
    require(dtm_ref["sourceWindow"] == dsm_ref["sourceWindow"], "Use the same grid bounds for the DTM and DSM crops")
    r, c, _, _ = dtm_ref["sourceWindow"]
    stations = np.arange(start + BIN_M / 2, end, BIN_M)
    axis, nodes = source_legs(route, start, end)
    x, y = Transformer.from_crs(3157, 3979, always_xy=True).transform(
        *[np.interp(stations, axis, nodes[:, i]) for i in range(2)], errcheck=True)
    col, row = np.asarray(x) - AFFINE[2] - .5 - c, AFFINE[5] - np.asarray(y) - .5 - r
    dtm_heights, dsm_heights = bilinear(ground, col, row), bilinear(visible, col, row)
    estimate = np.interp(stations, [p[2] for p in rows], [p[4] for p in rows])
    centre = returns[(abs(returns[:, 1]) <= HALF_WIDTH_M) & (returns[:, 3] == 2)
                     & (returns[:, 4] == 1) & (returns[:, 5] == 1)]
    order = np.argsort(centre[:, 0], kind="stable")
    edges = np.searchsorted(centre[:, 0], np.arange(start, end + BIN_M, BIN_M), sorter=order)
    samples = []
    for station, a, b, g, v, z in zip(stations, edges[:-1], edges[1:], dtm_heights, dsm_heights, estimate, strict=True):
        require(b - a >= MIN_RETURNS, f"Insufficient ground-class single returns at {station:g} m")
        median = float(np.median(centre[order[a:b], 2]))
        samples.append(dict(stationMetres=float(station), lidarMedianM=median, count=int(b - a),
                            dtmM=float(g), dsmM=float(v), oldGradeM=float(z)))
    return {
        **FLAGS, "kind": "offline-calgary-centreline-height-comparison", "canonicalRouteSha256": route_sha,
        "gradeManifestSha256": grade_sha, "intervalMetres": [start, end], "heightDatum": dtm_ref["verticalDatum"],
        "binMetres": BIN_M, "lidarHalfWidthMetres": HALF_WIDTH_M, "lidar": lidar_ref,
        "cropPixelBounds": dtm_ref["sourceWindow"],
        "dtm": {"manifestSha256": dtm[1], "pixelArraySha256": dtm_ref["pixelArraySha256"]},
        "dsm": {"manifestSha256": dsm[1], "pixelArraySha256": dsm_ref["pixelArraySha256"]},
        "samples": samples, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "limitations": "LiDAR heights are medians of ground-class single returns within each centre band. Raster "
                       "heights are bilinear point samples at bin centres. Neither series identifies a carriageway, "
                       "surveyed pavement, structure or support. This tool does not fit or package a road.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calgary-build", type=Path, required=True)
    parser.add_argument("--grade-sha256", required=True)
    parser.add_argument("--interval", nargs=2, type=float, metavar=("START_M", "END_M"), required=True)
    for name in ("lidar", "dtm", "dsm"):
        parser.add_argument(f"--{name}", nargs=2, metavar=("DIR", "MANIFEST_SHA256"), required=True)
    args = parser.parse_args()
    print(encode(compare(args.calgary_build, args.grade_sha256, args.interval, args.lidar, args.dtm, args.dsm)).decode(),
          end="")
