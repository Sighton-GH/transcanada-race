"""Rebuild an isolated Cypress join from the existing preview and native bridge inputs."""

import argparse
import json
from pathlib import Path, PurePosixPath
import subprocess

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree

from audit_cypress_surface_overlap import local_frame, pilot_tile
from audit_first_release import read_checked
from compile_calgary_bridge_fixture import BRIDGE_ID, SURFACE_RISE_M, native_ground_grid, surface, transform
from compile_calgary_road_window import FLAGS
from compile_cypress_preview import EAST_PREVIEW_END_M, blend_offset, point_at
from compile_world import NATIONAL, atomic_write, checked_tile, horizontal_gap_metres, write_pilot_artifacts
from fit_approach_ground import GROUND_MARGIN_M, height_weights, reconcile_ground, refine_grid, regular_triangles
from package_refined_overlays import ROOT, encode, require, sha
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256, VerticalTransform


START_M, BROWSER_START_M = 9584, 10128
SUPPORT_M = 24
BLEND_START_M, BLEND_END_M = 9984, 10176
SEAM_M, END_M = int(EAST_PREVIEW_END_M), 10960
VERGE_M, VERGE_DROP_M = .75, .15
SEAM_TOLERANCE_M = .002
GEO_KEYS = ("lat", "lon", "height")


def geo(point):
    return {key: point[key] for key in GEO_KEYS}


def legacy_heights(lon, lat, heights, vertical):
    # The old exporter already applied the 2D datum operation. Undo it before
    # querying the NAD83 geoid, without moving the packaged WGS84 centreline.
    legacy_crs = Transformer.from_crs(4617, 4326, always_xy=True)
    x, y = legacy_crs.transform(lon, lat, direction=TransformDirection.INVERSE, errcheck=True)
    _, _, ellipsoidal = vertical.convert(x, y, heights)
    return ellipsoidal


def legacy_layer(layer, origin, target, vertical):
    positions = np.array(layer["positions"]).reshape(-1, 3)
    indices = np.asarray(layer["indices"]).reshape(-1, 3)
    require(np.isfinite(positions).all() and indices.size and indices.dtype.kind in "iu"
            and indices.min() >= 0 and indices.max() < len(positions), "Invalid legacy terrain triangles")
    x, y, z = local_frame(origin).transform(*positions[:, (0, 2, 1)].T,
                                          direction=TransformDirection.INVERSE, errcheck=True)
    lon, lat, h = Transformer.from_crs(4978, 4979, always_xy=True).transform(x, y, z, errcheck=True)
    corrected = legacy_heights(lon, lat, h, vertical)
    ecef = Transformer.from_crs(4979, 4978, always_xy=True).transform(lon, lat, corrected, errcheck=True)
    return np.array(local_frame(target).transform(*ecef, errcheck=True)).T[:, (0, 2, 1)][indices]


def synthesize_route(legacy, native, vertical, start):
    xyh = np.array([[p["lon"], p["lat"], p["height"]] for p in legacy["points"]])
    heights = legacy_heights(*xyh.T, vertical)
    old = [{**p, "height": float(h)} for p, h in zip(legacy["points"], heights, strict=True)]
    axis = [p["chainage"] for p in old]
    new = [{**p, "chainage": p["chainage"] + BLEND_START_M} for p in native["points"]]
    require(old[-1]["chainage"] == SEAM_M and new[0]["chainage"] == BLEND_START_M
            and new[-1]["chainage"] == END_M, "Unexpected preview and native route bounds")
    west = point_at(old, axis, BLEND_START_M)
    east = new[0]
    gap_m = horizontal_gap_metres((west["lon"], west["lat"]), (east["lon"], east["lat"]))
    i = int(np.searchsorted(axis, BLEND_START_M, side="left"))

    def grade(a, b):
        return (b["height"] - a["height"]) / (b["chainage"] - a["chainage"])

    offset = west["height"] - east["height"]
    slope = grade(old[i - 1], old[i]) - grade(east, new[1])
    require(gap_m <= .02 and abs(west["width"] - east["width"]) <= .001 and abs(offset) <= .25
            and abs(slope) <= .025, "Upstream pavement profiles no longer support this join")
    points = [*old[:i], *[{**p, "height": p["height"] + blend_offset(
        p["chainage"] - BLEND_START_M, offset, slope)} for p in new]]
    axis = [p["chainage"] for p in points]
    support = start - SUPPORT_M
    require(old[0]["chainage"] <= support and start < SEAM_M, "Invalid join support range")
    stations = sorted({support, start, BLEND_END_M, SEAM_M, *(s for s in axis if support < s <= END_M)})
    rows = [dict(point_at(points, axis, s), chainage=s - start) for s in stations]
    require(max(abs(grade(a, b)) for a, b in zip(rows, rows[1:])) <= .15, "Joined road is too steep")
    i = next(i for i, p in enumerate(rows) if p["chainage"] == 0)
    name = f"cypress-terrain-join-{start}-fixture-v1"
    route = dict(schemaVersion=1, id=name, title="Cypress Bowl to the east bridge - terrain join fixture",
                 origin=geo(rows[i]), fullRouteComplete=False, meshVertexJoinsFromM=0,
                 elevationStatus="Datum-converted Cypress preview and LiDAR-guided bridge approach, not surveyed",
                 sourceIds=list(dict.fromkeys([*legacy["sourceIds"], *native["sourceIds"]])),
                 points=rows[i:], startApproach=rows[:i + 1])
    return route, dict(horizontalGapMetres=gap_m, verticalCorrectionMetres=offset, gradeCorrection=slope)


def crop_grid(grid, strip):
    rows = []
    for p in strip:
        flat = np.argmin(np.sum((grid[:, :, (0, 2)] - p[[0, 2]]) ** 2, axis=2))
        rows.append(np.unravel_index(flat, grid.shape[:2]))
    start = np.maximum(np.min(rows, axis=0) - 4, 0)
    stop = np.minimum(np.max(rows, axis=0) + 5, grid.shape[:2])
    return grid[start[0]:stop[0], start[1]:stop[1]]


def blend_ground(vertices, prior, axis_start, axis_end, protected):
    # Use one lattice and move only its heights. The two terrain sources never
    # submit overlapping triangles, and the native east keeps its cell diagonal.
    xz = vertices[:, (0, 2)]
    span = axis_end - axis_start
    length_squared = span @ span
    require(length_squared > 0, "Terrain blend requires a nonzero longitudinal span")
    t = np.clip((xz - axis_start) @ span / length_squared, 0, 1)
    selected = np.flatnonzero(t < 1)
    require(len(selected) and not np.any(t[protected] < 1), "Terrain blend would reach the mapped deck")
    bounds = xz[selected]
    old_xz = prior[:, :, (0, 2)]
    near = ((old_xz.min(axis=1) <= bounds.max(axis=0)).all(axis=1)
            & (old_xz.max(axis=1) >= bounds.min(axis=0)).all(axis=1))
    tris = prior[near]
    lookup = STRtree([Polygon(p) for p in old_xz[near]])
    out = vertices.copy()
    for j in selected:
        point = xz[j:j + 1]
        hits = lookup.query(Point(point[0]), predicate="intersects")
        require(len(hits), "Existing terrain does not cover the transition lattice")
        y = max(float((height_weights(tris[i], point) @ tris[i, :, 1])[0]) for i in hits)
        w = t[j] * t[j] * (3 - 2 * t[j])
        out[j, 1] = y * (1 - w) + out[j, 1] * w
    return out, len(selected), float(np.abs(out[:, 1] - vertices[:, 1]).max())


def terrain_boundary(faces):
    directed = np.vstack((faces[:, (0, 1)], faces[:, (1, 2)], faces[:, (2, 0)]))
    edges = np.sort(directed, axis=1)
    unique, counts = np.unique(edges, axis=0, return_counts=True)
    require(np.all(counts <= 2), "Nonmanifold terrain boundary")
    boundary = {tuple(row) for row in unique[counts == 1]}
    return {tuple(row) for row in directed if tuple(sorted(row)) in boundary}


def split_geometry(route, road, terrain, faces, verge, split):
    stations = np.array([p["chainage"] for p in road["samples"]])
    rows = np.flatnonzero(stations == split)
    require(len(rows) == 1 and 0 < rows[0] < len(stations) - 1, "Tile split must be a real road station")
    row = int(rows[0])
    pavement = np.array(road["positions"]).reshape(-1, 2, 3)
    caps = pavement.mean(axis=1)[:, (0, 2)]
    along = caps[row + 1] - caps[row - 1]
    after = (terrain[faces].mean(axis=1)[:, (0, 2)] - caps[row]) @ along >= 0
    west, east = faces[~after], faces[after]
    require(len(west) and len(east), "Terrain split produced an empty tile")
    left, right = terrain_boundary(west), terrain_boundary(east)
    shared = left & {(b, a) for a, b in right}
    seam_ids = np.unique(list(shared))
    require(len(shared) and not left & right and np.array_equal(seam_ids, np.intersect1d(west, east)),
            "Terrain tiles do not share referenced boundary edges")
    axis = [p["chainage"] for p in route["points"]]
    strips = dict(road=pavement.reshape(-1, 3), shoulder=verge)
    base_origin = route["origin"]
    tiles = []
    seam_xyz = {kind: [] for kind in ("road", "shoulder", "terrain")}
    for i, (a, b, ground) in enumerate(((0, row, west), (row, len(stations) - 1, east))):
        origin = geo(point_at(route["points"], axis, (max(0., stations[a]) + stations[b]) / 2))

        def layer(kind, xyz, ids, uv, cap):
            local = transform(base_origin, origin, xyz)
            seam_xyz[kind].append(transform(origin, base_origin, local[cap]))
            return dict(kind=kind, positions=local.ravel().tolist(), indices=ids.ravel().tolist(), uvs=uv.ravel().tolist())

        first, end = 2 * a, 2 * (b + 1)
        selection = slice(first, end)
        indices = np.asarray(road["indices"][a * 6:b * 6]) - first
        cap = slice(-2, None) if i == 0 else slice(0, 2)
        ids, remap = np.unique(ground.ravel(), return_inverse=True)
        layers = [
            layer("road", strips["road"][selection], indices, np.asarray(road["uvs"]).reshape(-1, 2)[selection], cap),
            layer("terrain", terrain[ids], remap, terrain[ids][:, (0, 2)] / 600, np.searchsorted(ids, seam_ids)),
            layer("shoulder", strips["shoulder"][selection], indices, strips["shoulder"][selection][:, (0, 2)], cap),
        ]
        tiles.append(dict(origin=origin, surfaces=layers))
    gaps = {kind: float(np.linalg.norm(a - b, axis=1).max()) for kind, (a, b) in seam_xyz.items()}
    float_gaps = {kind: float(np.linalg.norm(a.astype(np.float32) - b.astype(np.float32), axis=1).max())
                  for kind, (a, b) in seam_xyz.items()}
    require(all(g <= SEAM_TOLERANCE_M for g in (*gaps.values(), *float_gaps.values())), "Exported mesh seam exceeds 2 mm")
    return tiles, dict(maximumSeamGapMetres=gaps, maximumFloat32SeamGapMetres=float_gaps,
                       sharedTerrainEdges=len(shared), terrainTriangles=len(faces))


def bridge_meshes(route, legacy_ground, patches, bridge, start):
    road = json.loads(subprocess.check_output(
        ["node", str(Path(__file__).with_name("compile_preview_mesh.mjs")), "--road-geometry"],
        input=encode(route), cwd=ROOT))
    stations = np.array([p["chainage"] + start for p in road["samples"]])
    pavement = np.array(road["positions"]).reshape(-1, 2, 3)
    strip = np.asarray(road["indices"]).reshape(-1, 3)
    require(len(pavement) == len(stations) and np.isfinite(pavement).all()
            and np.array_equal(strip, regular_triangles(len(stations), 2)), "Unexpected joined road strip topology")
    side = pavement[:, 1] - pavement[:, 0]
    side[:, 1] = 0
    side /= np.linalg.norm(side, axis=1)[:, None]
    verge = pavement.copy()
    verge[:, 0] -= VERGE_M * side
    verge[:, 1] += VERGE_M * side
    verge[:, :, 1] -= VERGE_DROP_M
    verge = verge.reshape(-1, 3)
    grid, native_gap = native_ground_grid(patches, route["origin"])
    grid = crop_grid(grid, verge)
    terrain, faces = refine_grid(grid, 2)
    cols = grid.shape[1] * 2 - 1
    lattice = np.arange(len(terrain)).reshape(-1, cols)
    boundary = np.r_[lattice[0], lattice[-1], lattice[1:-1, 0], lattice[1:-1, -1]]
    require(all(bound in stations for bound in bridge), "Mapped deck boundaries must be real road stations")
    protected_faces = np.repeat((stations[:-1] >= bridge[0]) & (stations[:-1] < bridge[1]), 2)
    tree = STRtree([Polygon(t[:, (0, 2)]) for t in terrain[faces]])
    ids = set()
    for layer in (verge, pavement.reshape(-1, 3)):
        for triangle in layer[strip[protected_faces]]:
            hits = tree.query(Polygon(triangle[:, (0, 2)]), predicate="intersects")
            ids.update(faces[hits].ravel())
    require(ids, "Native terrain does not reach the mapped deck")
    centre = pavement.mean(axis=1)
    axis = [np.interp([BLEND_START_M, BLEND_END_M], stations, centre[:, n]) for n in (0, 2)]
    mixed, changed, blend_delta = blend_ground(terrain, legacy_ground, *np.array(axis).T, sorted(ids))
    repaired, cuts = reconcile_ground(mixed, faces, [
        (pavement.reshape(-1, 3), strip, protected_faces), (verge, strip, protected_faces),
    ], fixed_vertices=boundary)
    require(np.array_equal(repaired[sorted(ids)], terrain[sorted(ids)]), "Terrain changed beneath the mapped deck")
    tiles, audit = split_geometry(route, road, repaired, faces, verge, SEAM_M - start)
    cuts["preCutMaximumTerrainMinusSurfaceMetres"] = cuts.pop("nativeMaximumTerrainMinusSurfaceMetres")
    return tiles, grid, {**cuts, **audit, "verticesUsingLegacyTerrain": changed,
                         "maximumLegacyBlendDeltaMetres": blend_delta,
                         "maximumNativePatchSeamGapMetres": native_gap}


def route_input(world, pilot):
    manifest = json.loads((world / "route-manifest.json").read_bytes())
    desc = manifest["route"]
    route = read_checked(world, PurePosixPath(desc["url"]).name, pilot["pilotRouteSha256"], desc["bytes"])
    require(desc["sha256"] == pilot["pilotRouteSha256"] and manifest["terrain"]["sha256"] == pilot["pilotTerrainSha256"]
            and manifest["fullRouteComplete"] is route["fullRouteComplete"] is False
            and manifest["totalLength"] == pilot["canonicalLengthMetres"] == route["points"][-1]["chainage"],
            "Input preview route does not match the checked pilot")
    return manifest, route


def compile_join(preview, preview_sha, approach, approach_sha, build, geoid, output, *, start=START_M):
    preview, approach, build, geoid, output = map(require_offline, (preview, approach, build, geoid, output))
    require(not output.exists() and output.parent.is_dir()
            and all(not output.is_relative_to(path) for path in (preview, approach, build))
            and start in (START_M, BROWSER_START_M), "Choose a fresh offline output and a supported fixture start")
    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Supply the pinned local CGG2013a grid")
    projection = VerticalTransform(geoid)
    west_world = preview / "preview/world"
    east_world = approach / "fixture-bridge/world"
    west = read_checked(west_world / "stream-pilot", "manifest.json", preview_sha)
    bound = read_checked(approach, "manifest.json", approach_sha)
    require(bound["kind"] == "offline-calgary-cypress-bridge-browser-fixture"
            and all(bound[k] == v for k, v in FLAGS.items())
            and bound["canonicalIntervalMetres"] == [BLEND_START_M, END_M], "Wrong native bridge input")
    east = read_checked(east_world / "stream-pilot", "manifest.json", bound["pilotManifestSha256"])
    national = json.loads(NATIONAL.read_bytes())
    descriptor = national["tiles"][0]
    for manifest, offset in ((west, 0), (east, BLEND_START_M)):
        require(manifest["kind"] == "development-national-world-manifest"
                and manifest["productionReady"] is manifest["fullRouteComplete"] is manifest["publicRuntimeManifest"] is False
                and len(manifest["tiles"]) == 2 and manifest.get("nationalChainageOffsetMetres", 0) == offset
                and manifest["candidateContentSha256"] == national["candidateContentSha256"]
                and manifest["pilotOttawaSourceTileSha256"] == descriptor["contentSha256"], "Invalid pilot input")
    west_manifest, west_route = route_input(west_world, west)
    east_manifest, east_route = route_input(east_world, east)
    tile, layers = pilot_tile(west_world / "stream-pilot", west, west["tiles"][-1])
    require(tile["startChainage"] <= start - SUPPORT_M < BLEND_END_M
            and tile["heightDatum"].startswith("CGVD2013 reconstruction profile"), "Wrong legacy terrain input")
    route, grade = synthesize_route(west_route, east_route, projection, start)
    bridge = bound["bridgeMetres"]
    source = checked_tile(descriptor)
    mapped, = (s for s in source["sourceSections"] if s["sourceId"] == BRIDGE_ID)
    require(bridge == [mapped["startChainage"], mapped["endChainage"]], "Bridge boundaries changed")
    prior = legacy_layer(layers["terrain"], tile["pilotMeshOrigin"], route["origin"], projection)
    references = bound["nativeTerrainPatches"]
    patches = [surface(build / "first-release/terrain", ref, "ground", "offline-mrdem-ground-patch")
               for ref in references]
    require(all(all(p[k] == r[k] for k in ("row", "column", "pixelWindowSha256"))
                for p, r in zip(patches, references, strict=True)), "Native terrain patch metadata mismatch")
    tiles, grid, audit = bridge_meshes(route, prior, patches, bridge, start)
    world = output / "fixture-join/world"
    (world / "stream-pilot").mkdir(parents=True)

    def package(prefix, data):
        raw = encode(data)
        digest = sha(raw)
        path = world / f"{prefix}-{digest[:16]}.json"
        atomic_write(path, raw)
        return path, dict(url=f"/world/{path.name}", sha256=digest, bytes=len(raw))

    route_path, route_desc = package("route", route)
    origin = route["origin"]
    water = float(legacy_heights(origin["lon"], origin["lat"], 0., projection)) - origin["height"]
    terrain_path, terrain_desc = package("terrain", dict(
        schemaVersion=1, id=route["id"], sourceId="nrcan-mrdem-30-dtm", origin=origin,
        nativeResolutionMetres=30, renderGridSpacingMetres=[30, 30], heightDatum="WGS84 ellipsoidal",
        rows=grid.shape[0], columns=grid.shape[1], positions=grid.ravel().tolist(), waterLevelLocal=water))
    limits = [
        f"Isolated test window; local zero is canonical chainage {start} m.",
        "Resampled legacy terrain fades to a subdivided native MRDEM surface; no claim of surveyed accuracy.",
        "Pavement widths, verge, grade and bridge deck are estimates. No connection to the default route.",
    ]
    title, name = route["title"], route["id"]
    manifest = dict(schemaVersion=1, id=name, title=title, fullRouteComplete=False, totalLength=END_M - start,
                    coverage=title, attribution=list(dict.fromkeys([*west_manifest["attribution"], *east_manifest["attribution"]])),
                    knownLimitations=limits, terrain=terrain_desc,
                    route=dict(**route_desc, id=name, startChainage=0, endChainage=END_M - start))
    atomic_write(world / "route-manifest.json", encode(manifest))
    refs = {**route, "points": [{**p, "height": p["height"] + SURFACE_RISE_M} for p in route["points"]]}
    compiler_inputs = ("tools/geodata/compile_cypress_terrain_join.py", "tools/geodata/fit_approach_ground.py",
                       "tools/geodata/compile_calgary_bridge_fixture.py", "tools/geodata/compile_cypress_preview.py",
                       "tools/geodata/compile_preview_mesh.mjs", "tools/geodata/vertical.py",
                       "tools/geodata/compile_world.py", "tools/geodata/requirements.txt",
                       "src/world/geodesy.ts", "src/world/route.ts", "src/world/road-surface.ts", "package-lock.json")
    compiler = sha(encode({path: sha((ROOT / path).read_bytes()) for path in compiler_inputs}))
    write_pilot_artifacts(national, descriptor, source, world / "stream-pilot",
                          None, compiler, manifest, refs, route_path, terrain_path, east["pilotRoadObservationsSha256"],
                          seam_m=SEAM_M - start, chainage_offset=start, mesh_arrays=tiles,
                          ellipsoidal_road=True, estimates=limits, height_datum="WGS84 ellipsoidal; isolated reconstruction")
    result = {**FLAGS, "kind": "offline-cypress-native-terrain-join", "canonicalIntervalMetres": [start, END_M],
              "canonicalSeamMetres": SEAM_M, "roadProfileJoinMetres": BLEND_START_M,
              "terrainBlendCentrelineIntervalMetres": [BLEND_START_M, BLEND_END_M], "bridgeMetres": bridge,
              "previewPilotSha256": preview_sha, "approachFixtureSha256": approach_sha, "compilerSha256": compiler,
              "candidateContentSha256": national["candidateContentSha256"],
              "ottawaSourceTileContentSha256": descriptor["contentSha256"],
              "nativeTerrainPatches": references, "verticalTransformation": projection.provenance(),
              "gradeBinding": grade, "reconstruction": audit, "requiredSeparationMetres": GROUND_MARGIN_M,
              "pilotManifestSha256": sha((world / "stream-pilot/manifest.json").read_bytes()),
              "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
    raw = encode(result)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "reconstruction": audit}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("preview", "approach", "calgary-build", "geoid", "output"):
        parser.add_argument(f"--{arg}", type=Path, required=True)
    parser.add_argument("--preview-pilot-sha256", required=True)
    parser.add_argument("--approach-sha256", required=True)
    parser.add_argument("--start-m", type=int, default=START_M)
    args = parser.parse_args()
    print(json.dumps(compile_join(args.preview, args.preview_pilot_sha256, args.approach,
                                  args.approach_sha256, args.calgary_build, args.geoid,
                                  args.output, start=args.start_m)))
