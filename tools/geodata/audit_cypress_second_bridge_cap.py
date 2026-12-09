"""Probe the second Cypress bridge's east cap without editing or packaging either input."""

import argparse
from pathlib import Path

import numpy as np
from shapely import contains_xy, get_coordinates, points
from shapely.geometry import LineString, Polygon
from shapely.strtree import STRtree

from acquire_hrdem_ground_crop import checked_crop
from audit_calgary_approach_ground import audit_strips, read_native_ground_grid, read_road_window_strips, road_verge
from audit_cypress_bridge_join import EDGE_TOLERANCE_M, edge_in_ecef, gap_report
from audit_cypress_surface_overlap import pilot_tile, transect_heights
from audit_first_release import read_checked
from audit_hrdem_bridge_ground import read_ground_crop
from compile_calgary_bridge_fixture import transform
from compile_calgary_road_window import FLAGS
from compile_cypress_second_bridge import END as CAP, SEAM, START
from compile_cypress_terrain_join import terrain_boundary
from compile_world import atomic_write
from fit_approach_ground import GROUND_MARGIN_M, MAX_CUT_M, height_weights, regular_triangles
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256


TRANSITION_M = 72.
TERRAIN_HALF_WIDTH_M = 24.
MAX_ADJUSTMENT_M = .5
MAX_GRADE = .12
LAYERS = ("road", "shoulder")


def read_bridge_cap(fixture, digest, route_sha):
    bound = read_checked(fixture, "manifest.json", digest)
    require(bound["kind"] == "offline-cypress-second-bridge-fixture"
            and all(bound[k] == v for k, v in FLAGS.items())
            and bound["canonicalIntervalMetres"] == [START, CAP] and bound["seamMetres"] == SEAM
            and bound["structuralSupportVerified"] is False and bound["geoidSha256"] == GEOID_SHA256,
            "Expected the pinned, isolated second bridge")
    folder = require_offline(fixture / "fixture-second-bridge/world/stream-pilot")
    pilot = read_checked(folder, "manifest.json", bound["pilotManifestSha256"])
    require(pilot["kind"] == "development-national-world-manifest"
            and pilot["schemaVersion"] == 1 and pilot["pilotMeshSchema"] == 2
            and pilot["productionReady"] is pilot["publicRuntimeManifest"] is pilot["fullRouteComplete"] is False
            and pilot["nationalChainageOffsetMetres"] == START and pilot["canonicalLengthMetres"] == CAP - START
            and pilot["candidateContentSha256"] == route_sha and len(pilot["tiles"]) == 2,
            "Second-bridge pilot does not bind to the exposed road route")
    desc = pilot["tiles"][-1]
    tile, layers = pilot_tile(folder, pilot, desc)
    axis = [row[2] for row in tile["samples"]]
    require(tile["heightDatum"] == "WGS84 ellipsoidal, isolated second bridge reconstruction"
            and len(axis) == desc["sampleCount"] >= 2 and all(map(finite, axis))
            and (axis[0], axis[-1]) == (tile["startChainage"], tile["endChainage"]) == (SEAM - START, CAP - START)
            and all(a < b for a, b in zip(axis, axis[1:])), "Invalid datum or chainage at the bridge cap")
    for layer, key in zip(LAYERS, ("pilotRoadEdges", "pilotShoulderEdges"), strict=True):
        data = layers[layer]
        require(len(data["positions"]) == 6 * len(axis) and data["positions"][-6:] == tile[key]["end"]
                and np.array_equal(data["indices"], regular_triangles(len(axis), 2).ravel()),
                "Bridge cap edges are not the referenced strip vertices")
    return bound, desc, tile["pilotMeshOrigin"], axis[-1] - axis[-2], layers


def anchored_transition(axis, west, west_span, east):
    require(len(axis) >= 3 and west.shape == (2, 2, 3) and east.shape == (len(axis), 2, 3)
            and np.isfinite(west).all() and np.isfinite(east).all() and finite(west_span) and west_span > 0
            and np.isfinite(axis).all() and np.all(np.diff(axis) > 0), "Invalid cap strip")
    first = axis[1] - axis[0]
    west_tangent = (west[1] - west[0]) / west_span
    tangent_delta = west_tangent - (east[1] - east[0]) / first
    offset = west[1] - east[0] + first * tangent_delta
    length = axis[-1] - axis[1]
    t = ((axis[1:] - axis[1]) / length)[:, None, None]
    trial = east.copy()
    trial[0] = west[1]
    # Match the first real mesh segment's tangent, then fade the correction to zero.
    trial[1:] += (1 - t)**2 * ((1 + 2 * t) * offset + length * t * tangent_delta)
    require(np.linalg.norm(trial - east, axis=2).max() <= MAX_ADJUSTMENT_M
            and np.abs(np.diff(trial[:, :, 1], axis=0) / np.diff(axis)[:, None]).max() <= MAX_GRADE,
            "Cap transition exceeds the displacement or grade bound")
    require(np.linalg.norm((trial - east).mean(axis=1)[:, (0, 2)], axis=1).max() <= EDGE_TOLERANCE_M,
            "Cap transition would move the road alignment")
    return trial


def transect(road_cap, west, coarse, fine):
    cross = (road_cap[1] - road_cap[0])[[0, 2]]
    norm = np.linalg.norm(cross)
    require(norm > 0, "Degenerate cap transect")
    offsets = np.arange(-16., 17.)
    probes = road_cap.mean(axis=0)[[0, 2]] + offsets[:, None] * cross / norm
    old, *values = (transect_heights(grid, probes) for grid in (west, coarse, fine))
    require(np.isfinite([old, *values]).all(), "Terrain does not cover every cap probe")
    return {
        "offsetsTowardRightMetres": offsets.tolist(),
        **{name: {"differencesMetres": (z - old).tolist(), "maximumAbsoluteDifferenceMetres": float(abs(z - old).max())}
           for name, z in zip(("mrdem30mMinusFixture", "hrdem1mMinusFixture"), values, strict=True)},
    }


def match_lattice(ground, faces, old, old_faces, centre):
    band = LineString(centre).buffer(TERRAIN_HALF_WIDTH_M)
    selected = faces[contains_xy(band, *ground[faces].mean(axis=1)[:, (0, 2)].T)]
    require(len(selected) > 0, "No 1 m triangles in the transition band")
    bounds = ground[selected][:, :, (0, 2)]
    xz = old[old_faces][:, :, (0, 2)]
    nearby = old_faces[((xz.min(axis=1) <= bounds.max(axis=(0, 1)))
                        & (xz.max(axis=1) >= bounds.min(axis=(0, 1)))).all(axis=1)]
    ids = np.unique(nearby)
    a, b = STRtree(points(ground[:, (0, 2)])).query_nearest(
        points(old[ids][:, (0, 2)]), max_distance=EDGE_TOLERANCE_M, all_matches=False)
    require(len(a) == len(ids) == len(np.unique(b)) and len(ids) > 0,
            "Fixture terrain does not map one-to-one to the 1 m grid near the cap")
    mapping = np.full(len(old), -1)
    mapping[ids[a]] = b
    kept_keys = set(map(tuple, mapping[nearby]))
    require(len(kept_keys) == len(nearby) and kept_keys <= set(map(tuple, faces)),
            "Fixture triangles do not use the pinned 1 m grid diagonal")
    kept = np.array([tuple(face) in kept_keys for face in selected])
    seam = terrain_boundary(selected[kept]) & {(end, start) for start, end in terrain_boundary(selected[~kept])}
    require(seam, "The 1 m extension has no shared terrain edges")
    direction = centre[1] - centre[0]
    return {
        "matchedExistingFacesInBand": int(kept.sum()),
        "additionalNativeFacesInBand": int((~kept).sum()),
        "sharedBoundaryEdges": len(seam),
        "maximumHorizontalVertexDeltaMetres": float(np.linalg.norm(
            (ground[b] - old[ids[a]])[:, (0, 2)], axis=1).max()),
        "maximumFixtureTerrainProjectionPastRoadCapMetres": float(
            ((old[:, (0, 2)] - centre[0]) @ (direction / np.linalg.norm(direction))).max()),
    }, old[nearby]


def frozen_ground_clearance(ground, axis, layers):
    """Measure required vertical clearance on the old triangles, not on a blended proxy."""
    polygons = [Polygon(t[:, (0, 2)]) for t in ground]
    require(all(p.is_valid and p.area > 0 for p in polygons), "Invalid fixed terrain triangles")
    tree = STRtree(polygons)
    indices = regular_triangles(len(axis), 2)
    peaks = {}
    for name, layer in zip(LAYERS, layers, strict=True):
        for face in indices:
            top = layer.reshape(-1, 3)[face]
            area = Polygon(top[:, (0, 2)])
            require(area.is_valid and area.area > 0 and not area.exterior.is_ccw, "Folded or degenerate transition strip")
            for j in tree.query(area, predicate="intersects"):
                xy = get_coordinates(area.intersection(polygons[j]))
                if not len(xy):
                    continue
                weights = height_weights(top, xy)
                delta = height_weights(ground[j], xy) @ ground[j, :, 1] - weights @ top[:, 1]
                i = int(delta.argmax())
                if name not in peaks or delta[i] > peaks[name]["maximumGroundAboveSurfaceMetres"]:
                    peaks[name] = {
                        "maximumGroundAboveSurfaceMetres": float(delta[i]),
                        "clearanceDeficitMetres": max(0., float(delta[i]) + GROUND_MARGIN_M),
                        "chainageMetres": float(weights[i] @ axis[face // 2]),
                    }
        require(name in peaks, f"No fixed terrain overlaps the {name} transition")
    return {"status": "FAIL" if any(p["clearanceDeficitMetres"] > 1e-7 for p in peaks.values()) else "PASS",
            "surfaces": peaks}


def audit(build, fixture, fixture_sha, window_dir, window_sha, crop, crop_sha, geoid, output):
    build, fixture, window_dir, crop, geoid, output = map(
        require_offline, (build, fixture, window_dir, crop, geoid, output))
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(path) for path in (build, fixture, window_dir, crop)),
            "Choose a new output directory outside the input directories")
    window = read_checked(window_dir, "manifest.json", window_sha)
    require(window["kind"] == "offline-estimated-road-mesh-window" and all(window[k] == v for k, v in FLAGS.items())
            and window["startChainageMetres"] == CAP and all(s["structure"] == "None" for s in window["sourceSections"])
            and not (window["gradeReviewWindows"] or window["crossingContacts"] or window["reversedOrDegenerateRoadTriangles"]),
            "Expected an exposed research window starting exactly at the bridge cap")
    route_sha = window["canonicalRouteSha256"]
    grade_dir = require_offline(build / "first-release/estimated-grade")
    grade = read_checked(grade_dir, "manifest.json", window["gradeManifestSha256"])
    require(grade["kind"] == "offline-first-release-estimated-road-profile" and grade["schemaVersion"] == 1
            and grade["productionReady"] is grade["roadSurfaceVerified"] is False
            and grade["candidateContentSha256"] == route_sha
            and grade["verticalTransformation"]["sourceSha256"] == GEOID_SHA256,
            "Expected a matching CGG2013a-converted grade")
    binding, desc, west_origin, west_span, layers = read_bridge_cap(fixture, fixture_sha, route_sha)
    origin, all_stations, all_road, _ = read_road_window_strips(window_dir, window)
    stop = int(np.searchsorted(all_stations, CAP + TRANSITION_M))
    require(2 <= stop < len(all_stations) - 1 and all_stations[stop] < window["seamChainageMetres"]
            and all_stations[stop] <= CAP + TRANSITION_M + 8,
            "The first road tile must cover the full cap transition")
    axis = np.array(all_stations[:stop + 1])
    sections = [s for s in window["sourceSections"] if s["startChainage"] < axis[-1] and s["endChainage"] > CAP]
    base = (all_road[:stop + 1], road_verge(all_road[:stop + 1]))
    raw, aligned, trial = {}, {}, []
    for name, east, next_row in zip(LAYERS, base, (all_road[stop + 1], road_verge(all_road[stop + 1:stop + 2])[0]), strict=True):
        west = np.array(layers[name]["positions"][-12:]).reshape(2, 2, 3)
        prior = transform(west_origin, origin, west.reshape(-1, 3)).reshape(2, 2, 3)
        candidate = anchored_transition(axis, prior, west_span, east)
        arrival = (candidate[-1] - candidate[-2])[:, 1] / (axis[-1] - axis[-2])
        departure = (next_row - east[-1])[:, 1] / (all_stations[stop + 1] - axis[-1])
        raw[name] = gap_report(edge_in_ecef(west_origin, west[-1]), edge_in_ecef(origin, east[0]))
        aligned[name] = {
            "atFixtureCap": gap_report(edge_in_ecef(west_origin, west[-1].astype(np.float32)),
                                       edge_in_ecef(origin, candidate[0].astype(np.float32))),
            "atExposedRoad": gap_report(edge_in_ecef(origin, candidate[-1]), edge_in_ecef(origin, east[-1])),
            "fixtureEdgeGrades": ((prior[1] - prior[0])[:, 1] / west_span).tolist(),
            "exposedEdgeGrades": ((east[1] - east[0])[:, 1] / (axis[1] - CAP)).tolist(),
            "trialEdgeGrades": ((candidate[1] - candidate[0])[:, 1] / (axis[1] - CAP)).tolist(),
            "gradeChangeAtExposedRoad": (departure - arrival).tolist(),
            "maximumAdjustmentMetres": float(np.linalg.norm(candidate - east, axis=2).max()),
        }
        require(aligned[name]["atFixtureCap"]["status"] == aligned[name]["atExposedRoad"]["status"] == "PASS",
                "Trial strip does not meet both caps")
        trial.append(candidate)

    old = np.array(layers["terrain"]["positions"]).reshape(-1, 3)
    old_faces = np.array(layers["terrain"]["indices"]).reshape(-1, 3)
    require(np.isfinite(old).all() and old_faces.size and old_faces.dtype.kind in "iu"
            and old_faces.min() >= 0 and old_faces.max() < len(old), "Invalid fixture terrain")
    old = transform(west_origin, origin, old)
    coarse, _ = read_native_ground_grid(build, window, origin, geoid_sha=GEOID_SHA256)
    crop_meta = read_checked(crop, "manifest.json", crop_sha)
    r0, c0, r1, c1 = checked_crop(crop_meta["sourceWindow"])
    require((r1 - r0) * (c1 - c0) <= 65_536, "Use a targeted 1 m crop of at most 65,536 pixels")
    ground, faces, pixels = read_ground_crop(crop, crop_sha, origin, geoid)
    heights = transect(base[0][0], old[old_faces], coarse.reshape(-1, 3)[regular_triangles(*coarse.shape[:2])],
                       ground[faces])
    baseline = audit_strips(ground, faces, axis.tolist(), *base, sections)
    native_trial = audit_strips(ground, faces, axis.tolist(), *trial, sections)
    lattice, held = match_lattice(ground, faces, old, old_faces, trial[0].mean(axis=1)[:, (0, 2)])
    fixed = frozen_ground_clearance(held, axis, trial)

    inputs = {
        "canonicalRouteSha256": route_sha, "fixtureManifestSha256": fixture_sha,
        "fixturePilotManifestSha256": binding["pilotManifestSha256"], "fixtureTileSha256": desc["sha256"],
        "exposedWindowManifestSha256": window_sha, "exposedFirstTileSha256": window["tiles"][0]["sha256"],
        "estimatedGradeManifestSha256": window["gradeManifestSha256"],
        "mrdemManifestSha256": window["terrainManifestSha256"], "mrdemPatchSha256s": [r["sha256"] for r in window["terrainInputs"]],
        "groundCropManifestSha256": crop_sha, "groundPixelArraySha256": pixels, "geoidSha256": GEOID_SHA256,
        "groundCropSource": {k: crop_meta[k] for k in ("sourceUrl", "sourceETag", "sourceCRS",
                                                        "sourceAffineTransform", "verticalDatum", "sourceWindow",
                                                        "attribution")},
    }
    strips = encode({
        **FLAGS, "kind": "offline-cypress-cap-trial-strips", "inputs": inputs, "origin": origin,
        "stationsMetres": axis.tolist(), "indices": regular_triangles(len(axis), 2).ravel().tolist(),
        **{name: data.ravel().tolist() for name, data in zip(LAYERS, trial, strict=True)},
    })
    report = {
        **FLAGS, "kind": "offline-cypress-second-bridge-cap-audit", "requirements": ["G03", "G19", "G22"],
        "inputs": inputs, "canonicalCapMetres": CAP, "trialIntervalMetres": axis[[0, -1]].tolist(),
        "edgeToleranceMetres": EDGE_TOLERANCE_M, "clearanceMarginMetres": GROUND_MARGIN_M, "cutLimitMetres": MAX_CUT_M,
        "asSuppliedStripEdges": raw, "terrainTransect": heights, "trialStripEdges": aligned,
        "unmodifiedStripsAgainstNative1m": baseline, "trialStripsAgainstNative1m": native_trial,
        "candidateTerrainLattice": lattice, "trialAgainstFixedFixtureTerrain": fixed,
        "trialStripsSha256": sha(strips), "terrainJoinVerified": False, "structuralSupportVerified": False,
        "collisionVerifiedMetres": 0, "newContinuouslyPlayableMetres": 0,
        "limitations": "The exposed shoulder is estimated. The trial ends at the first existing road station at least "
                       "72 m east of the cap. The straight transect is not a terrain seam. Shared native grid edges "
                       "describe a possible splice, not an exported terrain join. Native cuts are simulations; they "
                       "cannot change the existing fixture terrain. No support or loader, collision or browser test "
                       "of the trial is implied. Only diagnostic strips are exported, not a game package.",
    }
    output.mkdir()
    atomic_write(output / "transition-strips.json", strips)
    atomic_write(output / "report.json", encode(report))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for label in ("build", "fixture", "window", "crop", "geoid", "output"):
        parser.add_argument(f"--{label}", type=Path, required=True)
    for label in ("fixture", "window", "crop"):
        parser.add_argument(f"--{label}-sha256", required=True)
    args = parser.parse_args()
    print(encode(audit(args.build, args.fixture, args.fixture_sha256, args.window, args.window_sha256,
                       args.crop, args.crop_sha256, args.geoid, args.output)).decode(), end="")
