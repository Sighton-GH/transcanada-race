"""Compare a pinned bridge road window with a native 1 m terrain crop."""

import argparse
import io
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely import get_coordinates
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from acquire_hrdem_ground_crop import AFFINE, ETAG, NODATA, URL, checked_crop
from audit_calgary_approach_ground import read_road_window_strips, road_verge
from audit_first_release import read_checked
from build_horseshoe import local_frame
from compile_calgary_road_window import FLAGS
from fit_approach_ground import GROUND_MARGIN_M, height_weights, regular_triangles
from lidar_bridge_profile import BIN_M, read_bridge_window, require_bound_hrdem_deck
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256, VerticalTransform


def read_ground_crop(folder, digest, origin, geoid):
    manifest = read_checked(folder, "manifest.json", digest)
    require(manifest["kind"] == "offline-hrdem-1m-ground-crop" and manifest["schemaVersion"] == 1
            and manifest["productionReady"] is False and manifest["path"] == "ground.npy"
            and manifest["sourceUrl"] == URL and manifest["sourceETag"] == ETAG
            and manifest["sourceCRS"] == "EPSG:3979" and tuple(manifest["sourceAffineTransform"]) == AFFINE
            and manifest["verticalDatum"] == "CGVD2013 orthometric metres", "Mismatched 1 m terrain crop")
    r, c, r1, c1 = checked_crop(manifest["sourceWindow"])
    shape = (r1 - r, c1 - c)
    pixel_bytes = 4 * shape[0] * shape[1]
    with (folder / "ground.npy").open("rb") as source:
        raw = source.read(pixel_bytes + 1024)
    require(len(raw) == manifest["bytes"] and sha(raw) == manifest["sha256"], "Changed 1 m terrain crop")
    with io.BytesIO(raw) as source:
        require(np.lib.format.read_magic(source) == (1, 0), "Expected NPY v1 terrain crop")
        dimensions, fortran, dtype = np.lib.format.read_array_header_1_0(source)
        offset = source.tell()
    require(dimensions == shape and not fortran and dtype == np.dtype("<f4") and len(raw) - offset == pixel_bytes
            and sha(raw[offset:]) == manifest["pixelArraySha256"], "Invalid 1 m terrain pixels")
    h = np.frombuffer(raw, dtype="<f4", offset=offset).reshape(shape)
    require(np.isfinite(h).all() and (h != NODATA).all(), "Missing 1 m ground heights")
    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Supply the pinned local CGG2013a grid")
    vertical = VerticalTransform(geoid)
    x, y = np.meshgrid(AFFINE[2] + np.arange(c, c1) + .5, AFFINE[5] - np.arange(r1 - 1, r - 1, -1) - .5)
    lon, lat = Transformer.from_crs(3979, 4617, always_xy=True).transform(x.ravel(), y.ravel(), errcheck=True)
    ground = local_frame(origin)(*vertical.convert(lon, lat, h[::-1].ravel().astype(float))).T
    require(np.isfinite(ground).all(), "Invalid 1 m terrain coordinates")
    return ground, regular_triangles(*shape), manifest["pixelArraySha256"]


def crossfall_fit(points, station):
    require(len(points) >= 32, f"Insufficient lateral returns at {station:g} m")
    # Positive LiDAR offsets are left of the centre line; positive fitted crossfall raises the right.
    design = np.column_stack((np.ones(len(points)), points[:, 0] - station, -points[:, 1]))
    first = np.linalg.lstsq(design, points[:, 2], rcond=None)[0]
    residuals = np.abs(design @ first - points[:, 2])
    use = residuals <= max(.08, 3 * np.median(residuals))
    require(use.mean() >= .85 and np.count_nonzero(use & (points[:, 1] < -1)) >= 16
            and np.count_nonzero(use & (points[:, 1] > 1)) >= 16, f"Unresolved lateral return layer at {station:g} m")
    design, heights = design[use], points[use, 2]
    fit, _, rank, _ = np.linalg.lstsq(design, heights, rcond=None)
    p95 = float(np.quantile(np.abs(design @ fit - heights), .95))
    require(rank == 3 and abs(fit[1]) <= .12 and abs(fit[2]) <= .08 and p95 <= .12,
            f"No consistent lateral surface at {station:g} m")
    return float(fit[2]), p95


def estimate_crossfall(road, axis, fit, rows):
    start, end = fit["observationIntervalMetres"]
    lo, hi = fit["mappedBridgeMetres"]
    centre = rows[(abs(rows[:, 1]) <= 2.5) & (rows[:, 4] == 1) & (rows[:, 5] == 1)]
    stations = [a["chainageMetres"] for a in fit["returnAnchors"]]
    require(start <= axis[0] < axis[-1] <= end and len(stations) >= 2
            and stations[0] <= axis[0] + BIN_M / 2 and stations[-1] >= axis[-1] - BIN_M / 2,
            "LiDAR crossfall does not cover the road window")
    slopes, spread = [], []
    for s in stations:
        points = centre[(s - BIN_M / 2 <= centre[:, 0]) & (centre[:, 0] < s + BIN_M / 2)]
        if lo <= s < hi:
            points = points[(points[:, 3] == 1) & (lo <= points[:, 0]) & (points[:, 0] < hi)]
        else:
            points = points[np.isin(points[:, 3], [1, 2]) & ((points[:, 0] < lo) if s < lo else (hi <= points[:, 0]))]
        value, p95 = crossfall_fit(points, s)
        slopes.append(value)
        spread.append(p95)
    width = np.linalg.norm((road[:, 1] - road[:, 0])[:, (0, 2)], axis=1)
    tested = road.copy()
    tested[:, :, 1] += (np.interp(axis, stations, slopes) * width / 2)[:, None] * np.array([-1, 1])
    return tested, {"bins": len(slopes), "rightCrossfallRange": [min(slopes), max(slopes)],
                    "maximumInlierP95ResidualMetres": max(spread)}


def extent_probe(ground, faces, axis, deck, road, *, verge=None):
    """Bound the vertical difference across each strip and report it by region."""
    if verge is None:
        verge = road_verge(road)
    layers = (road, verge)
    borders = np.concatenate(layers, axis=0).reshape(-1, 3)[:, (0, 2)]
    all_triangles = ground[faces]
    planar = all_triangles[:, :, (0, 2)]
    mask = ((planar.max(axis=1) >= borders.min(axis=0)) & (planar.min(axis=1) <= borders.max(axis=0))).all(axis=1)
    ground = all_triangles[mask]
    polys = [Polygon(t[:, (0, 2)]) for t in ground]
    require(all(p.is_valid and p.area > 0 for p in polys), "Invalid 1 m ground triangles")
    tree = STRtree(polys)
    strips = regular_triangles(len(axis), 2)
    report = {}
    for name, layer in zip(("road", "verge"), layers, strict=True):
        regions = {}
        for i, t in enumerate(layer.reshape(-1, 3)[strips]):
            left, right = axis[i // 2:i // 2 + 2]
            region = "westApproach" if right <= deck[0] else "eastApproach" if left >= deck[1] else "protectedDeck"
            span = [left, right]
            area = Polygon(t[:, (0, 2)])
            require(area.is_valid and area.area > 0 and not area.exterior.is_ccw, "Folded or degenerate road or verge")
            covered = 0.
            best, worst = -np.inf, -np.inf
            for j in tree.query(area, predicate="intersects"):
                hit = area.intersection(polys[j])
                if hit.is_empty:
                    continue
                covered += hit.area
                xy = get_coordinates(hit)
                diff = height_weights(ground[j], xy) @ ground[j, :, 1] - height_weights(t, xy) @ t[:, 1]
                best = max(best, -float(diff.min()))
                worst = max(worst, float(diff.max()))
            require(abs(covered - area.area) <= max(1e-6, area.area * 1e-7), "1 m ground does not cover the road and verge")
            entry = regions.setdefault(region, {})
            for key, peak in (("maximumGroundAboveSurface", worst), ("maximumSurfaceAboveGround", best)):
                if key not in entry or peak > entry[key]["metres"]:
                    entry[key] = {"metres": peak, "intervalMetres": span}
        report[name] = regions
    road_gap, verge_gap = (-report[name]["protectedDeck"]["maximumGroundAboveSurface"]["metres"]
                         for name in ("road", "verge"))
    return {"extents": report, "minimumPavementDeckGapMetres": road_gap, "minimumVergeDeckGapMetres": verge_gap,
            "deckClearanceCheck": "PASS" if min(road_gap, verge_gap) >= GROUND_MARGIN_M else "FAIL"}


def audit(window_dir, window_hash, crop_dir, crop_hash, geoid, lidar=None):
    window_dir, crop_dir, geoid = map(require_offline, (window_dir, crop_dir, geoid))
    window = read_checked(window_dir, "manifest.json", window_hash)
    require(window["kind"] == "offline-estimated-road-mesh-window" and all(window[k] == v for k, v in FLAGS.items())
            and not (window["reversedOrDegenerateRoadTriangles"] or window["crossingContacts"] or window["gradeReviewWindows"]),
            "Expected a bounded bridge research mesh without other blockers")
    fit = window["lidarBridgeGrade"]
    require_bound_hrdem_deck(fit, [s for s in window["sourceSections"] if s["structure"] == "Bridge"])
    origin, axis, road, seam_gap = read_road_window_strips(window_dir, window)
    deck = fit["mappedBridgeMetres"]
    require(axis[0] < deck[0] < deck[1] < axis[-1] and all(s in axis for s in deck), "Missing mapped deck boundaries")
    ground, faces, pixels = read_ground_crop(crop_dir, crop_hash, origin, geoid)
    result = {**FLAGS, "kind": "offline-hrdem-bridge-ground-audit", "windowManifestSha256": window_hash,
              "groundCropManifestSha256": crop_hash, "groundPixelArraySha256": pixels, "geoidSha256": GEOID_SHA256,
              "intervalMetres": [axis[0], axis[-1]], "mappedDeckMetres": deck, "roadSeamGapMetres": seam_gap,
              "requiredGapMetres": GROUND_MARGIN_M, "flat": extent_probe(ground, faces, axis, deck, road),
              "limitations": "Ground/road deltas compare top surfaces only. No support or underside clearance is established; "
                             "the crossfall candidate changes only the tested strip and is not exported or installed.",
              "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
    if lidar is not None:
        directory, digest = lidar
        interval, rows, ref = read_bridge_window(require_offline(Path(directory)), digest, window["canonicalRouteSha256"])
        require(list(interval) == fit["observationIntervalMetres"]
                and all(fit[k] == val for k, val in ref.items()), "Crossfall returns do not match the fitted bridge")
        tested, stats = estimate_crossfall(road, axis, fit, rows)
        result["crossfall"] = {**stats, **extent_probe(ground, faces, axis, deck, tested), "windowManifestSha256": digest}
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--window", type=Path, required=True)
    parser.add_argument("--window-sha256", required=True)
    parser.add_argument("--crop", type=Path, required=True)
    parser.add_argument("--crop-sha256", required=True)
    parser.add_argument("--geoid", type=Path, required=True)
    parser.add_argument("--lidar-crossfall", nargs=2, metavar=("DIR", "SHA256"))
    args = parser.parse_args()
    print(encode(audit(args.window, args.window_sha256, args.crop, args.crop_sha256, args.geoid,
                       args.lidar_crossfall)).decode(), end="")
