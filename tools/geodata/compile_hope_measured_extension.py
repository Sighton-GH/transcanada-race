"""Join a retained Hope opening to a checksum-bound measured road candidate."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_cypress_surface_overlap import local_frame
from audit_first_release import read_checked
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_road_window import FLAGS
from compile_cypress_opening_handoff import TRANSITION_HALF_M, build_transition, checked_input, publish_world
from compile_cypress_preview import point_at
from compile_cypress_terrain_join import SEAM_TOLERANCE_M, geo, terrain_boundary
from compile_hope_extension import FIXTURE_WORLD, KIND, MAX_TILES, PREFIX_KIND, route_seams
from compile_world import NATIONAL, atomic_write, pilot_source_span, pilot_source_span_entries, write_pilot_artifacts
from fit_approach_ground import MAX_CUT_M, MAX_FRAME_ROUNDOFF_M, reconcile_ground, regular_triangles
from fit_hope_breakline import signed_areas
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


TAPER_METRES = 24.
# Match the streamed renderer and collision anchor in world-streaming-pilot.ts.
STREAM_PARTITION_METRES = 600.


def check_installed_triangles(joined, origin):
    report = []
    for tile in joined:
        frame = tile["origin"]
        translation = transform(frame, origin, np.zeros((1, 3)))
        anchor = np.floor(translation / STREAM_PARTITION_METRES + .5) * STREAM_PARTITION_METRES
        minimums = {}
        for layer in tile["surfaces"]:
            vertices = np.asarray(layer["positions"]).reshape(-1, 3)
            faces = np.asarray(layer["indices"]).reshape(-1, 3)
            offsets = transform(frame, origin, vertices) - anchor
            areas = signed_areas(offsets, faces)
            installed = signed_areas(offsets.astype(np.float32).astype(float), faces)
            require(np.isfinite(installed).all() and np.all(installed * areas > 0),
                    "A joined breakline triangle collapses or reverses in the installed Float32 coordinates")
            minimums[layer["kind"]] = float(np.abs(installed).min())
        report.append(minimums)
    return report


def taper_edges(stations, strip, cap, tangent):
    """Match the retained edge and tangent, tapering back to the measured strip."""
    require(len(stations) >= 3 and np.isfinite(stations).all() and np.all(np.diff(stations) > 0)
            and stations[-1] - stations[0] > TAPER_METRES and strip.shape == (len(stations), 2, 3)
            and cap.shape == tangent.shape == (2, 3) and np.isfinite(strip).all()
            and np.isfinite(cap).all() and np.isfinite(tangent).all(), "Invalid measured cap taper input")
    delta = cap - strip[0]
    require(np.linalg.norm(delta[:, (0, 2)], axis=1).max() <= SEAM_TOLERANCE_M and np.max(abs(delta[:, 1])) <= 1.5,
            "Measured cap differs too far from the retained opening")
    correction = tangent - (strip[1] - strip[0]) / (stations[1] - stations[0])
    t = np.minimum((stations - stations[0]) / TAPER_METRES, 1.)[:, None, None]
    shaped = strip + (1 - t)**2 * ((1 + 2 * t) * delta + TAPER_METRES * t * correction)
    shaped[0] = cap
    return shaped


def checked_measurement(folder, digest, route_sha, seam):
    report = read_checked(folder, "manifest.json", digest)
    start, end = report["canonicalIntervalMetres"]
    require(report["kind"] == "offline-hope-measured-road-candidate" and all(report[k] == v for k, v in FLAGS.items())
            and report["canonicalRouteSha256"] == route_sha and start == seam < end
            and report["clearance"] == "PASS" and report["candidateTerrainEmitted"] is True
            and finite(report["gapReviewThresholdMetres"]) and report["gapReviewThresholdMetres"] > 0
            and set(report["supportReviewIntervals"]) == {"pavement", "verge"}
            and not any(report["supportReviewIntervals"].values()), "Expected a checked, adjoining measured road without open strip gaps")
    road = read_checked(folder, "road.json", report["roadSha256"])
    terrain = read_checked(folder, "terrain.json", report["terrainSha256"])
    stations = np.asarray(road["canonicalStationsMetres"], dtype=float)
    require(stations.ndim == 1 and len(stations) >= 3 and stations[[0, -1]].tolist() == [start, end]
            and terrain["origin"] == road["origin"]
            and np.array_equal(road["stripIndices"], regular_triangles(len(stations), 2).ravel()),
            "Measured geometry does not match the reported interval or strip topology")
    return report, road, terrain, stations


def prepare_measured(road, terrain, stations, edges, gap_review_m):
    origin = road["origin"]

    def pin(kind, key):
        edge = np.asarray(edges[kind + "Edge"])
        tangent = np.asarray(edges[kind + "Tangent"])
        cap = transform(edges["origin"], origin, edge)
        slope = transform(edges["origin"], origin, edge + tangent) - cap
        strip = np.asarray(road[key], dtype=float).reshape(-1, 2, 3)
        return taper_edges(stations, strip, cap, slope)

    pavement, verge = pin("road", "pavement"), pin("shoulder", "verge")
    faces = np.asarray(road["stripIndices"]).reshape(-1, 3)
    ground = np.asarray(terrain["positions"], dtype=float).reshape(-1, 3)
    ground_faces = np.asarray(terrain["indices"]).reshape(-1, 3)
    boundary = {i for edge in terrain_boundary(ground_faces) for i in edge}
    check = np.zeros(len(faces), dtype=bool)
    surfaces = [(strip.reshape(-1, 3), faces, check) for strip in (pavement, verge)]
    repaired, clearance = reconcile_ground(ground, ground_faces, surfaces, fixed_vertices=boundary, audit_support=True,
                                           fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M)
    _, post_taper = reconcile_ground(repaired, ground_faces, surfaces, fixed_vertices=range(len(ground)), audit_support=True,
                                     fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M)
    max_gap = max(peak["gapMetres"] for peak in post_taper["maximumSurfaceAboveNative"].values())
    require(max_gap <= gap_review_m, "The taper opens a measured road or verge support gap")
    clearance["maximumSurfaceAboveRepairedTerrainMetres"] = max_gap
    centre = pavement.mean(axis=1)
    require(np.max(abs(np.diff(centre[:, 1]) / np.diff(stations))) <= .12, "Measured transition grade exceeds its bound")
    ecef = local_frame(origin).transform(*centre[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE, errcheck=True)
    heights = Transformer.from_crs(4978, 4979, always_xy=True).transform(*ecef, errcheck=True)[2]
    refs = road["referenceRoutePoints"]
    ref_axis = [p["chainage"] for p in refs]
    require(ref_axis[0] <= stations[0] < stations[-1] <= ref_axis[-1] and np.all(np.diff(ref_axis) > 0),
            "The measured reference does not cover the strip stations")
    canonical_points = [dict(point_at(refs, ref_axis, float(s)), height=float(h) - SURFACE_RISE_M)
                        for s, h in zip(stations, heights, strict=True)]
    tile_origin = geo(point_at(canonical_points, stations, (stations[0] + stations[-1]) / 2))

    def layer(kind, xyz, tri, uvs):
        local = transform(origin, tile_origin, xyz.reshape(-1, 3))
        return dict(kind=kind, positions=local.ravel().tolist(), indices=tri.ravel().tolist(), uvs=uvs.ravel().tolist())

    width = np.asarray([p["width"] for p in canonical_points])
    road_uvs = np.column_stack((np.zeros(len(stations)), stations / 3, width / 3, stations / 3))
    layers = dict(road=layer("road", pavement, faces, road_uvs),
                  terrain=layer("terrain", repaired, ground_faces, repaired[:, (0, 2)] / 600),
                  shoulder=layer("shoulder", verge, faces, verge.reshape(-1, 3)[:, (0, 2)]))
    return dict(pilotMeshOrigin=tile_origin), layers, canonical_points, clearance


def package_measured(prefix, prefix_sha, measured, measured_sha, output, *, transition_half_width_m=TRANSITION_HALF_M):
    prefix, measured, output = map(require_offline, (prefix, measured, output))
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(p) for p in (prefix, measured)), "Choose a fresh offline output")
    national = json.loads(NATIONAL.read_bytes())
    directory, world, route, pilot, tiles, west = checked_input(prefix, prefix_sha, PREFIX_KIND, FIXTURE_WORLD,
                                                               0, None, national, tile_counts=range(3, MAX_TILES))
    route_sha, seam = west["canonicalRouteSha256"], world["totalLength"]
    require(route_sha == pilot["candidateContentSha256"] == national["candidateContentSha256"],
            "The retained opening must use the checked canonical alignment")
    east, road, ground, stations = checked_measurement(measured, measured_sha, route_sha, seam)
    east_tile, east_layers, points, taper = prepare_measured(road, ground, stations, west["joinEdges"],
                                                           east["gapReviewThresholdMetres"])
    west_tile, west_layers = tiles[-1]
    joined, audit = build_transition(west_tile, west_layers, east_tile, east_layers, route["origin"],
                                     fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M, half_width_m=transition_half_width_m)
    bound = east["geometryClearance"]["maximumCutMetres"] + taper["maximumCutMetres"] + audit["clearance"]["maximumCutMetres"]
    require(bound <= MAX_CUT_M, "Measured taper and seam would exceed the cumulative cut bound")
    end = east["canonicalIntervalMetres"][1]
    source_refs, source = pilot_source_span(national, 0, end)
    seams = [*route_seams(tiles, 0, seam), seam]
    inputs = [prefix_sha, measured_sha]
    if transition_half_width_m != TRANSITION_HALF_M:
        inputs.append(transition_half_width_m)
    identity = sha(encode(inputs))
    retained = dict(route, id=f"horseshoe-hope-measured-{identity[:16]}", title="Horseshoe Bay to the measured Hope embankment (development)",
                    points=[*route["points"], *points[1:]], sourceIds=list(dict.fromkeys([*route["sourceIds"], *(p["sourceId"] for p in points)])))
    meshes = [dict(origin=t["pilotMeshOrigin"], surfaces=t["pilotSurfaces"]) for t, _ in tiles[:-1]] + joined
    bootstrap = world["terrain"]
    terrain = read_checked(directory, Path(bootstrap["url"]).name, pilot["pilotTerrainSha256"], bootstrap["bytes"])
    limits = ["Isolated streaming fixture based on the measured alignment and estimated shoulder geometry.",
              "Structural support, browser driving and continuous coverage beyond the last cap require separate acceptance."]
    estimate = east.get("estimatedEmbankment")
    if estimate is not None:
        limits.append("The final embankment is modeled terrain with a bounded toe and retained pavement and verge.")
    minimum_areas = check_installed_triangles(joined, route["origin"])
    if transition_half_width_m != TRANSITION_HALF_M or (estimate and estimate.get("method") == "constrained-breaklines"):
        audit["installedMinimumTriangleAreasM2"] = minimum_areas
    attribution = list(dict.fromkeys([*world["attribution"], "LidarBC, under the Open Government Licence – British Columbia.",
                                      "CanElevation HRDEM, under the Open Government Licence – Canada."]))
    with TemporaryDirectory(dir=output.parent, prefix=".hope-measured-") as temporary:
        staged = Path(temporary) / "output"
        folder = staged / FIXTURE_WORLD
        (folder / "stream-pilot").mkdir(parents=True)
        manifest, route_file, terrain_file = publish_world(folder, retained, terrain, world, end, attribution, limits)
        raised = dict(retained, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in retained["points"]])
        write_pilot_artifacts(national, source_refs[0], source, folder / "stream-pilot", None, sha(Path(__file__).read_bytes()),
                              manifest, raised, route_file, terrain_file, east["observedProfileManifestSha256"],
                              seam_m=seams[0], additional_seams=seams[1:], ellipsoidal_road=True, mesh_arrays=meshes,
                              estimates=limits, height_datum="WGS84 ellipsoidal; isolated measured Hope extension",
                              source_span=pilot_source_span_entries(source_refs))
        report = {**FLAGS, "kind": KIND, "openingManifestSha256": prefix_sha, "measuredManifestSha256": measured_sha,
                  "canonicalRouteSha256": route_sha, "canonicalIntervalMetres": [0, end], "seamsMetres": seams,
                  "taperMetres": TAPER_METRES, "taperClearance": taper, "terrainTransition": audit,
                  "measuredTerrainCutUpperBoundMetres": bound, "structuralSupportVerified": False,
                  "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
                  "pilotManifestSha256": sha((folder / "stream-pilot/manifest.json").read_bytes())}
        if estimate is not None:
            report["estimatedEmbankment"] = estimate
        raw = encode(report)
        atomic_write(staged / "manifest.json", raw)
        staged.rename(output)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": report["pilotManifestSha256"], "datasetId": retained["id"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("prefix", "measured", "output"):
        parser.add_argument(f"--{name}", required=True, type=Path)
    for name in ("prefix", "measured"):
        parser.add_argument(f"--{name}-sha256", required=True)
    parser.add_argument("--transition-half-width-m", type=float, default=TRANSITION_HALF_M)
    args = parser.parse_args()
    print(encode(package_measured(args.prefix, args.prefix_sha256, args.measured, args.measured_sha256, args.output,
                                  transition_half_width_m=args.transition_half_width_m)).decode(), end="")
