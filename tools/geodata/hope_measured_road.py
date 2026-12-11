"""Build and audit an offline exposed road and terrain candidate from pinned Hope observations."""

import argparse
from bisect import bisect_left
import json
from pathlib import Path
import subprocess

import numpy as np
from pyproj import Transformer
from shapely import LineString, contains_xy

from acquire_hrdem_ground_crop import read_crop
from audit_calgary_approach_ground import road_verge
from audit_cypress_surface_overlap import local_frame
from audit_first_release import read_checked
from audit_hrdem_bridge_ground import read_ground_crop
from audit_lidar_returns import read_returns
from compile_calgary_bridge_fixture import transform
from compile_calgary_road_window import FLAGS, road_support
from compile_cypress_preview import point_at
from compile_cypress_terrain_join import VERGE_M, terrain_boundary
from compile_world import atomic_write
from fit_approach_ground import ApproachCutLimitError, GROUND_MARGIN_M, reconcile_ground, regular_triangles
from hope_cut_profile import CELL_M, MAX_GRADE, source_sections
from package_refined_overlays import ROOT, encode, finite, require, sha
from sample_copc_road_window import require_offline
from sample_lidar_road_window import project_returns, source_legs
from structure_requests import candidate
from vertical import GEOID_SHA256, VerticalTransform


CORRIDOR_HALF_WIDTH_M = 22.
LIDAR_TERRAIN_HALF_WIDTH_M = 12.
BRACKET_RANGE_CELLS = 3
MAX_PLANE_RESIDUAL_M = .3
MAX_BRACKET_DSM_RESIDUAL_M = .25
SUPPORT_REVIEW_GAP_M = .5
MIN_EXTRA_MESH_STATION_GAP_M = .05
MIN_UPPER_LAYER_RETURNS = 6
MAX_UPPER_LAYER_DSM_GAP_M = .5
MAX_UPPER_LAYER_SPREAD_M = .20


def checked_measurements(folder, digest, route_sha):
    evidence = read_checked(folder, "manifest.json", digest)
    require(evidence["kind"] == "offline-hope-measured-profile-evidence"
            and all(evidence.get(key) == val for key, val in FLAGS.items())
            and evidence["canonicalRouteSha256"] == route_sha
            and evidence["geoidSha256"] == GEOID_SHA256
            and evidence["supportVerified"] is evidence["terrainMeshEmitted"] is False,
            "Expected pinned Hope observations for the canonical route")
    profile = read_checked(folder, "profile.json", evidence["profileSha256"])
    terrain = read_checked(folder, "ground-coverage.json", evidence["groundCoverageSha256"])
    require(profile["kind"] == "offline-hope-profile-observations"
            and terrain["kind"] == "offline-hope-lateral-ground-observations"
            and all(doc.get(key) == val for doc in (profile, terrain) for key, val in FLAGS.items())
            and profile["canonicalRouteSha256"] == route_sha and terrain["cellMetres"] == CELL_M
            and evidence["canonicalIntervalMetres"] == profile["canonicalIntervalMetres"] == terrain["canonicalIntervalMetres"],
            "Hope observation payloads do not bind to their source manifest")
    return evidence, profile, terrain


def separated_measurements(measurements, original, start, end):
    """Keep source knots and avoid rotating an entire strip across a near-duplicate observation station."""
    pinned = sorted(set(original) | {start, end})
    kept, omitted = [], []
    for sample in measurements:
        station = sample["chainageMetres"]
        i = bisect_left(pinned, station)
        near = pinned[max(0, i - 1):i + 1]
        if station in near or min(abs(station - point) for point in near) >= MIN_EXTRA_MESH_STATION_GAP_M:
            kept.append(sample)
        else:
            omitted.append(station)
    return kept, omitted


def road_mesh(profile, rows, sections, start, end):
    obs_start, obs_end = profile["canonicalIntervalMetres"]
    measurements, omitted = separated_measurements(profile["referenceProfileWgs84"],
                                                    [row[2] for row in rows], start, end)
    support = road_support(rows, sections, obs_start, obs_end)
    support_axis = [p["chainage"] for p in support]
    axis = [sample["chainageMetres"] for sample in measurements]
    require(axis[0] == obs_start and axis[-1] == obs_end and all(a < b for a, b in zip(axis, axis[1:]))
            and start in axis and end in axis, "Candidate endpoints must be exact measured reference stations")
    points = [dict(point_at(support, support_axis, s), lon=reference["lon"], lat=reference["lat"],
                   height=reference["estimatedEllipsoidHeightMetres"])
              for s, reference in zip(axis, measurements, strict=True)]
    at = points[axis.index(start)]
    origin = {key: at[key] for key in ("lat", "lon", "height")}
    seam = min((value for value in axis if start < value < end), key=lambda s: abs(s - (start + end) / 2))
    anchors = [start, *(s for s in axis if start < s < end), end]
    # Match the game's clipped strip generator's station sequence.
    stations = [start]
    for a, b in zip(anchors, anchors[1:]):
        legs = int(np.ceil((b - a) / 8))
        stations.extend(a + (b - a) * i / legs for i in range(1, legs))
        stations.append(b)
    tool = Path(__file__).with_name("compile_preview_mesh.mjs")
    route = dict(schemaVersion=1, id="hope-measured-window", title="Hope measured window", origin=origin, points=points,
                 fullRouteComplete=False, elevationStatus="Estimate from pinned pavement-aligned returns",
                 sourceIds=sorted({p["sourceId"] for p in points}))
    windows = json.loads(subprocess.check_output(["node", str(tool), "--road-window"], input=encode(
        dict(route=route, interval=[start, end], seam=seam)), cwd=ROOT))
    strips = [transform(tile["origin"], origin, np.asarray(tile["surface"]["positions"]).reshape(-1, 3)) for tile in windows]
    require(np.linalg.norm(strips[0][-2:] - strips[1][:2], axis=1).max() <= .002,
            "Measured road generator's temporary split does not share its edge")
    road = np.vstack((strips[0], strips[1][2:])).reshape(-1, 2, 3)
    require(len(road) == len(stations), "Measured strip stations differ from the game mesh")
    observations = profile["observations"]
    planes = [row for row in observations if row["observedPlane"] is not None]
    plane_axis = [row["chainageMetres"] for row in planes]
    require(plane_axis and max(np.diff(plane_axis), default=0.) <= 8., "Missing nearby measured crossfall")
    crossfall = np.interp(stations, plane_axis, [row["observedPlane"][2] for row in planes])
    width = np.linalg.norm((road[:, 0] - road[:, 1])[:, (0, 2)], axis=1)
    road[:, :, 1] += (crossfall * width / 2)[:, None] * np.array([1., -1.])
    require(np.max(np.abs(np.diff(road.mean(axis=1)[:, 1]) / np.diff(stations))) <= MAX_GRADE + 1e-6,
            "Measured pavement exceeds the geographic grade bound")
    return origin, stations, road, points, [row["chainageMetres"] for row in observations if row["observedPlane"] is None], omitted


def ground_cells(coverage):
    start, end = coverage["canonicalIntervalMetres"]
    qualified, ground = [], []
    source = coverage["cells"]
    first = source[0]["cells"][0]["lateralIntervalMetres"][0]
    shape = len(source), len(source[0]["cells"])
    require(shape[0] == (end - start) / CELL_M, "Ground evidence misses a longitudinal row")
    for i, row in enumerate(source):
        require(row["chainageIntervalMetres"] == [start + i * CELL_M, start + (i + 1) * CELL_M]
                and len(row["cells"]) == shape[1], "Changed ground evidence lattice")
        for j, cell in enumerate(row["cells"]):
            require(cell["lateralIntervalMetres"] == [first + j * CELL_M, first + (j + 1) * CELL_M]
                    and cell["state"] in {"missing", "sparse", "layered", "observed"}, "Invalid lateral observation")
            got = cell["state"] == "observed"
            require(not got or finite(cell["lidarMedianCGVD2013Metres"]), "Missing classified ground median")
            ground.append(cell["lidarMedianCGVD2013Metres"] if got else np.nan)
            qualified.append(cell["state"] != "layered")
    return first, np.asarray(ground).reshape(shape), np.asarray(qualified).reshape(shape)


def nominate_levels(medians, visible, plane, qualified, along, across):
    """Use classified evidence, or interpolate bounded same-band gaps when backed by the DSM."""
    require(medians.shape == visible.shape == plane.shape == qualified.shape, "Inconsistent ground level lattice")
    classified = np.isfinite(medians[along, across])
    selected = medians[along, across].copy()
    methods = np.where(classified, 1, 0)
    residuals = medians - plane
    for n in np.flatnonzero(~classified & qualified[along, across]):
        row, column = along[n], across[n]
        # Visible surface alone can include vehicles or vegetation. Require the road-adjacent layer on both sides too.
        if abs(visible[row, column] - plane[row, column]) > MAX_BRACKET_DSM_RESIDUAL_M:
            continue
        def close(delta):
            for k in range(1, BRACKET_RANGE_CELLS + 1):
                i = row + delta * k
                if not 0 <= i < len(medians) or not qualified[i, column]:
                    return None
                diff = residuals[i, column]
                if np.isfinite(diff):
                    return i if abs(diff) <= MAX_PLANE_RESIDUAL_M else None
                if abs(visible[i, column] - plane[i, column]) > MAX_BRACKET_DSM_RESIDUAL_M:
                    return None
            return None
        before, after = close(-1), close(1)
        if before is not None and after is not None:
            selected[n] = plane[row, column] + np.interp(row, [before, after], residuals[[before, after], column])
            methods[n] = 2
    return selected, methods


def guarded_upper_cells(clouds, start, first, plane, medians, qualified, visible, approach_widths, profile_axis, levels, slopes):
    """Accept unclassified returns only on a repeated, independently corroborated outer road surface."""
    raw = np.concatenate(clouds)
    rows, cols = medians.shape
    r = np.floor((raw[:, 0] - start) / CELL_M).astype(int)
    c = np.floor((raw[:, 1] - first) / CELL_M).astype(int)
    keep = (0 <= r) & (r < rows) & (0 <= c) & (c < cols)
    raw, r, c = raw[keep], r[keep], c[keep]
    keep = (abs(raw[:, 1]) <= approach_widths[r]) & qualified[r, c] & ~np.isfinite(medians[r, c])
    raw, r, c = raw[keep], r[keep], c[keep]
    actual_plane = np.interp(raw[:, 0], profile_axis, levels) + raw[:, 1] * np.interp(raw[:, 0], profile_axis, slopes)
    residual = raw[:, 2] - actual_plane
    key = r * cols + c
    order = np.argsort(key, kind="stable")
    unique, counts = np.unique(key[order], return_counts=True)
    ends = np.r_[0, np.cumsum(counts)]
    by_cell = {}
    for key, lo, hi in zip(unique, ends[:-1], ends[1:], strict=True):
        row, col = divmod(int(key), cols)
        delta = residual[order[lo:hi]]
        sample = delta[np.abs(delta) <= MAX_PLANE_RESIDUAL_M]
        if len(sample) < MIN_UPPER_LAYER_RETURNS or len(sample) * 3 < len(delta) * 2:
            continue
        low, middle, high = np.quantile(sample, [.1, .5, .9])
        elevation = plane[row, col] + middle
        dsm_gap = float(visible[row, col] - elevation)
        if high - low > MAX_UPPER_LAYER_SPREAD_M or abs(dsm_gap) > MAX_UPPER_LAYER_DSM_GAP_M:
            continue
        # The neighboring inner band must have clear classified ground at the measured pavement level.
        sign = 1 if first + (col + .5) * CELL_M < 0 else -1
        inner = next((j for step in (1, 2) if 0 <= (j := col + sign * step) < cols
                      and abs(medians[row, j] - plane[row, j]) <= MAX_PLANE_RESIDUAL_M), None)
        if inner is None:
            continue
        by_cell[row, col] = dict(class1SingleReturns=len(delta), upperLayerReturns=len(sample),
                                 upperLayerP90MinusP10Metres=float(high - low), elevationCGVD2013Metres=float(elevation),
                                 dsmMinusUpperLayerMetres=dsm_gap, inwardClassifiedCell=int(inner))
    result = {key: val for key, val in by_cell.items()
              if (key[0] - 1, key[1]) in by_cell or (key[0] + 1, key[1]) in by_cell}
    return result


def checked_upper_returns(folder, evidence):
    manifest = read_checked(folder, "manifest.json", evidence["lidarManifestSha256"])
    start, end = evidence["canonicalIntervalMetres"]
    lo, hi = manifest["intervalMetres"]
    require(manifest["kind"] == "offline-lidar-road-window" and manifest["schemaVersion"] == 1
            and manifest["candidateContentSha256"] == evidence["canonicalRouteSha256"]
            and manifest["productionReady"] is manifest["roadSurfaceVerified"] is False
            and all(map(finite, (lo, start, end, hi))) and 0 <= lo <= start < end <= hi <= lo + 2000
            and [{key: item[key] for key in ("sourceId", "cloudSha256", "sha256", "retainedReturns")}
                 for item in manifest["sources"]] == evidence["lidarSources"], "Raw returns do not bind to the fitted profile")
    clouds = []
    for source in manifest["sources"]:
        returns = read_returns(folder, source, lo, hi, manifest["halfWidthMetres"])
        station = returns[:, 0]
        upper = (returns[:, 3] == 1) & (returns[:, 4] == 1) & (returns[:, 5] == 1)
        clouds.append(returns[(start <= station) & (station < end) & upper, :3])
    return clouds


def reconstruct_ground(route, origin, stations, road, profile, coverage, dtm, crop_sha, geoid, upper_clouds):
    raw, faces, pixel_hash = read_ground_crop(dtm, crop_sha, origin, geoid)
    corridor = LineString(road.mean(axis=1)[:, (0, 2)]).buffer(CORRIDOR_HALF_WIDTH_M)
    faces = faces[contains_xy(corridor, *raw[faces].mean(axis=1)[:, (0, 2)].T)]
    pixel_ids, remap = np.unique(faces.ravel(), return_inverse=True)
    ground, faces = raw[pixel_ids], remap.reshape(-1, 3)
    frame = local_frame(origin)
    ecef = frame.transform(*ground[:, (0, 2, 1)].T, direction="INVERSE", errcheck=True)
    east, north, _ = Transformer.from_crs(4978, 3157, always_xy=True).transform(*ecef, errcheck=True)
    start, end = coverage["canonicalIntervalMetres"]
    axis, nodes = source_legs(route, start, end)
    keep, along, across = project_returns(np.column_stack((east, north)), axis, nodes, start, end, LIDAR_TERRAIN_HALF_WIDTH_M)
    ids = np.flatnonzero(keep)
    first, medians, qualified = ground_cells(coverage)
    visible_cells = np.array([[cell["dsmCGVD2013Metres"] for cell in row["cells"]] for row in coverage["cells"]])
    cell_row, cell_col = np.floor((along - start) / CELL_M).astype(int), np.floor((across - first) / CELL_M).astype(int)
    row_centres = np.arange(start + CELL_M / 2, end, CELL_M)
    col_centres = first + CELL_M * (np.arange(medians.shape[1]) + .5)
    points = profile["observations"]
    axes = [row["chainageMetres"] for row in points]
    level = np.interp(row_centres, axes, [row["estimatedCentreCGVD2013Metres"] for row in points])
    planes = [row for row in points if row["observedPlane"] is not None]
    slope = np.interp(row_centres, [row["chainageMetres"] for row in planes], [row["observedPlane"][2] for row in planes])
    planned = level[:, None] + slope[:, None] * col_centres[None, :]
    proposed, methods = nominate_levels(medians, visible_cells, planned, qualified, cell_row, cell_col)
    upper_rows = []
    if upper_clouds is not None:
        widths = np.linalg.norm((road[:, 0] - road[:, 1])[:, (0, 2)], axis=1) / 2 + VERGE_M + CELL_M / 2
        upper = guarded_upper_cells(upper_clouds, start, first, planned, medians, qualified, visible_cells,
                                    np.interp(row_centres, stations, widths), row_centres, level, slope)
        used_cells = {}
        for i, (r, c) in enumerate(zip(cell_row, cell_col, strict=True)):
            if (row := upper.get((int(r), int(c)))) is not None:
                proposed[i] = row["elevationCGVD2013Metres"]
                methods[i] = 3
                used_cells[int(r), int(c)] = used_cells.get((int(r), int(c)), 0) + 1
        for (r, c), count in sorted(used_cells.items()):
            upper_rows.append(dict(chainageIntervalMetres=[start + r * CELL_M, start + (r + 1) * CELL_M],
                                   lateralIntervalMetres=[first + c * CELL_M, first + (c + 1) * CELL_M],
                                   nominatedTerrainVertices=count, **upper[r, c]))
    # Limit the additional ground field to the mapped approach. Keep the distant support and mesh boundary on the native raster.
    boundary = {i for edge in terrain_boundary(faces) for i in edge}
    changes = (methods > 0) & ~np.isin(ids, sorted(boundary))
    used = ids[changes]
    lon, lat = Transformer.from_crs(3157, 4617, always_xy=True).transform(east[used], north[used], errcheck=True)
    vertical = VerticalTransform(geoid)
    to_ecef = Transformer.from_crs(4979, 4978, always_xy=True)
    xyz = to_ecef.transform(*vertical.convert(lon, lat, proposed[changes]), errcheck=True)
    _, _, height = frame.transform(*xyz, errcheck=True)
    rebuilt = ground.copy()
    rebuilt[used, 1] = height
    evidence = dict(groundPixelArraySha256=pixel_hash, nativeBoundaryVertices=len(boundary),
                    classifiedGroundVertices=int(np.count_nonzero(changes & (methods == 1))),
                    bracketedGroundVertices=int(np.count_nonzero(changes & (methods == 2))),
                    maximumRiseFromRasterMetres=float(np.max(rebuilt[:, 1] - ground[:, 1])),
                    maximumDropFromRasterMetres=float(np.max(ground[:, 1] - rebuilt[:, 1])))
    if upper_clouds is not None:
        evidence["coherentUpperLayerGroundVertices"] = int(np.count_nonzero(changes & (methods == 3)))
    return rebuilt, faces, boundary, evidence, upper_rows


def support_runs(stations, peaks):
    report = {}
    for index, kind in enumerate(("pavement", "verge")):
        spans = []
        for row in range(len(stations) - 1):
            high = max(peaks.get((index, row * 2), 0.), peaks.get((index, row * 2 + 1), 0.))
            if high > SUPPORT_REVIEW_GAP_M:
                if spans and spans[-1]["intervalMetres"][1] == stations[row]:
                    spans[-1]["intervalMetres"][1] = stations[row + 1]
                    spans[-1]["maximumGapMetres"] = max(spans[-1]["maximumGapMetres"], high)
                else:
                    spans.append(dict(intervalMetres=stations[row:row + 2], maximumGapMetres=high))
        report[kind] = spans
    return report


def build_candidate(build, observations, digest, dtm, dsm, geoid, output, start, end, *, lidar=None):
    build, observations, dtm, dsm, geoid, output = map(require_offline, (build, observations, dtm, dsm, geoid, output))
    lidar = None if lidar is None else require_offline(lidar)
    require(output.parent.is_dir() and not output.exists()
            and all(path is None or not output.is_relative_to(path) for path in (build, observations, dtm, dsm, lidar)),
            "Choose a new offline output")
    route, route_sha = candidate("ottawa-v2")
    evidence, profile, coverage = checked_measurements(observations, digest, route_sha)
    upper_clouds = None if lidar is None else checked_upper_returns(lidar, evidence)
    obs_start, obs_end = evidence["canonicalIntervalMetres"]
    require(obs_start <= start < end <= obs_end and 40 <= end - start <= 2000, "Candidate is outside the measured road interval")
    base, sections, _ = source_sections(build, evidence["gradeManifestSha256"], obs_start, obs_end, route_sha)
    low, _ = read_crop(dtm, evidence["dtmManifestSha256"])
    high, _ = read_crop(dsm, evidence["dsmManifestSha256"], product="dsm")
    require(low["sourceWindow"] == high["sourceWindow"], "Mismatched independent raster bounds")
    origin, stations, pavement, route_points, missing_crossfall, omitted = road_mesh(profile, base, sections, start, end)
    verge = road_verge(pavement)
    ground, faces, fixed, terrain_evidence, upper_rows = reconstruct_ground(
        route, origin, stations, pavement, profile, coverage, dtm, evidence["dtmManifestSha256"], geoid, upper_clouds)
    ix = regular_triangles(len(stations), 2)
    surfaces = [pavement.reshape(-1, 3), verge.reshape(-1, 3)]
    checks = [(layer, ix, np.zeros(len(ix), bool)) for layer in surfaces]
    gaps = {}
    result = dict(**FLAGS, kind="offline-hope-measured-road-candidate", canonicalIntervalMetres=[start, end],
                  canonicalRouteSha256=route_sha, observedProfileManifestSha256=digest,
                  inputSources={"dtmManifestSha256": evidence["dtmManifestSha256"], "dsmManifestSha256": evidence["dsmManifestSha256"],
                                "localGeoidSha256": GEOID_SHA256}, measuredTerrain=terrain_evidence,
                  missingMeasuredCrossfallStationsMetres=[s for s in missing_crossfall if start <= s <= end],
                  candidateTerrainEmitted=False, supportVerified=False, collisionVerifiedMetres=0, continuouslyPlayableMetres=0,
                  limitations="Observed-layer terrain and road research only. Below-strip gaps do not establish civil support or acceptance.")
    if omitted:
        result["evidenceStationsMergedForMeshMetres"] = omitted
    output.mkdir()
    road = encode(dict(origin=origin, canonicalStationsMetres=stations, referenceRoutePoints=route_points,
                       pavement=pavement.ravel().tolist(), verge=verge.ravel().tolist(), stripIndices=ix.ravel().tolist()))
    atomic_write(output / "road.json", road)
    result["roadSha256"] = sha(road)
    if upper_clouds is not None:
        raw_upper = encode(dict(**FLAGS, kind="offline-hope-corroborated-upper-layer", lidarManifestSha256=evidence["lidarManifestSha256"],
                                coverageCells=upper_rows, supportVerified=False))
        atomic_write(output / "upper-layer-evidence.json", raw_upper)
        result["upperLayerSha256"] = sha(raw_upper)
    try:
        repaired, audit = reconcile_ground(ground, faces, checks, fixed_vertices=fixed, audit_support=True)

        def collect_gap(surface, face, terrain_above, surface_above):
            gaps[(surface, face)] = surface_above

        certified = [(layer, ix, np.ones(len(ix), bool)) for layer in surfaces]
        _, complete = reconcile_ground(repaired, faces, certified, observe_native_face=collect_gap)
    except ApproachCutLimitError as err:
        result.update(clearance="REJECTED", requiredCutMetres=err.required_m,
                      peakCutIntervalMetres=stations[err.face_index // 2:err.face_index // 2 + 2],
                      peakSurface=("pavement", "verge")[err.surface_index])
    except ValueError as err:
        result.update(clearance="REJECTED", clearanceError=str(err))
    else:
        terrain = encode(dict(origin=origin, positions=repaired.ravel().tolist(), indices=faces.ravel().tolist()))
        atomic_write(output / "terrain.json", terrain)
        result.update(clearance="PASS", geometryClearance=audit, terrainSha256=sha(terrain), candidateTerrainEmitted=True,
                      minimumPostRepairSeparationMetres=-complete["reconstructedMaximumTerrainMinusSurfaceMetres"],
                      gapReviewThresholdMetres=SUPPORT_REVIEW_GAP_M, supportReviewIntervals=support_runs(stations, gaps))
    raw = encode(result)
    atomic_write(output / "manifest.json", raw)
    return dict(manifestSha256=sha(raw), clearance=result["clearance"], candidateTerrainEmitted=result["candidateTerrainEmitted"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for option in ("build", "observations", "dtm", "dsm", "geoid", "output"):
        parser.add_argument(f"--{option}", type=Path, required=True)
    parser.add_argument("--observations-sha256", required=True)
    parser.add_argument("--lidar", type=Path, help="Use the original returns to test a DSM-corroborated upper layer")
    parser.add_argument("--start", type=float, required=True)
    parser.add_argument("--end", type=float, required=True)
    args = parser.parse_args()
    print(encode(build_candidate(args.build, args.observations, args.observations_sha256, args.dtm, args.dsm,
                                 args.geoid, args.output, args.start, args.end, lidar=args.lidar)).decode(), end="")
