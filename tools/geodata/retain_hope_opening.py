"""Retain the checked opening up to a canonical cap within its terminal tile."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from shapely import Polygon, get_coordinates

from audit_first_release import read_checked
from compile_calgary_bridge_fixture import SURFACE_RISE_M, transform
from compile_calgary_road_window import FLAGS
from compile_cypress_opening_handoff import checked_input, clip_terrain, publish_world
from compile_cypress_preview import point_at
from compile_cypress_terrain_join import SEAM_TOLERANCE_M, geo
from compile_hope_extension import FIXTURE_WORLD, KIND, MAX_TILES, PREFIX_KIND, route_seams
from compile_world import NATIONAL, atomic_write, pilot_source_span, pilot_source_span_entries, write_pilot_artifacts
from fit_approach_ground import height_weights, regular_triangles
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


def cap_surface_error(original, retained):
    """Bound the new terminal triangles against the old triangles at all overlap vertices."""
    faces = regular_triangles(2, 2)
    old_faces = original.reshape(-1, 3)[faces]
    new_faces = retained.reshape(-1, 3)[faces]
    old = [(p, Polygon(p[:, (0, 2)])) for p in old_faces]
    maximum = 0.
    for target in new_faces:
        shape = Polygon(target[:, (0, 2)])
        require(shape.is_valid and shape.area > 0, "Degenerate retained cap triangle")
        covered = 0.
        for source, source_shape in old:
            overlap = shape.intersection(source_shape)
            if overlap.is_empty:
                continue
            covered += overlap.area
            xy = get_coordinates(overlap)
            source_y = height_weights(source, xy) @ source[:, 1]
            target_y = height_weights(target, xy) @ target[:, 1]
            maximum = max(maximum, float(np.max(abs(target_y - source_y))))
        require(abs(shape.area - covered) <= max(1e-6, shape.area * 1e-7), "Retained cap leaves its previous surface")
    require(maximum <= SEAM_TOLERANCE_M, "Retained cap changes the previous driving surface by more than 2 mm")
    return maximum


def clip_strip(axis, layer, cap):
    """Insert a cap row on the existing two-edge strip without shifting earlier rows."""
    require(axis.ndim == 1 and len(axis) >= 2 and finite(cap) and axis[0] < cap < axis[-1] and np.all(np.diff(axis) > 0),
            "The retained cap must be inside the terminal strip")
    xyz = np.asarray(layer["positions"], dtype=float).reshape(-1, 2, 3)
    uv = np.asarray(layer["uvs"], dtype=float).reshape(-1, 2, 2)
    require(len(xyz) == len(uv) == len(axis) and np.isfinite(xyz).all() and np.isfinite(uv).all()
            and np.array_equal(layer["indices"], regular_triangles(len(axis), 2).ravel()),
            "Expected the checked two-edge strip at each route sample")
    hi = int(np.searchsorted(axis, cap))
    lo = hi - 1
    fraction = (cap - axis[lo]) / (axis[hi] - axis[lo])
    coordinates = xyz[hi] if fraction == 1 else xyz[lo] + fraction * (xyz[hi] - xyz[lo])
    texture = uv[hi] if fraction == 1 else uv[lo] + fraction * (uv[hi] - uv[lo])
    slope = (xyz[hi] - xyz[lo]) / (axis[hi] - axis[lo])
    error = 0. if fraction == 1 else cap_surface_error(xyz[lo:hi + 1], np.stack((xyz[lo], coordinates)))
    return (np.concatenate((xyz[:hi], coordinates[np.newaxis])), np.concatenate((uv[:hi], texture[np.newaxis])), slope, error)


def trim_terminal(tile, layers, route, cap):
    origin = tile["pilotMeshOrigin"]
    axis = np.asarray([p[2] for p in tile["samples"]])
    positions, uvs, road_tangent, road_error = clip_strip(axis, layers["road"], cap)
    verge, verge_uvs, verge_tangent, verge_error = clip_strip(axis, layers["shoulder"], cap)
    cap_centre = positions[-1].mean(axis=0)
    along = road_tangent.mean(axis=0)[[0, 2]]
    require(np.linalg.norm(along) > 0, "The retained cap has no horizontal direction")
    along /= np.linalg.norm(along)
    terrain = layers["terrain"]
    ground = np.asarray(terrain["positions"], dtype=float).reshape(-1, 3)
    faces = np.asarray(terrain["indices"]).reshape(-1, 3)
    cap_xz = cap_centre[[0, 2]]
    edge_xz = np.vstack((positions[-1], verge[-1]))[:, (0, 2)]
    ground_cap = float(((edge_xz - cap_xz) @ along).max())
    ground, faces, border = clip_terrain(ground, faces, cap_xz, along, ground_cap + .001, -1)
    route_axis = [p["chainage"] for p in route["points"]]
    midpoint = (tile["startChainage"] + cap) / 2
    new_origin = geo(point_at(route["points"], route_axis, midpoint))
    faces_strip = regular_triangles(len(positions), 2)

    def surface(kind, vertices, indices, texture):
        local = transform(origin, new_origin, vertices.reshape(-1, 3))
        return dict(kind=kind, positions=local.ravel().tolist(), indices=indices.ravel().tolist(), uvs=texture.ravel().tolist())

    ground_uvs = transform(origin, route["origin"], ground)[:, (0, 2)] / 600
    mesh = dict(origin=new_origin, surfaces=[surface("road", positions, faces_strip, uvs),
                                           surface("terrain", ground, faces, ground_uvs),
                                           surface("shoulder", verge, faces_strip, verge_uvs)])
    join = {"origin": origin, "roadEdge": positions[-1].tolist(), "roadTangent": road_tangent.tolist(),
            "shoulderEdge": verge[-1].tolist(), "shoulderTangent": verge_tangent.tolist(),
            "terminalSurfaceChangeMetres": {"road": road_error, "shoulder": verge_error},
            "terminalTerrainBoundaryVertices": len(border)}
    return mesh, join


def retain_prefix(opening, opening_sha, cap, output):
    opening, output = map(require_offline, (opening, output))
    require(output.parent.is_dir() and not output.exists() and not output.is_relative_to(opening),
            "Choose a fresh offline output")
    national = json.loads(NATIONAL.read_bytes())
    folder, manifest, route, pilot, tiles, report = checked_input(opening, opening_sha, KIND, FIXTURE_WORLD,
                                                                  0, None, national, tile_counts=range(3, MAX_TILES + 1))
    require(report["canonicalRouteSha256"] == pilot["candidateContentSha256"] == national["candidateContentSha256"],
            "The opening does not match the checked canonical route")
    seams = route_seams(tiles, 0, manifest["totalLength"])
    tail, edges = trim_terminal(*tiles[-1], route, cap)
    source_refs, source = pilot_source_span(national, 0, cap)
    meshes = [dict(origin=tile["pilotMeshOrigin"], surfaces=tile["pilotSurfaces"]) for tile, _ in tiles[:-1]]
    meshes.append(tail)
    identity = sha(encode([opening_sha, cap]))
    points = route["points"]
    cap_point = point_at(points, [p["chainage"] for p in points], cap)
    retained = dict(route, id=f"horseshoe-hope-prefix-{identity[:16]}", title="Retained Horseshoe Bay opening (development)",
                    points=[*(p for p in points if p["chainage"] < cap), cap_point])
    ground = manifest["terrain"]
    terrain = read_checked(folder, Path(ground["url"]).name, pilot["pilotTerrainSha256"], ground["bytes"])
    limits = ["Development fixture truncated to a canonical source station for the next measured-terrain join.",
              "The retained road ends at the new cap. Structural support and exterior continuity require separate acceptance."]
    with TemporaryDirectory(dir=output.parent, prefix=".hope-prefix-") as temporary:
        staged = Path(temporary) / "output"
        world = staged / FIXTURE_WORLD
        (world / "stream-pilot").mkdir(parents=True)
        world_manifest, route_file, terrain_file = publish_world(world, retained, terrain, manifest, cap,
                                                                manifest["attribution"], limits)
        raised = dict(retained, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in retained["points"]])
        write_pilot_artifacts(national, source_refs[0], source, world / "stream-pilot", None, sha(Path(__file__).read_bytes()),
                              world_manifest, raised, route_file, terrain_file, identity, seam_m=seams[0],
                              additional_seams=seams[1:], ellipsoidal_road=True, mesh_arrays=meshes, estimates=limits,
                              height_datum="WGS84 ellipsoidal; isolated retained Hope opening", source_span=pilot_source_span_entries(source_refs))
        result = {**FLAGS, "kind": PREFIX_KIND, "openingManifestSha256": opening_sha,
                  "canonicalRouteSha256": national["candidateContentSha256"], "canonicalIntervalMetres": [0, cap],
                  "seamsMetres": seams, "canonicalCapPoint": cap_point, "joinEdges": edges,
                  "structuralSupportVerified": False, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
                  "pilotManifestSha256": sha((world / "stream-pilot/manifest.json").read_bytes())}
        raw = encode(result)
        atomic_write(staged / "manifest.json", raw)
        staged.rename(output)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": result["pilotManifestSha256"], "datasetId": retained["id"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--opening", required=True, type=Path)
    parser.add_argument("--opening-sha256", required=True)
    parser.add_argument("--cap", required=True, type=float)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    print(encode(retain_prefix(args.opening, args.opening_sha256, args.cap, args.output)).decode(), end="")
