"""Compare the offline Cypress road fit, packaged heights and lateral LiDAR support."""

import argparse
import io
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from audit_first_release import read_checked
from cypress_road_research import DATA, HALF_LENGTH_M, START_M, WINDOW_SHA256, read_window, source_stations
from package_refined_overlays import ROOT, encode, finite, require, sha
from sample_lidar_road_window import FIELDS, source_legs
from structure_requests import candidate


def checked_returns(path, count, digest):
    raw = path.read_bytes()
    require(sha(raw) == digest, f"Changed projected returns: {path.name}")
    rows = np.load(io.BytesIO(raw), allow_pickle=False)
    require(rows.shape == (count, len(FIELDS)) and np.isfinite(rows).all(), "Invalid projected returns")
    return rows


def height_range(rows):
    if not len(rows):
        return None
    return [float(rows[:, 2].min()), float(rows[:, 2].max())]


def return_bands(rows, start, end, step, edges):
    result = []
    for lo in range(start, end, step):
        station = rows[(lo <= rows[:, 0]) & (rows[:, 0] < lo + step)]
        bands = []
        for left, right in zip(edges[:-1], edges[1:], strict=True):
            band = station[(left <= station[:, 1]) & (station[:, 1] < right)]
            ground = band[band[:, 3] == 2]
            bands.append({"returnCount": len(band), "allHeightRange": height_range(band),
                          "groundCount": len(ground), "groundHeightRange": height_range(ground)})
        result.append({"startChainage": lo, "endChainage": lo + step, "bands": bands})
    return result


def plane_support(rows, fit, left, right):
    along = rows[:, 0] - fit["chainageMetres"]
    select = ((np.abs(along) <= HALF_LENGTH_M) & (left <= rows[:, 1]) & (rows[:, 1] < right)
              & (rows[:, 3] == 2))
    ground, along = rows[select], along[select]
    expected = (fit["centreCGVD2013Metres"] + along * fit["forwardGrade"]
                - ground[:, 1] * fit["rightCrossfall"])
    return {"groundCount": len(ground), "p95AbsoluteHeightResidualMetres":
            float(np.percentile(np.abs(ground[:, 2] - expected), 95)) if len(ground) else None}


def audit(fit_folder, fit_window, wide_window):
    road, route_digest = candidate("ottawa-v2")
    evidence = json.loads((DATA / "cypress-bowl-lidar-2025.json").read_bytes())
    require(evidence["candidateContentSha256"] == route_digest, "Changed Ottawa-v2 source")
    seam, = [row for row in evidence["observations"] if row["kind"] == "excerpt-seam-profile-disagreement"]
    span, = [row for row in evidence["observations"] if row["kind"] == "covered-centreline-return-gap"]
    raw_manifest = (fit_folder / "manifest.json").read_bytes()
    manifest = json.loads(raw_manifest)
    require(manifest["kind"] == "offline-road-research-manifest"
            and manifest["productionReady"] is manifest["collisionReady"] is manifest["roadSurfaceReady"] is False
            and manifest["candidateContentSha256"] == route_digest
            and manifest["nativeWindowManifestSha256"] == WINDOW_SHA256
            and manifest["seamChainageMetres"] == seam["chainageMetres"], "Wrong Cypress research build")
    ref = manifest["profile"]
    require(ref["path"] == f"fit-{ref['sha256']}.json.gz", "Wrong Cypress fit asset path")
    fit = read_checked(fit_folder, ref["path"], ref["sha256"], ref["bytes"], compressed=True)
    require(fit["kind"] == "offline-road-research-fit"
            and fit["productionReady"] is fit["collisionReady"] is fit["roadSurfaceReady"] is False
            and fit["candidateContentSha256"] == route_digest
            and fit["nativeWindowManifestSha256"] == WINDOW_SHA256, "Wrong Cypress fit inputs")
    observations, native = read_window(fit_window, route_digest)
    require(manifest["nativeObservations"] == observations, "Wrong fit observations")
    method = evidence["method"]
    wide = checked_returns(wide_window, method["projectedWindowReturnCount"], method["projectedWindowNpySha256"])

    public = ROOT / "public"
    desc = json.loads((public / "world/route-manifest.json").read_bytes())["route"]
    require(desc["sha256"] == seam["excerptRouteSha256"] and desc["url"] == f"/world/route-{desc['sha256'][:16]}.json",
            "Packaged excerpt changed; compare with a new source binding")
    base = read_checked(public, desc["url"][1:], desc["sha256"], desc["bytes"])
    end = seam["chainageMetres"]
    axis, xy = source_legs(road, START_M, end)
    previous = [point for point in base["points"] if axis[0] <= point["chainage"] <= axis[-1]]
    stations = np.asarray([point["chainage"] for point in previous])
    require(len(stations) >= 2 and stations[0] <= START_M <= end <= stations[-1]
            and np.all(np.diff(stations) > 0) and abs(stations[-1] - end) <= .01
            and previous[-1]["height"] == seam["excerptReconstructionMetres"], "Unbound excerpt endpoint")
    x, y = Transformer.from_crs(4326, 3157, always_xy=True).transform(
        [point["lon"] for point in previous], [point["lat"] for point in previous], errcheck=True)
    alignment = np.linalg.norm(np.column_stack([x, y]) -
                               np.column_stack([np.interp(stations, axis, coord) for coord in xy.T]), axis=1)
    heights = np.asarray([point["height"] for point in previous])
    fits = fit["stations"]
    canonical, canonical_seam, canonical_end, _ = source_stations(road)
    axis_fit = np.asarray([item["chainageMetres"] for item in fits])
    require(canonical_seam == end and canonical_end < span["startChainage"]
            and list(axis_fit) == [point[2] for point in canonical]
            and all(finite(item[key]) for item in fits for key in
                    ("centreCGVD2013Metres", "forwardGrade", "rightCrossfall")),
            "Fit stations do not match the exposed source road")
    half_width = previous[-1]["width"] / 2
    require(3 < half_width <= observations["halfWidthMetres"], "Packaged edge is outside the LiDAR window")
    overlap, edge_support = [], []
    for item in fits:
        station = item["chainageMetres"]
        if station <= end:
            height = float(np.interp(station, stations, heights))
            overlap.append({"chainageMetres": station, "packagedHeightMetres": height,
                            "fitHeightMetres": item["centreCGVD2013Metres"],
                            "fitMinusPackagedMetres": item["centreCGVD2013Metres"] - height})
        edge_support.append({"chainageMetres": station, "left": plane_support(native, item, 3, half_width),
                             "right": plane_support(native, item, -half_width, -3)})

    raster_raw = (DATA / "horseshoe-hrdem-samples.json").read_bytes()
    raster = json.loads(raster_raw)
    coords = [[point["lon"], point["lat"]] for point in base["points"]]
    coord_hash = sha(json.dumps(coords, separators=(",", ":")).encode())
    ground = raster["samples"]["dtm"]
    require(raster["heightDatum"] == "CGVD2013" and raster["coordinatesSha256"] == coord_hash
            and len(ground) == len(coords), "Raster samples do not match the packaged road and datum")
    # Report the two near-identical endpoint stations separately instead of
    # extrapolating either source through the sub-centimetre chainage difference.
    fit_heights = [item["centreCGVD2013Metres"] for item in fits]
    paired = []
    for point, value in zip(base["points"], ground, strict=True):
        station = point["chainage"]
        if START_M <= station <= stations[-1]:
            require(finite(value), "Missing raster comparison observation")
            fit_station = min(station, end)
            lidar_height = float(np.interp(fit_station, axis_fit, fit_heights))
            paired.append({"packagedChainageMetres": station, "fitChainageMetres": fit_station,
                           "rasterGroundMetres": value, "fitHeightMetres": lidar_height,
                           "fitMinusRasterMetres": lidar_height - value})

    edges = (-22, -12, -8, -6, -4, -3, -1, 1, 3, 4, 6, 8, 12, 22)
    start, stop = span["startChainage"] - 8, span["endChainage"] + 8
    require(tuple(method["projectedWindowChainageMetres"]) == (7910, 8400)
            and method["projectedWindowHalfWidthMetres"] == 22
            and type(start) is int and type(stop) is int and (stop - start) % 2 == 0
            and 7910 <= start < stop <= 8400, "Crossing lies outside the pinned wide window")
    covered = return_bands(wide, start, stop, 2, edges)
    return {
        "schemaVersion": 1, "kind": "offline-cypress-join-audit", "productionReady": False,
        "roadSurfaceVerified": False, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "candidateContentSha256": route_digest, "packagedRouteSha256": desc["sha256"],
        "researchManifestSha256": sha(raw_manifest), "fitArchiveSha256": ref["sha256"],
        "fitObservationManifestSha256": WINDOW_SHA256, "coveredWindowSha256": method["projectedWindowNpySha256"],
        "heightDatum": evidence["heightDatum"],
        "approachSourceId": seam["sourceId"], "excerptEndSourceId": seam["previousSourceId"],
        "maximumSampledPlanarSeparationMetres": float(alignment.max()), "overlap": overlap,
        "rasterComparison": {"source": raster["source"], "sourceRecordSha256": sha(raster_raw), "stations": paired},
        "edgeSupport": {"comparisonHalfWidthMetres": half_width, "innerBandHalfWidthMetres": 3,
                        "stationHalfLengthMetres": HALF_LENGTH_M, "stations": edge_support},
        "coveredSpan": {**{key: span[key] for key in ("startChainage", "endChainage", "sourceId", "structureSourceId")},
                        "observationSourceId": evidence["source"]["id"], "leftPositiveBandEdgesMetres": edges,
                        "observations": covered},
        "limitations": [
            "Packaged route heights are compared as stored CGVD2013 values, not runtime tangent-frame coordinates.",
            "The fitted plane and packaged width do not identify lane edges, shoulders, or pavement.",
            "Lateral height ranges describe source returns, not a pavement classification or an underpass reconstruction.",
            "The crossing is not part of the fit. No existing mesh or route data were changed.",
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--research", type=Path, required=True, help="compile_world.py output's cypress-research directory")
    parser.add_argument("--fit-window", type=Path, required=True, help="Pinned 6 m half-width two-cloud observation directory")
    parser.add_argument("--covered-window", type=Path, required=True, help="Pinned 22 m half-width east cloud .npy")
    args = parser.parse_args()
    print(encode(audit(args.research, args.fit_window, args.covered_window)).decode(), end="")
