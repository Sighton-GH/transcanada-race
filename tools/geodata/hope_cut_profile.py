"""Measure exposed Highway 1 profile and lateral ground evidence from pinned local sources."""

import argparse
from itertools import groupby
import re
from pathlib import Path

import numpy as np
from pyproj import Transformer

from acquire_hrdem_ground_crop import read_crop
from audit_cypress_surface_overlap import local_frame, pilot_tile
from audit_first_release import read_checked, release_crossings
from audit_lidar_returns import CGVD2013, read_returns
from compare_calgary_centreline import sample_rasters
from compile_calgary_grade import SPACING_M as GRADE_SPACING_M
from compile_calgary_road_window import FLAGS, profile_rows, road_support
from compile_world import atomic_write
from lidar_bridge_profile import BIN_M, HALF_WIDTH_M, MIN_RETURNS, STRUCTURE_CONTACT_SCAN
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline
from sample_lidar_road_window import FIELDS, source_legs
from structure_requests import candidate
from vertical import GEOID_SHA256, VerticalTransform


CELL_M = 1
LATERAL_HALF_WIDTH_M = 16
MIN_CELL_RETURNS = 4
MAX_CELL_SPREAD_M = .5
MAX_CLOUD_MEDIAN_GAP_M = .20
MAX_DSM_RESIDUAL_M = .20
MAX_GRADE = .12


def read_lidar(directory, digest, route_sha, interval):
    manifest = read_checked(directory, "manifest.json", digest)
    lo, hi = manifest["intervalMetres"]
    width = manifest["halfWidthMetres"]
    sources = manifest["sources"]
    source_ids = [source["sourceId"] for source in sources]
    require(manifest["kind"] == "offline-lidar-road-window" and manifest["schemaVersion"] == 1
            and manifest["candidateContentSha256"] == route_sha and manifest["horizontalCRS"] == "EPSG:3157"
            and manifest["heightDatum"] == CGVD2013 and manifest["fields"] == FIELDS and manifest["endExclusive"] is True
            and manifest["productionReady"] is manifest["roadSurfaceVerified"] is False
            and all(map(finite, (lo, hi, width))) and 0 <= lo <= interval[0] < interval[1] <= hi <= lo + 2000
            and LATERAL_HALF_WIDTH_M <= width <= 25 and 1 <= len(sources) <= 2
            and source_ids == sorted(set(source_ids))
            and all(re.fullmatch(r"lidarbc-point-cloud:[0-9]{1,13}", source_id) for source_id in source_ids),
            "Expected ordered, checksum-pinned LidarBC coverage for the exposed route")
    checked = []
    for source in sources:
        rows = read_returns(directory, source, lo, hi, width)
        ground = rows[(rows[:, 3] == 2) & (rows[:, 4] == 1) & (rows[:, 5] == 1)]
        checked.append(ground[np.argsort(ground[:, 0], kind="stable")])
    return checked, [{key: item[key] for key in ("sourceId", "cloudSha256", "sha256", "retainedReturns")} for item in sources]


def local_plane(points, station):
    """Fit centre height, signed longitudinal grade, and leftward crossfall to one observation bin."""
    if len(points) < 32:
        return None
    design = np.column_stack((np.ones(len(points)), points[:, 0] - station, points[:, 1]))
    first = np.linalg.lstsq(design, points[:, 2], rcond=None)[0]
    residual = np.abs(design @ first - points[:, 2])
    kept = residual <= max(.08, 3 * np.median(residual))
    if kept.mean() < .85 or min(np.count_nonzero(kept & (points[:, 1] * sign > 1)) for sign in (-1, 1)) < 16:
        return None
    fit, _, rank, _ = np.linalg.lstsq(design[kept], points[kept, 2], rcond=None)
    spread = float(np.quantile(np.abs(design[kept] @ fit - points[kept, 2]), .95))
    if rank != 3 or abs(fit[1]) > MAX_GRADE or abs(fit[2]) > .08 or spread > .12:
        return None
    return [float(value) for value in (*fit, spread)]


def centre_profile(clouds, start, end):
    centres = np.arange(start + BIN_M / 2, end, BIN_M)
    source_bins = []
    for cloud in clouds:
        narrow = cloud[abs(cloud[:, 1]) <= 2.5]
        splits = np.searchsorted(narrow[:, 0], np.arange(start, end + BIN_M, BIN_M))
        source_bins.append([narrow[a:b] for a, b in zip(splits[:-1], splits[1:])])
    observations = []
    for station, parts in zip(centres, zip(*source_bins, strict=True), strict=True):
        middle = [part[abs(part[:, 1]) <= HALF_WIDTH_M, 2] for part in parts]
        samples = np.concatenate(middle)
        require(len(samples) >= MIN_RETURNS, f"Missing road-aligned ground returns at {station:g} m")
        source_medians = [float(np.median(part)) if len(part) >= MIN_RETURNS else None for part in middle]
        overlapping = [value for value in source_medians if value is not None]
        require(not overlapping or max(overlapping) - min(overlapping) <= MAX_CLOUD_MEDIAN_GAP_M,
                f"LiDAR clouds disagree at {station:g} m")
        fit = local_plane(np.concatenate(parts), station)
        median = float(np.median(samples))
        observations.append(dict(chainageMetres=float(station), centreGroundReturns=len(samples),
                                 centreGroundMedianCGVD2013Metres=median, sourceMediansCGVD2013Metres=source_medians,
                                 estimatedCentreCGVD2013Metres=fit[0] if fit else median,
                                 observedPlane=fit))
    return observations


def source_sections(build, grade_sha, release_start, release_end, route_sha):
    release_dir = build / "first-release"
    grade_dir = release_dir / "estimated-grade"
    grade = read_checked(grade_dir, "manifest.json", grade_sha)
    release = read_checked(release_dir, "manifest.json", grade["releaseManifestSha256"])
    require(grade["kind"] == "offline-first-release-estimated-road-profile" and grade["schemaVersion"] == 1
            and grade["productionReady"] is grade["roadSurfaceVerified"] is False
            and release["kind"] == "offline-first-release-source-manifest" and release["schemaVersion"] == 1
            and release["productionReady"] is False
            and grade["candidateContentSha256"] == release["candidateContentSha256"] == route_sha
            and release_end <= release["highwayEndChainageMetres"] <= release["sourceLengthMetres"] == grade["sourceLengthMetres"],
            "Wrong source highway for the exposed approach")
    contacts, scan = release_crossings(release_dir, release, release_start, release_end)
    rows, sections, used = profile_rows(grade_dir, grade, max(0, release_start - 3 * GRADE_SPACING_M),
                                       min(grade["sourceLengthMetres"], release_end + 3 * GRADE_SPACING_M))
    members = [s for s in sections if s["startChainage"] < release_end and release_start < s["endChainage"]]
    require(members and scan["status"] == STRUCTURE_CONTACT_SCAN and not contacts
            and all(section["structure"] == "None" for section in members),
            "Measured road profile requires an exposed corridor without mapped structure contacts")
    return rows, sections, used


def anchor_diagnostic(profile, baseline, station, start, end):
    """Measure the existing cap disagreement without substituting the earlier estimated grade."""
    s = np.asarray([row["chainageMetres"] for row in profile])
    z = np.asarray([row["estimatedCentreCGVD2013Metres"] for row in profile])
    require(start <= station <= end and s[0] - BIN_M / 2 <= station <= s[-1] + BIN_M / 2,
            "Cap station is outside observed support")
    anchor = int(np.clip(np.searchsorted(s, station, side="right") - 1, 0, len(s) - 2))
    za = (z[anchor + 1] - z[anchor]) / (s[anchor + 1] - s[anchor])
    height = float(z[anchor] + (station - s[anchor]) * za)
    b = [row[2] for row in baseline]
    old = [row[4] for row in baseline]
    old_anchor = int(np.clip(np.searchsorted(b, station, side="right") - 1, 0, len(b) - 2))
    old_grade = (old[old_anchor + 1] - old[old_anchor]) / (b[old_anchor + 1] - b[old_anchor])
    old_height = float(np.interp(station, b, old))
    return dict(chainageMetres=station, estimatedCGVD2013Metres=height, estimatedGrade=float(za),
                earlierCGVD2013Metres=old_height, earlierGrade=old_grade,
                heightDifferenceFromEarlierMetres=height - old_height)


def reference_profile(route, baseline, profile, interval, anchors, vertical):
    """Keep source alignment stations and include all centre observations in the candidate profile."""
    start, end = interval
    axis, nodes = source_legs(route, start, end)
    stations = sorted({start, end, *(float(s) for s in axis if start < s < end),
                       *(p[2] for p in baseline if start < p[2] < end),
                       *(row["chainageMetres"] for row in profile)})
    x, y = (np.interp(stations, axis, nodes[:, d]) for d in (0, 1))
    source_lon, source_lat = Transformer.from_crs(3157, 4617, always_xy=True).transform(x, y, errcheck=True)
    orthometric = np.interp(stations, [row["chainageMetres"] for row in profile],
                            [row["estimatedCentreCGVD2013Metres"] for row in profile])
    orthometric[[0, -1]] = [anchors[name]["estimatedCGVD2013Metres"] for name in ("westObservationLimit", "eastObservationLimit")]
    lon, lat, height = vertical.convert(source_lon, source_lat, orthometric)
    return [dict(chainageMetres=s, lon=float(x), lat=float(y), estimatedEllipsoidHeightMetres=float(z))
            for s, x, y, z in zip(stations, lon, lat, height, strict=True)]


def raster_probes(route, start, end, stations, offsets, ground, visible, bounds):
    axis, nodes = source_legs(route, start, end)
    pos = np.column_stack([np.interp(stations, axis, nodes[:, d]) for d in (0, 1)])
    legs = np.clip(np.searchsorted(axis, stations, side="right") - 1, 0, len(axis) - 2)
    vec = nodes[legs + 1] - nodes[legs]
    lateral = vec[:, ::-1] * [-1, 1] / np.linalg.norm(vec, axis=1)[:, None]
    points = pos[:, None, :] + lateral[:, None, :] * offsets[None, :, None]
    return sample_rasters(ground, visible, bounds, *points.reshape(-1, 2).T)


def ground_coverage(clouds, start, end, left, right):
    """Classified single returns assigned to each unfilled 1 m longitudinal/lateral cell."""
    indexed = np.concatenate(clouds)
    indexed = indexed[(start <= indexed[:, 0]) & (indexed[:, 0] < end)
                      & (left <= indexed[:, 1]) & (indexed[:, 1] < right)]
    bands = int((right - left) / CELL_M)
    rows = int((end - start) / CELL_M)
    key = np.floor((indexed[:, 0] - start) / CELL_M).astype(int) * bands + np.floor((indexed[:, 1] - left) / CELL_M).astype(int)
    order = np.argsort(key, kind="stable")
    counts = np.bincount(key, minlength=rows * bands)
    boundaries = np.r_[0, np.cumsum(counts)]
    cells = []
    for count, a, b in zip(counts, boundaries[:-1], boundaries[1:], strict=True):
        if count < MIN_CELL_RETURNS:
            cells.append((int(count), None, None, "missing" if count == 0 else "sparse"))
        else:
            low, centre, high = np.quantile(indexed[order[a:b], 2], [.1, .5, .9])
            spread = float(high - low)
            cells.append((int(count), float(centre), spread, "observed" if spread <= MAX_CELL_SPREAD_M else "layered"))
    return cells


def contiguous_gaps(cells):
    """Retain exact longitudinal runs and lateral bounds separately for each absence class."""
    spans = []
    for (left, right, state), entries in groupby(sorted(cells, key=lambda row: (row[1], row[2], row[3], row[0])),
                                                key=lambda row: tuple(row[1:])):
        lo = hi = None
        for start, *_ in entries:
            if start != hi:
                if lo is not None:
                    spans.append(dict(chainageIntervalMetres=[lo, hi], lateralIntervalMetres=[left, right], state=state))
                lo = start
            hi = start + CELL_M
        if lo is not None:
            spans.append(dict(chainageIntervalMetres=[lo, hi], lateralIntervalMetres=[left, right], state=state))
    return spans


def read_west_cap(directory, digest, route_sha, expected_station):
    manifest = read_checked(directory, "manifest.json", digest)
    offset = manifest.get("nationalChainageOffsetMetres", 0)
    desc = manifest["tiles"][-1]
    require(manifest["kind"] == "development-national-world-manifest" and manifest["candidateContentSha256"] == route_sha
            and manifest["productionReady"] is manifest["publicRuntimeManifest"] is manifest["fullRouteComplete"] is False
            and desc["endChainage"] == manifest["canonicalLengthMetres"] and offset + desc["endChainage"] == expected_station,
            "West pilot must terminate exactly at the stated canonical cap")
    tile, layers = pilot_tile(directory, manifest, desc)
    pavement = np.asarray(layers["road"]["positions"]).reshape(-1, 2, 3)
    samples = tile["samples"]
    require(len(pavement) == len(samples) >= 2 and samples[-1][2] == desc["endChainage"],
            "West pavement does not match the pinned tile stations")
    origin = local_frame(tile["pilotMeshOrigin"])
    xyz = origin.transform(*pavement[-2:].mean(axis=1)[:, (0, 2, 1)].T, direction="INVERSE", errcheck=True)
    _, _, h = Transformer.from_crs(4978, 4979, always_xy=True).transform(*xyz, errcheck=True)
    step = samples[-1][2] - samples[-2][2]
    require(step > 0 and np.isfinite(h).all(), "West cap station or height is invalid")
    edges = origin.transform(*pavement[-1][:, (0, 2, 1)].T, direction="INVERSE", errcheck=True)
    _, _, edge_heights = Transformer.from_crs(4978, 4979, always_xy=True).transform(*edges, errcheck=True)
    edge_width = float(np.linalg.norm(pavement[-1, 0, [0, 2]] - pavement[-1, 1, [0, 2]]))
    require(edge_width > 0, "West cap edge has no width")
    return dict(pilotManifestSha256=digest, tileSha256=desc["sha256"], chainageMetres=expected_station,
                asPackagedEllipsoidHeightMetres=float(h[-1]), asPackagedGrade=float((h[-1] - h[-2]) / step),
                asPackagedLeftCrossfall=float((edge_heights[0] - edge_heights[1]) / edge_width))


def build_evidence(build, grade_sha, interval, lidar, dtm, dsm, geoid, output, *, west_pilot=None, west_station=None):
    start, end = interval
    require(all(map(finite, (start, end))) and 0 <= start < end <= start + 2000 and (end - start) % BIN_M == 0
            and (west_pilot is None) == (west_station is None)
            and (west_station is None or start <= west_station <= end),
            "Use a bounded interval with whole observation bins and a west cap within the interval")
    build, output = map(require_offline, (build, output))
    lidar, dtm, dsm = [(require_offline(Path(folder)), digest) for folder, digest in (lidar, dtm, dsm)]
    require(output.parent.is_dir() and not output.exists()
            and all(not output.is_relative_to(path) for path in (build, lidar[0], dtm[0], dsm[0])),
            "Choose a new offline output outside the inputs")
    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Supply the pinned CGG2013a grid")
    route, route_sha = candidate("ottawa-v2")
    baseline, sections, used = source_sections(build, grade_sha, start, end, route_sha)
    clouds, refs = read_lidar(*lidar, route_sha, interval)
    dtm_ref, ground = read_crop(*dtm)
    dsm_ref, visible = read_crop(*dsm, product="dsm")
    require(dtm_ref["sourceWindow"] == dsm_ref["sourceWindow"], "Raster checks need matching DTM and DSM crop bounds")
    bounds = dtm_ref["sourceWindow"]
    profile = centre_profile(clouds, start, end)
    centres = np.asarray([row["chainageMetres"] for row in profile])
    heights = np.asarray([row["estimatedCentreCGVD2013Metres"] for row in profile])
    require(np.max(np.abs(np.diff(heights) / np.diff(centres))) <= MAX_GRADE, "Measured centreline has a grade discontinuity")
    _, raw_dsm = raster_probes(route, start, end, centres, np.array([-2., 0., 2.]), ground, visible, bounds)
    for row, raster in zip(profile, raw_dsm.reshape(-1, 3), strict=True):
        plane = row["observedPlane"]
        error = (raster - (row["estimatedCentreCGVD2013Metres"] + (np.arange(3) - 1) * 2 * plane[2])
                 if plane is not None else raster[1:2] - row["estimatedCentreCGVD2013Metres"])
        row["dsmDifferenceMetres"] = error.tolist()
        row["dsmAgreement"] = np.count_nonzero(np.abs(error) <= MAX_DSM_RESIDUAL_M) >= (2 if plane else 1)
        row["dsmAgreement"] = bool(row["dsmAgreement"])
    points = road_support(baseline, sections, start, end)
    widths = np.interp(np.arange(start + CELL_M / 2, end, CELL_M), [p["chainage"] for p in points], [p["width"] for p in points])
    anchors = {name: anchor_diagnostic(profile, baseline, s, start, end)
               for name, s in (("westObservationLimit", start), ("eastObservationLimit", end))}
    vertical = VerticalTransform(geoid)
    if west_pilot is not None:
        west = read_west_cap(require_offline(Path(west_pilot[0])), west_pilot[1], route_sha, west_station)
        anchor = anchor_diagnostic(profile, baseline, west_station, start, end)
        axis, nodes = source_legs(route, start, end)
        xy = [np.interp(west_station, axis, nodes[:, d]) for d in (0, 1)]
        lon, lat = Transformer.from_crs(3157, 4617, always_xy=True).transform(*xy, errcheck=True)
        _, _, h = vertical.convert([lon], [lat], [anchor["estimatedCGVD2013Metres"]])
        anchors["packagedWestJoin"] = {**west, **anchor, "estimatedEllipsoidHeightMetres": float(h[0]),
                                       "heightDifferenceFromWestPackageMetres": float(h[0] - west["asPackagedEllipsoidHeightMetres"]),
                                       "gradeDifferenceFromWestPackage": anchor["estimatedGrade"] - west["asPackagedGrade"]}
    low_caps, high_caps = raster_probes(route, start, end, np.array([cap["chainageMetres"] for cap in anchors.values()]),
                                        np.zeros(1), ground, visible, bounds)
    for cap, low, high in zip(anchors.values(), low_caps, high_caps, strict=True):
        cap.update(dtmCGVD2013Metres=float(low), dsmCGVD2013Metres=float(high))
    reference = reference_profile(route, baseline, profile, interval, anchors, vertical)
    lateral = np.arange(-LATERAL_HALF_WIDTH_M, LATERAL_HALF_WIDTH_M, CELL_M)
    lateral_bounds = [(int(z), int(z + CELL_M)) for z in lateral]
    stations = np.arange(start + CELL_M / 2, end, CELL_M)
    cell_ground, cell_dsm = raster_probes(route, start, end, stations, lateral + CELL_M / 2, ground, visible, bounds)
    counts = ground_coverage(clouds, start, end, -LATERAL_HALF_WIDTH_M, LATERAL_HALF_WIDTH_M)
    coverage = []
    inner_gaps = []
    for i, station in enumerate(stations):
        a, b = i * len(lateral), (i + 1) * len(lateral)
        row = [dict(lateralIntervalMetres=band, lidarReturns=count, lidarMedianCGVD2013Metres=median,
                    lidarP90MinusP10Metres=spread, dtmCGVD2013Metres=float(low), dsmCGVD2013Metres=float(high), state=state)
               for band, (count, median, spread, state), low, high in zip(
                   lateral_bounds, counts[a:b], cell_ground[a:b], cell_dsm[a:b], strict=True)]
        coverage.append(dict(chainageIntervalMetres=[float(station - CELL_M / 2), float(station + CELL_M / 2)], cells=row))
        for band, (_, _, _, state) in zip(lateral_bounds, counts[a:b], strict=True):
            if state != "observed" and band[0] < widths[i] / 2 and band[1] > -widths[i] / 2:
                inner_gaps.append([float(station - CELL_M / 2), *band, state])
    output.mkdir()
    data = encode(dict(**FLAGS, kind="offline-hope-profile-observations", canonicalIntervalMetres=list(interval),
                       canonicalRouteSha256=route_sha, observations=profile, referenceProfileWgs84=reference,
                       anchors=anchors, supportVerified=False))
    atomic_write(output / "profile.json", data)
    gap_runs = contiguous_gaps(inner_gaps)
    mapping = encode(dict(**FLAGS, kind="offline-hope-lateral-ground-observations", canonicalIntervalMetres=list(interval),
                          cellMetres=CELL_M, missingOrAmbiguousPavementRuns=gap_runs, cells=coverage,
                          supportVerified=False, terrainMeshEmitted=False))
    atomic_write(output / "ground-coverage.json", mapping)
    report = dict(**FLAGS, kind="offline-hope-measured-profile-evidence", canonicalIntervalMetres=list(interval),
                  canonicalRouteSha256=route_sha, gradeManifestSha256=grade_sha, gradeInputs=used,
                  lidarManifestSha256=lidar[1], lidarSources=refs, dtmManifestSha256=dtm[1], dsmManifestSha256=dsm[1],
                  geoidSha256=GEOID_SHA256, profileSha256=sha(data), groundCoverageSha256=sha(mapping),
                  profileBins=len(profile), measuredPlaneBins=sum(row["observedPlane"] is not None for row in profile),
                  dsmAgreementBins=sum(row["dsmAgreement"] for row in profile), anchors=anchors,
                  missingOrAmbiguousPavementCells=len(inner_gaps), missingOrAmbiguousPavementRuns=len(gap_runs),
                  supportVerified=False, terrainMeshEmitted=False,
                  collisionVerifiedMetres=0, continuouslyPlayableMetres=0,
                  limits="Observed ground returns and visible-surface comparisons are estimates of road shape. Missing and layered cells are left unresolved.")
    raw = encode(report)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "profileSha256": report["profileSha256"], "groundCoverageSha256": report["groundCoverageSha256"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True)
    parser.add_argument("--grade-sha256", required=True)
    parser.add_argument("--interval", type=float, nargs=2, required=True)
    for option in ("lidar", "dtm", "dsm"):
        parser.add_argument(f"--{option}", nargs=2, required=True, metavar=("DIR", "SHA256"))
    parser.add_argument("--geoid", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--west-pilot", nargs=2, metavar=("DIR", "SHA256"))
    parser.add_argument("--west-station", type=float)
    args = parser.parse_args()
    print(encode(build_evidence(args.build, args.grade_sha256, args.interval, args.lidar, args.dtm, args.dsm, args.geoid,
                                args.output, west_pilot=args.west_pilot, west_station=args.west_station)).decode(), end="")
