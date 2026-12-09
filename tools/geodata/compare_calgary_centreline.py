"""Compare the Calgary highway grade with pinned LiDAR and 1 m raster heights."""

import argparse
from pathlib import Path
import re

import numpy as np
from pyproj import Transformer

from acquire_hrdem_ground_crop import AFFINE, read_crop
from audit_first_release import read_checked, release_crossings
from audit_lidar_returns import read_returns
from compile_calgary_road_window import FLAGS, GRADE_SPACING_M, MAX_WINDOW_M, profile_rows
from lidar_bridge_profile import BIN_M, HALF_WIDTH_M, MIN_RETURNS, STRUCTURE_CONTACT_SCAN, read_bridge_window
from package_refined_overlays import encode, finite, require
from sample_copc_road_window import require_offline
from sample_lidar_road_window import source_legs
import sample_metro_vancouver_road_window as metro
from structure_requests import candidate


BAND_WIDTH_M = 1.0


def bilinear(array, col, row):
    j, i = np.floor(col).astype(int), np.floor(row).astype(int)
    require(((0 <= j) & (j + 1 < array.shape[1]) & (0 <= i) & (i + 1 < array.shape[0])).all(),
            "The 1 m crops must cover each sample and all four surrounding pixels")
    w, t = col - j, row - i
    return ((1 - t) * ((1 - w) * array[i, j] + w * array[i, j + 1])
            + t * ((1 - w) * array[i + 1, j] + w * array[i + 1, j + 1]))


def sample_rasters(ground, visible, bounds, easting, northing):
    r, c, _, _ = bounds
    x, y = Transformer.from_crs(3157, 3979, always_xy=True).transform(easting, northing, errcheck=True)
    col, row = np.asarray(x) - AFFINE[2] - .5 - c, AFFINE[5] - np.asarray(y) - .5 - r
    return bilinear(ground, col, row), bilinear(visible, col, row)


def centre_medians(returns, edges, stations):
    centre = returns[(abs(returns[:, 1]) <= HALF_WIDTH_M) & (returns[:, 3] == 2)
                     & (returns[:, 4] == 1) & (returns[:, 5] == 1)]
    order = np.argsort(centre[:, 0], kind="stable")
    bins = np.searchsorted(centre[:, 0], edges, sorter=order)
    for station, a, b in zip(stations, bins[:-1], bins[1:], strict=True):
        require(b - a >= MIN_RETURNS, f"Insufficient ground-class single returns at {station:g} m")
        yield int(b - a), float(np.median(centre[order[a:b], 2]))


def read_metro_window(directory, digest, route_sha, start, end):
    manifest = read_checked(directory, "manifest.json", digest)
    lo, hi = manifest["intervalMetres"]
    width = manifest["halfWidthMetres"]
    require(manifest["schemaVersion"] == 1 and manifest["kind"] == metro.WINDOW_KIND
            and manifest["candidateContentSha256"] == route_sha and manifest["endExclusive"] is True
            and manifest["productionReady"] is manifest["roadSurfaceVerified"] is False
            and manifest["fields"] == metro.NATIVE_FIELDS and manifest["archiveUrl"] == metro.ARCHIVE_URL
            and manifest["archiveETag"] == metro.ETAG and manifest["archiveBytes"] == metro.SIZE
            and manifest["metadataSha256"] == metro.METADATA_SHA256 and len(manifest["sources"]) == 1
            and all(map(finite, (lo, hi, width))) and 0 <= lo <= start < end <= hi <= lo + MAX_WINDOW_M
            and HALF_WIDTH_M <= width <= 25, "Expected a covering, pinned Metro Vancouver LiDAR window")
    source, = manifest["sources"]
    require(re.fullmatch(r"metrovancouver-2022-lidar:[0-9]{13}", source["sourceId"])
            and source["horizontalCRS"] == "EPSG:3157" and source["heightDatum"] == metro.HEIGHT_DATUM,
            "Unexpected Metro Vancouver LiDAR source or datum")
    return read_returns(directory, source, lo, hi, width), source


def band_samples(returns, offsets, width, edges, stations, axis, nodes, centre, ground, visible, bounds):
    half = BAND_WIDTH_M / 2
    require(1 <= len(offsets) <= 25 and all(finite(o) and abs(o) + half <= width for o in offsets)
            and all(b - a >= BAND_WIDTH_M for a, b in zip(offsets, offsets[1:])),
            "Use ordered, non-overlapping 1 m bands within the declared LiDAR width")
    legs = np.searchsorted(axis, stations, side="right") - 1
    along = nodes[legs + 1] - nodes[legs]
    length = np.linalg.norm(along, axis=1)
    require((length > 0).all(), "A lateral sample has a collapsed source leg")
    left = along[:, ::-1] * [-1, 1] / length[:, None]
    single = returns[(returns[:, 4] == 1) & (returns[:, 5] == 1)]

    def stats(rows, classification):
        z = rows[rows[:, 3] == classification, 2]
        return dict(count=len(z), p10MedianP90M=np.quantile(z, [.1, .5, .9]).tolist() if len(z) else None)

    bands = []
    for offset in offsets:
        crop_ground, crop_visible = sample_rasters(ground, visible, bounds, *(centre + offset * left).T)
        points = single[(offset - half <= single[:, 1]) & (single[:, 1] < offset + half)]
        points = points[np.argsort(points[:, 0], kind="stable")]
        bins = np.searchsorted(points[:, 0], edges)
        samples = []
        for s, a, b, g, v in zip(stations, bins[:-1], bins[1:], crop_ground, crop_visible, strict=True):
            local = points[a:b]
            samples.append(dict(stationMetres=float(s), dtmM=float(g), dsmM=float(v),
                                groundClass=stats(local, 2), unclassified=stats(local, 1)))
        bands.append(dict(centreOffsetMetres=offset, samples=samples))
    return {
        "bandWidthMetres": BAND_WIDTH_M, "bands": bands,
        "limits": "Offsets are signed left of the source route. Bands exclude their upper edge. "
                  "Raster points are at band centres; single returns are grouped by native class across the band. "
                  "Empty bands are not proof of missing pavement or support.",
    }


def compare(build, grade_sha, interval, lidar, dtm, dsm, *, lateral_offsets=(), metro_lidar=None):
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
    bounds = dtm_ref["sourceWindow"]
    edges = np.arange(start, end + BIN_M, BIN_M)
    stations = np.arange(start + BIN_M / 2, end, BIN_M)
    axis, nodes = source_legs(route, start, end)
    positions = [np.interp(stations, axis, nodes[:, i]) for i in range(2)]
    dtm_heights, dsm_heights = sample_rasters(ground, visible, bounds, *positions)
    estimate = np.interp(stations, [p[2] for p in rows], [p[4] for p in rows])
    primary = list(centre_medians(returns, edges, stations))
    samples = [dict(stationMetres=float(s), lidarMedianM=median, count=count, dtmM=float(g),
                    dsmM=float(v), oldGradeM=float(z)) for s, (count, median), g, v, z in
               zip(stations, primary, dtm_heights, dsm_heights, estimate, strict=True)]
    report = {
        **FLAGS, "kind": "offline-calgary-centreline-height-comparison", "canonicalRouteSha256": route_sha,
        "gradeManifestSha256": grade_sha, "intervalMetres": [start, end], "heightDatum": dtm_ref["verticalDatum"],
        "binMetres": BIN_M, "lidarHalfWidthMetres": HALF_WIDTH_M, "lidar": lidar_ref,
        "cropPixelBounds": bounds,
        "dtm": {"manifestSha256": dtm[1], "pixelArraySha256": dtm_ref["pixelArraySha256"]},
        "dsm": {"manifestSha256": dsm[1], "pixelArraySha256": dsm_ref["pixelArraySha256"]},
        "samples": samples, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "limitations": "LiDAR heights are medians of ground-class single returns within each centre band. Raster "
                       "heights are bilinear point samples at bin centres. Neither series identifies a carriageway, "
                       "surveyed pavement, structure or support. This tool does not fit or package a road.",
    }
    if lateral_offsets:
        lidar_manifest = read_checked(require_offline(Path(lidar[0])), "manifest.json", lidar[1])
        report["lateralComparison"] = band_samples(returns, lateral_offsets, lidar_manifest["halfWidthMetres"],
                                                   edges, stations, axis, nodes, np.column_stack(positions),
                                                   ground, visible, bounds)
    if metro_lidar is not None:
        directory, pin = metro_lidar
        independent, source = read_metro_window(require_offline(Path(directory)), pin, route_sha, start, end)
        secondary = list(centre_medians(independent, edges, stations))
        base_lidar, base_metro = primary[0][1], secondary[0][1]
        report["relativeLidarComparison"] = {
            "metroManifestSha256": pin, "metroArraySha256": source["sha256"], "metroSourceId": source["sourceId"],
            "metroHeightDatum": source["heightDatum"], "referenceStationMetres": float(stations[0]),
            "samples": [dict(stationMetres=float(s), lidarBcDeltaM=z - base_lidar, metroDeltaM=m - base_metro,
                             metroNativeMedianM=m, metroCount=n) for s, (_, z), (n, m) in
                        zip(stations, primary, secondary, strict=True)],
            "limits": "Each cloud's first-bin median is subtracted only from its own heights. "
                      "No cross-datum conversion, absolute agreement, or pavement classification.",
        }
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--calgary-build", type=Path, required=True)
    parser.add_argument("--grade-sha256", required=True)
    parser.add_argument("--interval", nargs=2, type=float, metavar=("START_M", "END_M"), required=True)
    parser.add_argument("--lateral-offsets", nargs="+", type=float, metavar="OFFSET_M", default=(),
                        help="Ordered centres of non-overlapping 1 m bands, negative right, positive left")
    parser.add_argument("--metro-lidar", nargs=2, metavar=("DIR", "MANIFEST_SHA256"),
                        help="Compare relative height change with separately acquired Metro Vancouver 2022 LiDAR")
    for name in ("lidar", "dtm", "dsm"):
        parser.add_argument(f"--{name}", nargs=2, metavar=("DIR", "MANIFEST_SHA256"), required=True)
    args = parser.parse_args()
    print(encode(compare(args.calgary_build, args.grade_sha256, args.interval, args.lidar, args.dtm, args.dsm,
                         lateral_offsets=args.lateral_offsets, metro_lidar=args.metro_lidar)).decode(),
          end="")
