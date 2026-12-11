"""Package a source-bound Hope bridge and its approaches as an isolated development pilot."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection
from shapely import LineString, contains_xy

from audit_calgary_approach_ground import read_road_window_strips, road_verge
from audit_cypress_surface_overlap import local_frame
from audit_first_release import read_checked
from audit_hrdem_bridge_ground import estimate_crossfall, extent_probe, read_ground_crop
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_road_window import FLAGS, profile_rows, road_support
from compile_cypress_opening_handoff import publish_world
from compile_cypress_preview import point_at
from compile_cypress_second_bridge import (ABUTMENT_BLEND_M, CORRIDOR_HALF_WIDTH_M, DECK_RISE_M, SEAM,
                                         add_approach_fill, bridge_strips, smooth)
from compile_cypress_terrain_join import geo, split_geometry, terrain_boundary, terrain_vertices_under
from compile_world import NATIONAL, atomic_write, pilot_source_span, write_pilot_artifacts
from fit_approach_ground import reconcile_ground, regular_triangles
from lidar_bridge_profile import MAX_DECK_DIFFERENCE_M, read_bridge_window, require_bound_hrdem_deck
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256


def align_approach_caps(stations, deck, baseline, pavement, verge):
    """Keep the unfitted outside edges and taper onto the measured deck approach."""
    start, end = stations[0], stations[-1]
    require(start + ABUTMENT_BLEND_M <= deck[0] < deck[1] <= end - ABUTMENT_BLEND_M,
            "The bridge needs enough approach for the cap transitions")
    delta = pavement - baseline
    require(np.linalg.norm(delta[:, :, (0, 2)], axis=-1).max() <= .002,
            "The fitted pavement moves the baseline alignment")
    require(np.abs(delta[[0, -1], :, 1]).max() <= 1.5, "The bridge cap differs too far from its approach")
    weight = smooth(np.minimum(stations - start, end - stations) / ABUTMENT_BLEND_M)[:, None, None]
    return baseline + weight * delta, (1 - weight) * road_verge(baseline) + weight * verge


def checked_road(folder, digest):
    road = read_checked(folder, "manifest.json", digest)
    require(road["kind"] == "offline-estimated-road-mesh-window"
            and all(road.get(key) == value for key, value in FLAGS.items())
            and not any(road[name] for name in ("gradeReviewWindows", "crossingContacts", "reversedOrDegenerateRoadTriangles")),
            "Expected an unblocked bridge road window")
    return road


def package_bridge(build, fitted, fitted_sha, baseline, baseline_sha, crop, crop_sha, geoid, lidar, lidar_sha, output):
    build, fitted, baseline, crop, geoid, lidar, output = map(
        require_offline, (build, fitted, baseline, crop, geoid, lidar, output))
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(path) for path in (build, fitted, baseline, crop, lidar)),
            "Choose a new offline bridge output")
    window, original = checked_road(fitted, fitted_sha), checked_road(baseline, baseline_sha)
    matching_fields = ("canonicalRouteSha256", "gradeManifestSha256", "terrainManifestSha256", "sourceSections",
                       "startChainageMetres", "seamChainageMetres", "endChainageMetres")
    require(all(window[key] == original[key] for key in matching_fields)
            and not original.get("lidarBridgeGrade") and not original.get("lidarApproachGrade"),
            "The baseline must be an unfitted copy of the bridge road window")
    fit = window["lidarBridgeGrade"]
    require(all(section["structure"] in ("None", "Bridge") for section in window["sourceSections"]),
            "Expected exposed approaches to one bridge")
    route_hash = window["canonicalRouteSha256"]
    require_bound_hrdem_deck(fit, [section for section in window["sourceSections"] if section["structure"] == "Bridge"],
                             route_hash=route_hash)
    reference = fit["independentDeckReference"]
    raised_difference = reference["maximumFittedProfileDifferenceMetres"] + DECK_RISE_M
    require(raised_difference <= MAX_DECK_DIFFERENCE_M, "Estimated deck rise exceeds the independent height bound")
    interval, returns, lidar_reference = read_bridge_window(lidar, lidar_sha, route_hash)
    require(list(interval) == fit["observationIntervalMetres"] and all(fit[key] == value for key, value in lidar_reference.items()),
            "The fitted bridge and LiDAR window differ")
    origin, axis, road, _ = read_road_window_strips(fitted, window)
    baseline_origin, baseline_axis, baseline_road, _ = read_road_window_strips(baseline, original)
    require(axis == baseline_axis, "The fitted and baseline strips must share the same stations")
    stations = np.asarray(axis)
    start, end = axis[0], axis[-1]
    deck = fit["mappedBridgeMetres"]
    require(start >= SEAM + ABUTMENT_BLEND_M and all(bound in axis for bound in deck),
            "Expected a bridge east of Cypress with exact mapped deck stations")
    crossfall, lateral = estimate_crossfall(road, axis, fit, returns)
    pavement, verge = bridge_strips(stations, crossfall, deck)
    baseline_in_frame = transform(baseline_origin, origin, baseline_road.reshape(-1, 3)).reshape(-1, 2, 3)
    pavement, verge = align_approach_caps(stations, deck, baseline_in_frame, pavement, verge)
    centres = pavement.mean(axis=1)
    require(np.max(abs(np.diff(centres[:, 1]) / np.diff(stations))) <= .12, "Bridge grade exceeds its bound")

    base, faces, pixel_hash = read_ground_crop(crop, crop_sha, origin, geoid)
    corridor = LineString(centres[:, (0, 2)]).buffer(CORRIDOR_HALF_WIDTH_M)
    faces = faces[contains_xy(corridor, *base[faces].mean(axis=1)[:, (0, 2)].T)]
    ids, remap = np.unique(faces.ravel(), return_inverse=True)
    ground, faces = base[ids], remap.reshape(-1, 3)
    indices = regular_triangles(len(stations), 2)
    deck_faces = np.repeat((stations[:-1] >= deck[0]) & (stations[1:] <= deck[1]), 2)
    strips = (pavement.reshape(-1, 3), verge.reshape(-1, 3))
    protected = terrain_vertices_under(ground, faces, strips, indices, deck_faces)
    require(protected, "Native ground does not cover the deck")
    boundary = {i for edge in terrain_boundary(faces) for i in edge}
    filled, fill = add_approach_fill(ground, stations, pavement, verge, deck, boundary | set(protected))
    repaired, clearance = reconcile_ground(filled, faces, [(layer, indices, deck_faces) for layer in strips],
                                             fixed_vertices=boundary)
    require(np.array_equal(repaired[protected], ground[protected]), "Native ground changed below the deck")
    extents = extent_probe(repaired, faces, axis, deck, pavement, verge=verge)
    require(extents["deckClearanceCheck"] == "PASS", "Rebuilt terrain does not clear the full bridge deck")

    grade_dir = build / "first-release/estimated-grade"
    grade = read_checked(grade_dir, "manifest.json", window["gradeManifestSha256"])
    require(grade["candidateContentSha256"] == route_hash, "The grade and bridge do not share a canonical route")
    rows, sections, refs = profile_rows(grade_dir, grade, start - 32, end + 32)
    require(all(ref in window["profileInputs"] for ref in refs), "The bridge does not bind its grade inputs")
    support = road_support(rows, sections, start, end)
    support_axis = [point["chainage"] for point in support]
    ecef = local_frame(origin).transform(*centres[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE, errcheck=True)
    heights = Transformer.from_crs(4978, 4979, always_xy=True).transform(*ecef, errcheck=True)[2]
    points = [dict(point_at(support, support_axis, station), chainage=station - start, height=float(height) - SURFACE_RISE_M)
              for station, height in zip(axis, heights, strict=True)]
    title = "Hope corridor bridge - development fixture"
    fixture_id = "hope-bridge-" + fitted_sha[:16]
    limits = ["Isolated development fixture at canonical scale with estimated bridge and approach surfaces.",
              "The terrain checks cover separation from the installed strips. Structural support and adjacent joins are unverified."]
    route = dict(schemaVersion=1, id=fixture_id, title=title, origin=geo(points[0]), points=points,
                 nationalChainageOffsetMetres=start, fullRouteComplete=False, meshVertexJoinsFromM=0,
                 elevationStatus=limits[0], sourceIds=list(dict.fromkeys([*(p["sourceId"] for p in points), fit["observationSourceId"]])))
    seam = window["seamChainageMetres"]
    uv = np.column_stack((np.tile([0, 1], len(stations)), ((stations - start) / 3).repeat(2)))
    geometry = dict(samples=points, positions=pavement.ravel().tolist(), indices=indices.ravel().tolist(), uvs=uv.ravel().tolist())
    tiles, mesh_seam = split_geometry(dict(route, origin=origin), geometry, repaired, faces, strips[1], seam - start)
    r0, c0, r1, c1 = read_checked(crop, "manifest.json", crop_sha)["sourceWindow"]
    grid = base.reshape(r1 - r0, c1 - c0, 3)[::4, ::4]
    national = json.loads(NATIONAL.read_bytes())
    require(national["candidateContentSha256"] == route_hash, "The bridge does not match the national pilot route")
    source_refs, source = pilot_source_span(national, start, end)
    terrain = dict(
        schemaVersion=1, id=fixture_id, sourceId="nrcan-hrdem-mosaic-1m-2_3", origin=route["origin"], rows=grid.shape[0],
        columns=grid.shape[1], nativeResolutionMetres=1, renderGridSpacingMetres=[4, 4], heightDatum="WGS84 ellipsoidal",
        positions=transform(origin, route["origin"], grid.reshape(-1, 3)).ravel().tolist(),
        waterLevelLocal=-route["origin"]["height"])
    attribution = list(dict.fromkeys([*window["attribution"], "CanElevation HRDEM 1 m DTM and DSM under the Open Government Licence - Canada."]))
    nominal_road = dict(route, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in points])
    source_span = ([{key: ref[key] for key in ("id", "startChainage", "endChainage", "contentSha256")}
                    for ref in source_refs] if len(source_refs) > 1 else None)
    with TemporaryDirectory(dir=output.parent, prefix=".hope-bridge-") as temporary:
        staged = Path(temporary) / "output"
        world = staged / "fixture-hope-bridge/world"
        (world / "stream-pilot").mkdir(parents=True)
        initial_manifest = dict(schemaVersion=1, fullRouteComplete=False)
        world_manifest, route_file, terrain_file = publish_world(world, route, terrain, initial_manifest, end - start, attribution, limits)
        write_pilot_artifacts(national, source_refs[0], source, world / "stream-pilot", None, sha(Path(__file__).read_bytes()),
                              world_manifest, nominal_road, route_file, terrain_file, lidar_sha, chainage_offset=start,
                              seam_m=seam - start, ellipsoidal_road=True, mesh_arrays=tiles, estimates=limits,
                              height_datum="WGS84 ellipsoidal, isolated Hope bridge reconstruction", source_span=source_span)
        report = {**FLAGS, "kind": "offline-hope-bridge-development-pilot", "canonicalRouteSha256": route_hash,
                  "canonicalIntervalMetres": [start, end], "canonicalSeamMetres": seam, "deckMetres": deck,
                  "roadWindowManifestSha256": fitted_sha, "baselineWindowManifestSha256": baseline_sha,
                  "groundManifestSha256": crop_sha, "groundPixelArraySha256": pixel_hash, "geoidSha256": GEOID_SHA256,
                  "lidarManifestSha256": lidar_sha, "independentDeckReference": reference,
                  "estimatedRaisedDeckSourceProfileDifferenceUpperBoundMetres": raised_difference,
                  "approachCapBlendMetres": ABUTMENT_BLEND_M, "crossfall": lateral, "clearance": clearance,
                  "approachFill": fill, "reconstructedGroundComparison": extents, "meshSeam": mesh_seam,
                  "routeManifestSha256": sha((world / "route-manifest.json").read_bytes()),
                  "pilotManifestSha256": sha((world / "stream-pilot/manifest.json").read_bytes()),
                  "structuralSupportVerified": False, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
        raw = encode(report)
        atomic_write(staged / "manifest.json", raw)
        staged.rename(output)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": report["pilotManifestSha256"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("build", "fitted", "baseline", "crop", "geoid", "lidar", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    for name in ("fitted", "baseline", "crop", "lidar"):
        parser.add_argument(f"--{name}-sha256", required=True)
    args = parser.parse_args()
    print(encode(package_bridge(args.build, args.fitted, args.fitted_sha256, args.baseline, args.baseline_sha256,
                                args.crop, args.crop_sha256, args.geoid, args.lidar, args.lidar_sha256, args.output)).decode(), end="")
