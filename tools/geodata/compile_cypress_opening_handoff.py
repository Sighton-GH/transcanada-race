"""Join the checked Horseshoe Bay opening and second Cypress bridge in a development pilot."""

import argparse
import json
from pathlib import Path

import numpy as np
from shapely import constrained_delaunay_triangles
from shapely.geometry import Polygon

from audit_cypress_surface_overlap import pilot_tile
from audit_first_release import read_checked
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_road_window import FLAGS
from compile_cypress_second_bridge import SEAM, START
from compile_cypress_terrain_join import SEAM_M as FIRST_SEAM, SEAM_TOLERANCE_M, route_input, terrain_boundary
from compile_world import NATIONAL, atomic_write, checked_tile, matches_pilot_source, write_pilot_artifacts
from fit_approach_ground import reconcile_ground, regular_triangles
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline


TRANSITION_HALF_M = 8.
FIXTURE_ID = "horseshoe-cypress-second-bridge-handoff-v1"


def in_frame(tile, layer, target):
    xyz = np.asarray(layer['positions']).reshape(-1, 3)
    return transform(tile['pilotMeshOrigin'], target, xyz), np.asarray(layer['indices']).reshape(-1, 3)


def clip_terrain(xyz, faces, center, direction, offset, sign):
    """Cut on a transverse plane, reusing the same vertex on each shared edge."""
    signed = sign * ((xyz[:, (0, 2)] - center) @ direction - offset)
    verts = list(xyz)
    cached = {}
    kept = faces[np.all(signed[faces] >= 0, axis=1)].tolist()
    split = faces[np.any(signed[faces] > 0, axis=1) & np.any(signed[faces] < 0, axis=1)]
    for tri in split:
        poly = []
        for a, b in zip(tri, np.roll(tri, -1)):
            if signed[a] >= 0:
                poly.append(a)
            if signed[a] * signed[b] < 0:
                key = tuple(sorted((a, b)))
                if key not in cached:
                    ratio = signed[a] / (signed[a] - signed[b])
                    cached[key] = len(verts)
                    verts.append(xyz[a] + ratio * (xyz[b] - xyz[a]))
                poly.append(cached[key])
        kept.extend([poly[0], poly[i], poly[i + 1]] for i in range(1, len(poly) - 1))
    ids, inverse = np.unique(kept, return_inverse=True)
    verts = np.asarray(verts)[ids]
    faces = np.asarray(inverse).reshape(-1, 3)
    on_cut = np.abs((verts[:, (0, 2)] - center) @ direction - offset) < 1e-7
    edges = [(a, b) for a, b in terrain_boundary(faces) if on_cut[a] and on_cut[b]]
    cross = np.array([-direction[1], direction[0]])
    border = sorted({i for edge in edges for i in edge}, key=lambda i: float(verts[i, [0, 2]] @ cross))
    normalized = {frozenset(pair) for pair in edges}
    require(len(border) >= 2 and normalized == {frozenset(pair) for pair in zip(border, border[1:])}, 'Terrain cut must produce one open boundary')
    return verts, faces, border


def connect_terrain(west, east):
    """Fill only the strip between the cut edges, preserving both sampled borders."""
    left, left_faces, left_edge = west
    right, right_faces, right_edge = east
    xyz = np.vstack((left, right))
    right_edge = [len(left) + i for i in right_edge]
    shell = [*left_edge, *reversed(right_edge)]
    polygon = Polygon(xyz[shell][:, (0, 2)])
    require(polygon.is_valid and polygon.area > 0, 'Transition shell is invalid')
    by_coord = {tuple(xyz[i, [0, 2]]): i for i in shell}
    tris = []
    for triangle in constrained_delaunay_triangles(polygon).geoms:
        coordinates = list(triangle.exterior.coords)[:-1]
        require(triangle.area > 1e-9, 'Transition triangle is too small')
        if triangle.exterior.is_ccw:
            coordinates.reverse()
        tris.append([by_coord[p] for p in coordinates])
    faces = np.vstack((left_faces, right_faces + len(left), tris))
    boundary = terrain_boundary(faces)
    border = {frozenset(e) for e in boundary}
    attached_edges = [*zip(left_edge, left_edge[1:]), *zip(right_edge, right_edge[1:])]
    require(not any(frozenset(edge) in border for edge in attached_edges), "Transition keeps an open border")
    directed = {(int(a), int(b)) for a, b in zip(faces.ravel(), faces[:, [1, 2, 0]].ravel(), strict=True)}
    require(all((a, b) in directed and (b, a) in directed for a, b in attached_edges),
            "Transition attaches with inconsistent terrain winding")
    return xyz, faces, len(tris)


def transition_strip(west, east, center, along, half_width_m, kind):
    # Keep the existing four-row audit on each side and extend it for denser source stations.
    west_offsets = ((west[:, (0, 2)] - center) @ along).reshape(-1, 2).max(axis=1)
    east_offsets = ((east[:, (0, 2)] - center) @ along).reshape(-1, 2).min(axis=1)
    west_bound = max(0, len(west_offsets) - 4)
    east_bound = min(3, len(east_offsets) - 1)
    before = np.flatnonzero(west_offsets[:west_bound + 1] <= -half_width_m)
    after = np.flatnonzero(east_offsets[east_bound:] >= half_width_m)
    require(len(before) and len(after), f"The audited {kind} strip does not cover the terrain transition")
    west_row, east_row = before[-1], east_bound + after[0]
    return np.vstack((west[2 * west_row:], east[2:2 * (east_row + 1)]))


def build_transition(west, w, east, e, uv_origin, *, fixed_vertex_roundoff_m=0., half_width_m=TRANSITION_HALF_M):
    require(4 <= half_width_m <= 12, "Terrain transition half-width must be between 4 and 12 m")
    origin = east["pilotMeshOrigin"]
    wxyz, _ = in_frame(west, w["road"], origin)
    exyz, _ = in_frame(east, e["road"], origin)
    past = wxyz.reshape(-1, 2, 3).mean(axis=1)
    future = exyz.reshape(-1, 2, 3).mean(axis=1)
    center = future[0, [0, 2]]
    along = future[1, [0, 2]] - past[-2, [0, 2]]
    along /= np.linalg.norm(along)
    left = clip_terrain(*in_frame(west, w["terrain"], origin), center, along, -half_width_m, -1)
    right = clip_terrain(*in_frame(east, e["terrain"], origin), center, along, half_width_m, 1)
    xyz, faces, triangles = connect_terrain(left, right)
    signed = (xyz[:, [0, 2]] - center) @ along
    band_vertices = abs(signed) <= half_width_m + 1e-7
    mutable = np.unique(faces[band_vertices[faces].any(axis=1)])
    fixed = np.setdiff1d(np.arange(len(xyz)), mutable)
    # Neither the existing deck ground nor the opening's first seam lies in this band.
    surfaces, edge_gaps = [], {}
    for kind in ("road", "shoulder"):
        a, _ = in_frame(west, w[kind], origin)
        b, _ = in_frame(east, e[kind], origin)
        gap = float(np.linalg.norm(a[-2:] - b[:2], axis=1).max())
        require(gap <= SEAM_TOLERANCE_M, f"The preserved {kind} caps do not meet")
        edge_gaps[kind] = gap
        local_strip = transition_strip(a, b, center, along, half_width_m, kind)
        indices = regular_triangles(len(local_strip) // 2, 2)
        surfaces.append((local_strip, indices, np.zeros(len(indices), dtype=bool)))
    repaired, audit = reconcile_ground(xyz, faces, surfaces, fixed_vertices=fixed, audit_support=True,
                                       fixed_vertex_roundoff_m=fixed_vertex_roundoff_m)
    follows_seam = signed[faces].mean(axis=1) >= 0
    partitions = [faces[~follows_seam], faces[follows_seam]]
    l, r = (terrain_boundary(part) for part in partitions)
    shared = l & {(b, a) for a, b in r}
    require(shared and not l & r and np.array_equal(np.unique(list(shared)), np.intersect1d(*partitions)),
            "The transition partitions must share all terrain boundary vertices")
    seam_ids = np.unique(list(shared))
    meshes, exported_seams = [], []
    for tile, layers, ground in zip((west, east), (w, e), partitions, strict=True):
        ids, back = np.unique(ground, return_inverse=True)
        tile_origin = tile["pilotMeshOrigin"]
        local = transform(origin, tile_origin, repaired[ids])
        uvs = transform(origin, uv_origin, repaired[ids])[:, [0, 2]] / 600
        exported_seams.append(transform(tile_origin, origin, local[np.searchsorted(ids, seam_ids)]).astype(np.float32))
        terrain = dict(kind="terrain", positions=local.ravel().tolist(), indices=back.ravel().tolist(), uvs=uvs.ravel().tolist())
        meshes.append(dict(origin=tile_origin, surfaces=[layers["road"], terrain, layers["shoulder"]]))
    terrain_gap = float(np.linalg.norm(exported_seams[0] - exported_seams[1], axis=1).max())
    require(terrain_gap <= SEAM_TOLERANCE_M, "Exported terrain vertices drifted at the seam")
    report = dict(transitionTriangles=triangles, sharedTerrainEdges=len(shared), terrainFloat32GapMetres=terrain_gap,
                  stripEdgeGapMetres=edge_gaps, clearance=audit)
    if half_width_m != TRANSITION_HALF_M:
        report["halfWidthMetres"] = half_width_m
    return meshes, report


def checked_input(folder, digest, kind, world_rel, start, end, national, *, tile_counts=(2,)):
    report = read_checked(folder, "manifest.json", digest)
    world = folder / world_rel
    pilot_dir = world / "stream-pilot"
    pilot = read_checked(pilot_dir, "manifest.json", report["pilotManifestSha256"])
    require(report["kind"] == kind and all(report[key] == value for key, value in FLAGS.items())
            and report["canonicalIntervalMetres"][0] == start
            and (end is None or report["canonicalIntervalMetres"][1] == end)
            and pilot["kind"] == "development-national-world-manifest"
            and pilot["publicRuntimeManifest"] is pilot["productionReady"] is pilot["fullRouteComplete"] is False
            and pilot.get("nationalChainageOffsetMetres", 0) == start
            and pilot["canonicalLengthMetres"] == report["canonicalIntervalMetres"][1] - start
            and matches_pilot_source(pilot, national, start, report["canonicalIntervalMetres"][1])
            and len(pilot["tiles"]) in tile_counts, "Wrong development pilot input")
    manifest, route = route_input(world, pilot)
    tiles = [pilot_tile(pilot_dir, pilot, desc) for desc in pilot["tiles"]]
    return world, manifest, route, pilot, tiles, report


def publish_world(world, route, terrain, source_world, total, attribution, limits):
    def publish(name, data):
        raw = encode(data)
        digest = sha(raw)
        file = world / f"{name}-{digest[:16]}.json"
        atomic_write(file, raw)
        return file, dict(url=f"/world/{file.name}", sha256=digest, bytes=len(raw))

    name, title = route["id"], route["title"]
    route_file, route_ref = publish("route", route)
    terrain_file, terrain_ref = publish("terrain", dict(terrain, id=name))
    manifest = dict(source_world, id=name, title=title, totalLength=total, coverage=title, knownLimitations=limits,
                    attribution=attribution, terrain=terrain_ref,
                    route=dict(route_ref, id=name, startChainage=0, endChainage=total))
    atomic_write(world / "route-manifest.json", encode(manifest))
    return manifest, route_file, terrain_file


def compile_handoff(opening, opening_sha, bridge, bridge_sha, output):
    opening, bridge, output = map(require_offline, (opening, bridge, output))
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(path) for path in (opening, bridge)), "Choose a fresh offline output")
    national = json.loads(NATIONAL.read_bytes())
    source = national["tiles"][0]
    old_dir, old_world, old_route, old_pilot, (first, (west, w)), _ = checked_input(
        opening, opening_sha, "offline-cypress-native-opening", "fixture-opening/world", 0, SEAM, national)
    _, east_world, east_route, east_pilot, (_, (east, e)), east_report = checked_input(
        bridge, bridge_sha, "offline-cypress-second-bridge-east-cap-fixture", "fixture-second-bridge-east-cap/world", START, None, national)
    end = START + east_world["totalLength"]
    require(old_pilot["candidateContentSha256"] == east_pilot["candidateContentSha256"] == national["candidateContentSha256"]
            and (west["startChainage"], west["endChainage"], east["startChainage"] + START) == (FIRST_SEAM, SEAM, SEAM)
            and SEAM + 4 * TRANSITION_HALF_M < east_report["deckMetres"][0],
            "Cypress source seams or bridge deck changed")
    meshes, audit = build_transition(west, w, east, e, old_route["origin"])
    first_tile, _ = first
    meshes.insert(0, dict(origin=first_tile["pilotMeshOrigin"], surfaces=first_tile["pilotSurfaces"]))
    title = "Horseshoe Bay through the second Cypress bridge (development)"
    route = dict(old_route, id=FIXTURE_ID, title=title, points=[*old_route["points"], *(
        dict(p, chainage=p["chainage"] + START) for p in east_route["points"] if p["chainage"] + START > SEAM)],
        sourceIds=list(dict.fromkeys([*old_route["sourceIds"], *east_route["sourceIds"]])))
    bootstrap = old_world["terrain"]
    terrain = read_checked(old_dir, Path(bootstrap["url"]).name, old_pilot["pilotTerrainSha256"], bootstrap["bytes"])
    world = output / "fixture-opening-handoff/world"
    (world / "stream-pilot").mkdir(parents=True)
    limits = ["Isolated streamed development fixture. Source-derived alignment and estimated driving surfaces.",
              "The estimated deck and roadside support require separate acceptance. The route ends at the east cap."]
    attribution = list(dict.fromkeys([*old_world["attribution"], *east_world["attribution"]]))
    manifest, route_file, terrain_file = publish_world(world, route, terrain, old_world, end, attribution, limits)
    elevated = dict(route, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in route["points"]])
    write_pilot_artifacts(national, source, checked_tile(source), world / "stream-pilot", None, sha(Path(__file__).read_bytes()),
                          manifest, elevated, route_file, terrain_file, east_pilot["pilotRoadObservationsSha256"],
                          seam_m=FIRST_SEAM, additional_seams=(SEAM,), ellipsoidal_road=True, mesh_arrays=meshes,
                          estimates=limits, height_datum="WGS84 ellipsoidal; isolated Cypress reconstruction")
    report = {**FLAGS, "kind": "offline-cypress-opening-handoff", "openingManifestSha256": opening_sha,
              "bridgeManifestSha256": bridge_sha, "canonicalIntervalMetres": [0, end], "seamsMetres": [FIRST_SEAM, SEAM],
              "terrainTransition": audit, "structuralSupportVerified": False, "continuouslyPlayableMetres": 0,
              "pilotManifestSha256": sha((world / "stream-pilot/manifest.json").read_bytes())}
    raw = encode(report)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": report["pilotManifestSha256"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("opening", "bridge", "output"):
        parser.add_argument(f"--{name}", required=True, type=Path)
    for name in ("opening", "bridge"):
        parser.add_argument(f"--{name}-sha256", required=True)
    args = parser.parse_args()
    print(encode(compile_handoff(args.opening, args.opening_sha256, args.bridge, args.bridge_sha256, args.output)).decode(), end="")
