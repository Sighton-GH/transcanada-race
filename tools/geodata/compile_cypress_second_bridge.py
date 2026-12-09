"""Build a short, isolated second-bridge fixture anchored to the opening cap."""

import argparse
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection
from shapely import contains_xy
from shapely.geometry import LineString

from audit_calgary_approach_ground import read_road_window_strips
from audit_cypress_surface_overlap import local_frame, pilot_tile
from audit_first_release import read_checked
from audit_hrdem_bridge_ground import estimate_crossfall, extent_probe, read_ground_crop
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_road_window import FLAGS, profile_rows, road_support
from compile_cypress_preview import point_at
from compile_cypress_terrain_join import (blend_ground, geo, route_input, split_geometry, terrain_boundary,
                                         terrain_vertices_under)
from compile_world import NATIONAL, atomic_write, checked_tile, write_pilot_artifacts
from fit_approach_ground import reconcile_ground, regular_triangles
from lidar_bridge_profile import MAX_DECK_DIFFERENCE_M, read_bridge_window, require_bound_hrdem_deck
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline
from sample_lidar_road_window import project_returns
from vertical import GEOID_SHA256


SUPPORT, START, SEAM, END = 10900, 10924, 10960, 11300
JOIN_M = 72.
ABUTMENT_BLEND_M = 24.
DECK_RISE_M = .12
CORRIDOR_HALF_WIDTH_M = 28.
MAX_APPROACH_FILL_M = 4.
FIXTURE_ID = "cypress-second-bridge-10924-fixture-v1"
EAST_FIXTURE_ID = "cypress-second-bridge-10924-east-cap-fixture-v1"


def smooth(value):
    t = np.clip(value, 0., 1.)
    return t * t * (3. - 2. * t)


def anchored_strip(stations, strip, split, prior_axis, prior):
    """Use the accepted cap and tangent; taper the correction onto the researched strip."""
    require(stations[split] == prior_axis[-1] == SEAM and len(prior_axis) == len(prior)
            and prior_axis[0] <= stations[0], "Opening strip samples must reach the cap")
    delta = prior[-1] - strip[split]
    require(np.linalg.norm(delta[:, (0, 2)], axis=1).max() <= .002 and np.abs(delta[:, 1]).max() <= 1.5,
            "Opening edge adjustment exceeds the overlap sanity bound")
    tangent = ((prior[-1] - prior[-2]) / (prior_axis[-1] - prior_axis[-2])
               - (strip[split + 1] - strip[split]) / (stations[split + 1] - SEAM))
    t = np.clip((stations[split:] - SEAM) / JOIN_M, 0, 1)[:, None, None]
    result = strip.copy()
    result[split:] += (1 - t)**2 * ((1 + 2 * t) * delta + JOIN_M * t * tangent)
    result[split] = prior[-1]
    for edge in (0, 1):
        for dim in range(3):
            result[:split, edge, dim] = np.interp(stations[:split], prior_axis, prior[:, edge, dim])
    return result


def bridge_strips(stations, road, deck):
    deck_weight = smooth(np.minimum(stations - deck[0], deck[1] - stations) / ABUTMENT_BLEND_M + 1)
    road = road.copy()
    road[:, :, 1] += DECK_RISE_M * deck_weight[:, None]
    side = road[:, 1] - road[:, 0]
    side[:, 1] = 0
    side /= np.linalg.norm(side, axis=1)[:, None]
    # A deck edge is not a lowered dirt verge; taper the verge near each abutment.
    verge = road + (.75 - .70 * deck_weight)[:, None, None] * np.array([-1, 1])[None, :, None] * side[:, None, :]
    verge[:, :, 1] -= (.15 - .125 * deck_weight)[:, None]
    return road, verge


def add_approach_fill(ground, stations, road, verge, deck, fixed):
    centres = road.mean(axis=1)[:, (0, 2)]
    keep, along, left_offset = project_returns(ground[:, (0, 2)], stations, centres, stations[0], stations[-1], 20.)
    ids = np.flatnonzero(keep)
    allow = ~np.isin(ids, sorted(fixed)) & (along >= SEAM) & ((along < deck[0]) | (along >= deck[1]))
    ids, along, left_offset = ids[allow], along[allow], left_offset[allow]
    width = np.linalg.norm((verge[:, 1] - verge[:, 0])[:, (0, 2)], axis=1)
    half_width = np.interp(along, stations, width) / 2
    left, right = (np.interp(along, stations, verge[:, i, 1]) for i in (0, 1))
    wanted = right + (left - right) * (np.clip(left_offset / half_width, -1, 1) + 1) / 2
    outside = np.maximum(abs(left_offset) - half_width, 0.)
    wanted -= .20 + .5 * outside
    end_weight = smooth(np.minimum(abs(along - deck[0]), abs(along - deck[1])) / 12)
    fill = np.maximum(wanted - ground[ids, 1], 0.) * smooth((along - SEAM) / 24) * end_weight * (1 - smooth(outside / 4))
    peak = float(fill.max(initial=0))
    require(peak <= MAX_APPROACH_FILL_M, "Estimated approach fill exceeds the bounded reconstruction")
    result = ground.copy()
    result[ids, 1] += fill
    return result, dict(raisedVertices=int(np.count_nonzero(fill)), maximumFillMetres=peak)


def read_opening(opening, opening_hash):
    bound = read_checked(opening, "manifest.json", opening_hash)
    require(bound["kind"] == "offline-cypress-native-opening"
            and all(bound[k] == v for k, v in FLAGS.items()) and bound["canonicalIntervalMetres"] == [0, SEAM],
            "Expected the earlier isolated opening")
    world = opening / "fixture-opening/world"
    folder = world / "stream-pilot"
    pilot = read_checked(folder, "manifest.json", bound["pilotManifestSha256"])
    _, route = route_input(world, pilot)
    require(pilot["publicRuntimeManifest"] is pilot["productionReady"] is False
            and pilot["canonicalLengthMetres"] == SEAM and pilot.get("nationalChainageOffsetMetres", 0) == 0,
            "Unexpected opening pilot coverage")
    tile, layers = pilot_tile(folder, pilot, pilot["tiles"][-1])
    return route, pilot, tile, layers


def read_east_trial(folder, digest, route_hash, grade_hash):
    report = read_checked(folder, "report.json", digest)
    require(report["kind"] == "offline-cypress-second-bridge-cap-audit"
            and all(report[k] == v for k, v in FLAGS.items())
            and report["terrainJoinVerified"] is report["structuralSupportVerified"] is False
            and report["canonicalCapMetres"] == END, "Expected an offline east-cap audit")
    trial = read_checked(folder, "transition-strips.json", report["trialStripsSha256"])
    require(trial["kind"] == "offline-cypress-cap-trial-strips" and all(trial[k] == v for k, v in FLAGS.items())
            and trial["inputs"] == report["inputs"]
            and trial["inputs"]["canonicalRouteSha256"] == route_hash
            and trial["inputs"]["estimatedGradeManifestSha256"] == grade_hash
            and trial["inputs"]["geoidSha256"] == GEOID_SHA256, "East-cap strip sources do not match the bridge")
    stations = np.asarray(trial["stationsMetres"], dtype=float)
    require(stations.ndim == 1 and len(stations) >= 3 and np.isfinite(stations).all()
            and stations[0] == END and END + 72 <= stations[-1] <= END + 80
            and report["trialIntervalMetres"] == stations[[0, -1]].tolist()
            and np.all((0 < np.diff(stations)) & (np.diff(stations) <= 8 + 1e-7))
            and np.array_equal(trial["indices"], regular_triangles(len(stations), 2).ravel()),
            "Invalid east-cap strip stations or topology")
    return report, trial, stations


def extend_strip(west_stations, west, east_stations, east):
    require(west_stations[-1] == east_stations[0] == END and np.isfinite(east).all(),
            "Missing matching east-cap strip endpoint")
    gap = float(np.linalg.norm(west[-1] - east[0], axis=1).max())
    west_tangent = (west[-1] - west[-2]) / (west_stations[-1] - west_stations[-2])
    east_tangent = (east[1] - east[0]) / (east_stations[1] - east_stations[0])
    tangent_gap = float(np.linalg.norm(east_tangent - west_tangent, axis=1).max())
    require(gap <= .002 and tangent_gap <= 1e-6, "Regenerated bridge no longer meets the east trial position or tangent")
    return np.concatenate((west, east[1:])), dict(maximumEdgeGapMetres=gap, maximumTangentDifference=tangent_gap)


def compile_fixture(build, window_dir, window_hash, opening, opening_hash, crop, crop_hash, geoid, lidar, output,
                    *, east_trial=None):
    build, window_dir, opening, crop, geoid, output = map(
        require_offline, (build, window_dir, opening, crop, geoid, output))
    extra_inputs = () if east_trial is None else (require_offline(Path(east_trial[0])),)
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(p) for p in (build, window_dir, opening, crop, *extra_inputs)),
            "Choose a new offline fixture output")
    old_route, old_pilot, old_tile, old_layers = read_opening(opening, opening_hash)
    window = read_checked(window_dir, "manifest.json", window_hash)
    require(window["kind"] == "offline-estimated-road-mesh-window"
            and all(window[k] == v for k, v in FLAGS.items())
            and [window[k] for k in ("startChainageMetres", "seamChainageMetres", "endChainageMetres")] == [SUPPORT, SEAM, END]
            and not (window["gradeReviewWindows"] or window["crossingContacts"] or window["reversedOrDegenerateRoadTriangles"]),
            "Expected the unblocked second bridge research window")
    fit = window["lidarBridgeGrade"]
    deck = fit["mappedBridgeMetres"]
    require(all(s["structure"] in ("None", "Bridge") for s in window["sourceSections"]), "Expected exposed approaches")
    require_bound_hrdem_deck(fit, [s for s in window["sourceSections"] if s["structure"] == "Bridge"])
    lifted_deck_difference_bound = fit["independentDeckReference"]["maximumFittedProfileDifferenceMetres"] + DECK_RISE_M
    require(lifted_deck_difference_bound <= MAX_DECK_DIFFERENCE_M, "Estimated deck rise exceeds the independent height bound")
    national = json.loads(NATIONAL.read_bytes())
    source_desc = national["tiles"][0]
    require(window["canonicalRouteSha256"] == old_pilot["candidateContentSha256"] == national["candidateContentSha256"]
            and old_pilot["pilotOttawaSourceTileSha256"] == source_desc["contentSha256"], "Mismatched opening route")
    directory, lidar_hash = lidar
    interval, returns, ref = read_bridge_window(require_offline(Path(directory)), lidar_hash, window["canonicalRouteSha256"])
    require(list(interval) == fit["observationIntervalMetres"] and all(fit[k] == v for k, v in ref.items()),
            "Second bridge fit and LiDAR window differ")
    origin, axis, road, _ = read_road_window_strips(window_dir, window)
    crossfall, lateral = estimate_crossfall(road, axis, fit, returns)
    old_axis = [p[2] for p in old_tile["samples"]]
    old_points = old_route["points"]
    old_route_axis = [p["chainage"] for p in old_points]
    stations = np.array(sorted({SUPPORT, START, SEAM, *[s for s in old_axis if SUPPORT < s < SEAM],
                                *[s for s in axis if s > SEAM]}))
    cap = int(np.searchsorted(stations, SEAM))
    crossfall = np.column_stack([np.interp(stations, axis, c) for c in crossfall.reshape(-1, 6).T]).reshape(-1, 2, 3)
    road, verge = bridge_strips(stations, crossfall, deck)

    def old_vertices(kind):
        raw = np.array(old_layers[kind]["positions"]).reshape(-1, 3)
        return transform(old_tile["pilotMeshOrigin"], origin, raw)

    road = anchored_strip(stations, road, cap, old_axis, old_vertices("road").reshape(-1, 2, 3))
    verge = anchored_strip(stations, verge, cap, old_axis, old_vertices("shoulder").reshape(-1, 2, 3))
    end, fixture_id, variant = END, FIXTURE_ID, {}
    if east_trial is not None:
        digest = east_trial[1]
        report, trial, east_axis = read_east_trial(extra_inputs[0], digest,
                                                  window["canonicalRouteSha256"], window["gradeManifestSha256"])

        def extension(layer, west):
            east = np.asarray(trial[layer], dtype=float)
            require(east.shape == (6 * len(east_axis),), "Wrong east-cap strip vertex count")
            projected = transform(trial["origin"], origin, east.reshape(-1, 3)).reshape(-1, 2, 3)
            return extend_strip(stations, west, east_axis, projected)

        road, road_edge = extension("road", road)
        verge, verge_edge = extension("shoulder", verge)
        stations = np.r_[stations, east_axis[1:]]
        end, fixture_id = float(stations[-1]), EAST_FIXTURE_ID
        variant = dict(eastCapMetres=END, eastCapAuditSha256=digest, eastCapStripsSha256=report["trialStripsSha256"],
                       referenceFixtureManifestSha256=report["inputs"]["fixtureManifestSha256"],
                       eastCapEdges=dict(road=road_edge, shoulder=verge_edge))
    centres = road.mean(axis=1)
    require(np.max(abs(np.diff(centres[:, 1]) / np.diff(stations))) <= .12, "Second bridge grade exceeds its bound")
    require(all(bound in stations for bound in deck), "Missing exact deck boundaries")
    base, faces, pixel_hash = read_ground_crop(crop, crop_hash, origin, geoid)
    corridor = LineString(centres[:, (0, 2)]).buffer(CORRIDOR_HALF_WIDTH_M)
    faces = faces[contains_xy(corridor, *base[faces].mean(axis=1)[:, (0, 2)].T)]
    ids, remap = np.unique(faces.ravel(), return_inverse=True)
    ground, faces = base[ids], remap.reshape(-1, 3)
    indices = regular_triangles(len(stations), 2)
    deck_faces = np.repeat((stations[:-1] >= deck[0]) & (stations[1:] <= deck[1]), 2)
    strips = (road.reshape(-1, 3), verge.reshape(-1, 3))
    protected = terrain_vertices_under(ground, faces, strips, indices, deck_faces)
    require(protected, "The native mesh does not cover the deck")
    old_ground = old_vertices("terrain")[np.array(old_layers["terrain"]["indices"]).reshape(-1, 3)]
    start, finish = np.column_stack([np.interp([SEAM, SEAM + JOIN_M], stations, centres[:, k]) for k in (0, 2)])
    mixed, _, blend_delta = blend_ground(ground, old_ground, start, finish, protected)
    boundary = {i for edge in terrain_boundary(faces) for i in edge}
    filled, fill = add_approach_fill(mixed, stations, road, verge, deck, boundary | set(protected))
    fixed = [(layer, indices, deck_faces) for layer in strips]
    repaired, clearance = reconcile_ground(filled, faces, fixed, fixed_vertices=boundary)
    require(np.array_equal(repaired[protected], ground[protected]), "Native ground changed under the deck")
    boundary_ids = sorted(boundary)
    require(np.array_equal(repaired[boundary_ids], mixed[boundary_ids]), "Clearance repair changed the blended boundary")
    clearance["preCutMaximumTerrainMinusSurfaceMetres"] = clearance.pop("nativeMaximumTerrainMinusSurfaceMetres")
    native_extents = extent_probe(ground, faces, stations.tolist(), deck, road, verge=verge)
    rebuilt_extents = extent_probe(repaired, faces, stations.tolist(), deck, road, verge=verge)

    grade_dir = build / "first-release/estimated-grade"
    grade = read_checked(grade_dir, "manifest.json", window["gradeManifestSha256"])
    require(grade["candidateContentSha256"] == window["canonicalRouteSha256"], "Unexpected Calgary grade source")
    rows, sections, refs = profile_rows(grade_dir, grade, SUPPORT - 32, end + 32)
    require(all(ref in window["profileInputs"] for ref in refs), "Unbound second bridge profile")
    source_points = road_support(rows, sections, SUPPORT, end)
    source_axis = [p["chainage"] for p in source_points]
    centre_heights = centres.copy()
    centre_heights[:, 1] -= SURFACE_RISE_M
    ecef = local_frame(origin).transform(*centre_heights[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE,
                                        errcheck=True)
    heights = Transformer.from_crs(4978, 4979, always_xy=True).transform(*ecef, errcheck=True)[2]
    points = []
    for station, height in zip(stations, heights, strict=True):
        s = float(station)
        p = point_at(old_points, old_route_axis, s) if s <= SEAM else dict(
            point_at(source_points, source_axis, s), height=float(height))
        points.append(dict(p, chainage=s - START))
    start_index = int(np.searchsorted(stations, START))
    limits = [
        "Isolated Cypress development fixture; preserves canonical metres. The accepted opening is not changed.",
        "Crossfall, deck rise, narrow deck verge and approach fill are estimates. No load-bearing or underside survey.",
        "The near-road terrain band has limited scenery and no checked underpass or lane connections.",
    ]
    title = "Cypress second bridge - development fixture"
    if variant:
        title = "Cypress second bridge east-cap rebuild - development fixture"
        limits.append("The east cap uses a bounded strip estimate and a rebuilt terrain lattice. Support is unverified.")
    route = dict(schemaVersion=1, id=fixture_id, title=title,
                 origin=geo(points[start_index]), points=points[start_index:], startApproach=points[:start_index + 1],
                 fullRouteComplete=False, meshVertexJoinsFromM=0, elevationStatus=limits[1],
                 sourceIds=list(dict.fromkeys([*(p["sourceId"] for p in points), fit["observationSourceId"]])))
    uv = np.column_stack((np.tile([0, 1], len(stations)), ((stations - START) / 3).repeat(2)))
    geometry = dict(samples=points, positions=road.ravel().tolist(), indices=indices.ravel().tolist(), uvs=uv.ravel().tolist())
    meshes, seam = split_geometry(dict(route, origin=origin), geometry, repaired, faces, strips[1], SEAM - START)
    r0, c0, r1, c1 = read_checked(crop, "manifest.json", crop_hash)["sourceWindow"]
    grid = base.reshape(r1 - r0, c1 - c0, 3)[::4, ::4]
    source = checked_tile(source_desc)
    folder = output / ("fixture-second-bridge-east-cap/world" if variant else "fixture-second-bridge/world")
    (folder / "stream-pilot").mkdir(parents=True)

    def write(prefix, data):
        raw = encode(data)
        digest = sha(raw)
        path = folder / f"{prefix}-{digest[:16]}.json"
        atomic_write(path, raw)
        return path, dict(url=f"/world/{path.name}", bytes=len(raw), sha256=digest)

    route_file, route_ref = write("route", route)
    terrain_file, terrain_ref = write("terrain", dict(
        schemaVersion=1, id=fixture_id, sourceId="nrcan-hrdem-mosaic-1m-2_3", origin=route["origin"], rows=grid.shape[0],
        columns=grid.shape[1], nativeResolutionMetres=1, renderGridSpacingMetres=[4, 4], heightDatum="WGS84 ellipsoidal",
        positions=transform(origin, route["origin"], grid.reshape(-1, 3)).ravel().tolist(),
        waterLevelLocal=-route["origin"]["height"]))
    length = end - START
    manifest = dict(schemaVersion=1, id=fixture_id, title=route["title"], fullRouteComplete=False, totalLength=length,
                    coverage=route["title"], attribution=window["attribution"], knownLimitations=limits, terrain=terrain_ref,
                    route=dict(route_ref, id=route["id"], startChainage=0, endChainage=length))
    atomic_write(folder / "route-manifest.json", encode(manifest))
    ref_route = dict(route, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in route["points"]])
    observation_hash = variant.get("eastCapAuditSha256", lidar_hash)
    write_pilot_artifacts(national, source_desc, source, folder / "stream-pilot", output, sha(Path(__file__).read_bytes()),
                          manifest, ref_route, route_file, terrain_file, observation_hash, chainage_offset=START,
                          seam_m=SEAM - START, ellipsoidal_road=True, mesh_arrays=meshes, estimates=limits,
                          height_datum="WGS84 ellipsoidal, isolated second bridge reconstruction")
    kind = "offline-cypress-second-bridge-east-cap-fixture" if variant else "offline-cypress-second-bridge-fixture"
    report = {**FLAGS, "kind": kind, "canonicalIntervalMetres": [START, end], **variant,
              "openingManifestSha256": opening_hash, "roadWindowManifestSha256": window_hash,
              "lidarManifestSha256": lidar_hash, "cropManifestSha256": crop_hash, "pixelArraySha256": pixel_hash,
              "geoidSha256": GEOID_SHA256, "independentDeckReference": fit["independentDeckReference"],
              "seamMetres": SEAM, "deckMetres": deck, "approachBlendMetres": JOIN_M, "estimatedDeckRiseMetres": DECK_RISE_M,
              "estimatedRaisedDeckSourceProfileDifferenceUpperBoundMetres": lifted_deck_difference_bound,
              "crossfall": lateral, "maximumTerrainBlendDeltaMetres": blend_delta, "approachFill": fill,
              "clearance": clearance, "nativeGroundComparison": native_extents,
              "reconstructedGroundComparison": rebuilt_extents, "meshSeam": seam, "structuralSupportVerified": False,
              "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
              "pilotManifestSha256": sha((folder / "stream-pilot/manifest.json").read_bytes()), "limitations": limits}
    raw = encode(report)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": report["pilotManifestSha256"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for label in ("build", "window", "opening", "crop", "geoid", "output"):
        parser.add_argument(f"--{label}", type=Path, required=True)
    for label in ("window", "opening", "crop"):
        parser.add_argument(f"--{label}-sha256", required=True)
    parser.add_argument("--lidar", nargs=2, metavar=("DIR", "SHA256"), required=True)
    parser.add_argument("--east-cap-trial", nargs=2, metavar=("DIR", "REPORT_SHA256"))
    args = parser.parse_args()
    print(encode(compile_fixture(args.build, args.window, args.window_sha256, args.opening, args.opening_sha256,
                                 args.crop, args.crop_sha256, args.geoid, args.lidar, args.output,
                                 east_trial=args.east_cap_trial)).decode(), end="")
