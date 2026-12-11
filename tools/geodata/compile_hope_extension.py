"""Join two adjacent, source-bound Hope development pilot packages."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from shapely import STRtree, points

from audit_first_release import read_checked
from compile_calgary_bridge_fixture import SURFACE_RISE_M
from compile_calgary_road_window import FLAGS
from compile_cypress_opening_handoff import TRANSITION_HALF_M, build_transition, checked_input, in_frame, publish_world
from compile_cypress_preview import point_at
from compile_cypress_terrain_join import SEAM_TOLERANCE_M, geo, terrain_boundary
from compile_world import NATIONAL, atomic_write, pilot_source_span, pilot_source_span_entries, write_pilot_artifacts
from fit_approach_ground import MAX_FRAME_ROUNDOFF_M
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


KIND = "offline-hope-opening-extension"
PREFIX_KIND = "offline-hope-opening-prefix"
FIXTURE_WORLD = "fixture-hope-opening/world"
# Matches the national descriptor validator. Serialized pilot manifests also have a 64 KiB limit.
MAX_TILES = 4096
SOURCE_PILOT_FOLDERS = {"offline-calgary-exposed-development-pilot": "fixture-calgary-exposed/world",
                        "offline-hope-bridge-development-pilot": "fixture-hope-bridge/world"}
JOINABLE_FOLDERS = {KIND: FIXTURE_WORLD, **SOURCE_PILOT_FOLDERS}


def route_seams(tiles, offset, stop):
    end = offset
    seams = []
    for tile, _ in tiles:
        start = tile["startChainage"] + offset
        require(start == end < tile["endChainage"] + offset, "Pilot tiles leave a coverage gap or overlap")
        seams.append(start)
        end = tile["endChainage"] + offset
    require(end == stop, "Pilot tiles do not reach the declared route cap")
    return seams[1:]


def join_terrain_meshes(west, left_faces, east, right_faces):
    """Weld two partitions of the same checked terrain using opposite shared edges."""
    left_edge, right_edge = terrain_boundary(left_faces), terrain_boundary(right_faces)
    left_ids, right_ids = np.unique(list(left_edge)), np.unique(list(right_edge))
    left_pts, right_pts = (points(vertices[ids][:, (0, 2)]) for vertices, ids in ((west, left_ids), (east, right_ids)))
    i, j = STRtree(left_pts).query(right_pts, predicate="dwithin", distance=SEAM_TOLERANCE_M)
    i, j = right_ids[i], left_ids[j]
    close = np.linalg.norm(east[i] - west[j], axis=1) <= SEAM_TOLERANCE_M
    i, j = i[close], j[close]
    require(len(i) == len(np.unique(i)) == len(np.unique(j)), "Ambiguous terrain boundary vertices")
    mapped = dict(zip(i, j, strict=True))
    shared = [(a, b) for a, b in right_edge if a in mapped and b in mapped and (mapped[b], mapped[a]) in left_edge]
    require(shared and set(mapped) == {v for edge in shared for v in edge}, "Expected matching terrain boundary edges")
    fresh = np.ones(len(east), dtype=bool)
    fresh[i] = False
    remap = np.empty(len(east), dtype=int)
    remap[i] = j
    remap[fresh] = len(west) + np.arange(np.count_nonzero(fresh))
    faces = np.vstack((left_faces, remap[right_faces]))
    boundary = terrain_boundary(faces)
    require(all((mapped[a], mapped[b]) not in boundary and (mapped[b], mapped[a]) not in boundary for a, b in shared),
            "A welded terrain edge remains open")
    return np.vstack((west, east[fresh])), faces, len(shared)


def coalesce_tiles(tiles, route):
    (west, w), (east, e) = tiles
    start, end = west["startChainage"], east["endChainage"]
    axis = [p["chainage"] for p in route["points"]]
    origin = geo(point_at(route["points"], axis, (start + end) / 2))
    layers = {}
    for kind in ("road", "terrain", "shoulder"):
        a, left_faces = in_frame(west, w[kind], origin)
        b, right_faces = in_frame(east, e[kind], origin)
        if kind == "terrain":
            xyz, faces, shared = join_terrain_meshes(a, left_faces, b, right_faces)
            uvs = xyz[:, (0, 2)] / 600
        else:
            require(np.linalg.norm(a[-2:] - b[:2], axis=1).max() <= SEAM_TOLERANCE_M,
                    f"The coalesced {kind} caps do not meet")
            xyz = np.vstack((a, b[2:]))
            faces = np.vstack((left_faces, len(a) - 2 + right_faces))
            uvs = [*w[kind]["uvs"], *e[kind]["uvs"][4:]]
        layers[kind] = dict(kind=kind, positions=xyz.ravel().tolist(), indices=faces.ravel().tolist(), uvs=np.ravel(uvs).tolist())
    return [(dict(startChainage=start, endChainage=end, pilotMeshOrigin=origin,
                  pilotSurfaces=list(layers.values())), layers)], shared


def compile_extension(opening, opening_sha, adjoining, adjoining_sha, output, *, coalesce_adjoining=False,
                      coalesce_opening=False, transition_half_width_m=TRANSITION_HALF_M):
    opening, adjoining, output = map(require_offline, (opening, adjoining, output))
    require(output.parent.is_dir() and not output.exists()
            and not any(output.is_relative_to(path) for path in (opening, adjoining)), "Choose a fresh offline output")
    national = json.loads(NATIONAL.read_bytes())
    opening_report = read_checked(opening, "manifest.json", opening_sha)
    opening_kind = opening_report["kind"]
    opening_folders = {"offline-cypress-opening-handoff": "fixture-opening-handoff/world",
                       PREFIX_KIND: FIXTURE_WORLD, **JOINABLE_FOLDERS}
    require(opening_kind in opening_folders, "Expected a checked Hope opening, bridge or exposed-road pilot")
    require(not coalesce_opening or opening_kind in SOURCE_PILOT_FOLDERS, "Opening coalescing requires a two-tile source pilot")
    start, seam = opening_report["canonicalIntervalMetres"]
    require(finite(start) and finite(seam) and 0 <= start < seam
            and (start == 0 or opening_kind in JOINABLE_FOLDERS), "Invalid canonical start of Hope join")
    old_dir, old_world, old_route, old_pilot, old_tiles, _ = checked_input(
        opening, opening_sha, opening_kind, opening_folders[opening_kind], start, seam, national,
        tile_counts=(2,) if coalesce_opening else range(2 if opening_kind in SOURCE_PILOT_FOLDERS else 3, MAX_TILES))
    require(old_world["totalLength"] == seam - start
            and old_route.get("nationalChainageOffsetMetres", start) == start, "The west pilot uses a different route interval")
    adjoining_kind = read_checked(adjoining, "manifest.json", adjoining_sha)["kind"]
    require(adjoining_kind in JOINABLE_FOLDERS, "Expected a checked exposed-road, bridge or joined Hope pilot")
    available = MAX_TILES - len(old_tiles) + int(coalesce_opening)
    _, east_world, east_route, east_pilot, east_tiles, east_report = checked_input(
        adjoining, adjoining_sha, adjoining_kind, JOINABLE_FOLDERS[adjoining_kind], seam, None, national,
        tile_counts=(2,) if coalesce_adjoining else range(2, available + 1))
    require(old_pilot["candidateContentSha256"] == east_pilot["candidateContentSha256"]
            == east_report["canonicalRouteSha256"] == national["candidateContentSha256"],
            "The Hope packages disagree on the canonical alignment")
    end = east_report["canonicalIntervalMetres"][1]
    require(east_world["totalLength"] == end - seam and east_route.get("nationalChainageOffsetMetres", seam) == seam,
            "The east pilot uses a different route interval")
    source_refs, source = pilot_source_span(national, start, end)
    native_seams = route_seams(east_tiles, seam, end)
    joined_window = {}
    if coalesce_opening:
        native_west_seam, = route_seams(old_tiles, start, seam)
        old_tiles, shared = coalesce_tiles(old_tiles, old_route)
        joined_window.update(coalescedOpeningSeamMetres=native_west_seam, coalescedOpeningTerrainEdges=shared)
    if coalesce_adjoining:
        east_tiles, shared = coalesce_tiles(east_tiles, east_route)
        joined_window.update(coalescedSeamMetres=native_seams[0], coalescedTerrainEdges=shared)
    require(len(old_tiles) + len(east_tiles) >= 3, "The joined handoff needs at least three tiles")
    seams = [*route_seams(old_tiles, start, seam), seam, *route_seams(east_tiles, seam, end)]
    local_seams = [station - start for station in seams]
    west, w = old_tiles[-1]
    east, e = east_tiles[0]
    joined, audit = build_transition(west, w, east, e, old_route["origin"], fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M,
                                     half_width_m=transition_half_width_m)
    meshes = [dict(origin=t["pilotMeshOrigin"], surfaces=t["pilotSurfaces"]) for t, _ in old_tiles[:-1]]
    meshes.extend(joined)
    meshes.extend(dict(origin=t["pilotMeshOrigin"], surfaces=t["pilotSurfaces"]) for t, _ in east_tiles[1:])
    inputs = [opening_sha, adjoining_sha, coalesce_adjoining]
    if transition_half_width_m != TRANSITION_HALF_M:
        inputs.append(transition_half_width_m)
    if coalesce_opening:
        inputs.append("coalesce-opening")
    identity = sha(encode(inputs))
    label = "hope-corridor" if start else "horseshoe-hope"
    title = "Joined Hope corridor (development)" if start else "Horseshoe Bay to Hope route extension (development)"
    route = dict(old_route, id=f"{label}-development-{identity[:16]}", title=title,
                 points=[*old_route["points"], *(dict(p, chainage=p["chainage"] + (seam - start)) for p in east_route["points"][1:])],
                 sourceIds=list(dict.fromkeys([*old_route["sourceIds"], *east_route["sourceIds"]])))
    if start:
        route["nationalChainageOffsetMetres"] = start
    bootstrap = old_world["terrain"]
    terrain = read_checked(old_dir, Path(bootstrap["url"]).name, old_pilot["pilotTerrainSha256"], bootstrap["bytes"])
    limits = ["Isolated streamed development fixture. Source-derived alignment and estimated driving surfaces.",
              "Roadbed and structure support require separate acceptance. The route ends at the last checked window."]
    attribution = list(dict.fromkeys([*old_world["attribution"], *east_world["attribution"]]))
    with TemporaryDirectory(dir=output.parent, prefix=".hope-extension-") as temporary:
        staged = Path(temporary) / "output"
        world = staged / FIXTURE_WORLD
        (world / "stream-pilot").mkdir(parents=True)
        manifest, route_file, terrain_file = publish_world(world, route, terrain, old_world, end - start, attribution, limits)
        raised = dict(route, points=[dict(p, height=p["height"] + SURFACE_RISE_M) for p in route["points"]])
        write_pilot_artifacts(national, source_refs[0], source, world / "stream-pilot", None, sha(Path(__file__).read_bytes()),
                              manifest, raised, route_file, terrain_file, identity, seam_m=local_seams[0], additional_seams=local_seams[1:],
                              chainage_offset=start,
                              ellipsoidal_road=True, mesh_arrays=meshes, estimates=limits, source_span=pilot_source_span_entries(source_refs),
                              height_datum="WGS84 ellipsoidal; isolated Hope route reconstruction")
        report = {**FLAGS, **joined_window, "kind": KIND, "openingManifestSha256": opening_sha, "adjoiningManifestSha256": adjoining_sha,
                  "canonicalRouteSha256": national["candidateContentSha256"], "canonicalIntervalMetres": [start, end],
                  "seamsMetres": seams, "terrainTransition": audit, "structuralSupportVerified": False,
                  "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
                  "pilotManifestSha256": sha((world / "stream-pilot/manifest.json").read_bytes())}
        raw = encode(report)
        atomic_write(staged / "manifest.json", raw)
        staged.rename(output)
    return {"manifestSha256": sha(raw), "pilotManifestSha256": report["pilotManifestSha256"], "datasetId": route["id"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("opening", "adjoining", "output"):
        parser.add_argument(f"--{name}", required=True, type=Path)
    for name in ("opening", "adjoining"):
        parser.add_argument(f"--{name}-sha256", required=True)
    parser.add_argument("--coalesce-adjoining", action="store_true", help="Weld the two adjoining source tiles into one resident tile")
    parser.add_argument("--coalesce-opening", action="store_true", help="Weld the two west source tiles into one resident tile")
    parser.add_argument("--transition-half-width-m", type=float, default=TRANSITION_HALF_M)
    args = parser.parse_args()
    print(encode(compile_extension(args.opening, args.opening_sha256, args.adjoining, args.adjoining_sha256,
                                   args.output, coalesce_adjoining=args.coalesce_adjoining,
                                   coalesce_opening=args.coalesce_opening,
                                   transition_half_width_m=args.transition_half_width_m)).decode(), end="")
