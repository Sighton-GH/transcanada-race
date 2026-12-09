"""Measure pavement, verge and terrain disagreement in two Cypress previews."""

import argparse
from pathlib import Path
import sys

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_cypress_bridge_join import edge_in_ecef, gap_report, strip_edge_at
from audit_first_release import read_checked
from compile_calgary_road_window import FLAGS
from package_refined_overlays import encode, finite, require
from sample_copc_road_window import require_offline


def pilot_tile(folder, manifest, desc):
    name = f"tile-{desc['sha256']}.bin"
    require(desc["path"] == f"world/stream-pilot/{name}", "Unexpected pilot tile address")
    tile = read_checked(folder, name, desc["sha256"], desc["bytes"], compressed=True)
    require(tile["schemaVersion"] == 1 and tile["kind"] == "development-national-world-tile"
            and tile["pilotMeshSchema"] == manifest["pilotMeshSchema"] == 2
            and tile["productionReady"] is tile["collisionReady"] is tile["roadSurfaceReady"] is False
            and tile["candidateContentSha256"] == manifest["candidateContentSha256"]
            and (tile["id"], tile["startChainage"], tile["endChainage"])
            == (desc["id"], desc["startChainage"], desc["endChainage"]), "Unexpected pilot tile data")
    layers = {layer["kind"]: layer for layer in tile["pilotSurfaces"]}
    require(len(tile["pilotSurfaces"]) == 3 and layers.keys() == {"road", "shoulder", "terrain"},
            "Expected exactly one surface of each kind")
    return tile, layers


def local_frame(origin):
    lat, lon, height = (origin[k] for k in ("lat", "lon", "height"))
    require(all(map(finite, (lat, lon, height))) and abs(lat) <= 90 and abs(lon) <= 180,
            "Invalid mesh coordinate frame")
    return Transformer.from_pipeline(
        f"+proj=topocentric +ellps=WGS84 +lat_0={lat} +lon_0={lon} +h_0={height}")


def terrain_triangles(layer, origin, target, height_offset):
    vertices = np.asarray(layer["positions"], dtype=float).reshape(-1, 3)
    ids = np.asarray(layer["indices"]).reshape(-1, 3)
    require(np.isfinite(vertices).all() and ids.size and ids.dtype.kind in "iu"
            and ids.min() >= 0 and ids.max() < len(vertices), "Invalid terrain surface")
    xyz = local_frame(origin).transform(*vertices[:, (0, 2, 1)].T,
                                        direction=TransformDirection.INVERSE, errcheck=True)
    if height_offset:
        lon, lat, height = Transformer.from_crs(4978, 4979, always_xy=True).transform(*xyz, errcheck=True)
        xyz = Transformer.from_crs(4979, 4978, always_xy=True).transform(
            lon, lat, height + height_offset, errcheck=True)
    return np.array(target.transform(*xyz, errcheck=True)).T[:, (0, 2, 1)][ids]


def transect_heights(triangles, points):
    """Use the highest intersected triangle and keep uncovered probes as NaN."""
    xz = triangles[:, :, (0, 2)]
    near = ((xz.min(axis=1) <= points.max(axis=0)).all(axis=1)
            & (xz.max(axis=1) >= points.min(axis=0)).all(axis=1))
    xz, triangles = xz[near], triangles[near]
    bases = xz[:, 1:] - xz[:, :1]
    require(np.all(np.abs(np.linalg.det(bases)) > 1e-10), "Degenerate terrain triangle near the transect")
    inverse = np.linalg.inv(bases)
    heights = []
    for point in points:
        uv = np.einsum("ni,nij->nj", point - xz[:, 0], inverse)
        weights = np.column_stack((1 - uv.sum(axis=1), uv))
        within = (weights >= -1e-8).all(axis=1)
        heights.append(float(np.max((weights[within] * triangles[within, :, 1]).sum(axis=1)))
                       if np.any(within) else np.nan)
    return np.array(heights)


def audit_overlap(preview_dir, preview_sha, approach_dir, approach_sha, window_dir):
    preview_dir, approach_dir, window_dir = map(require_offline, (preview_dir, approach_dir, window_dir))
    preview = read_checked(preview_dir, "manifest.json", preview_sha)
    approach = read_checked(approach_dir, "manifest.json", approach_sha)
    require(approach["kind"] == "offline-calgary-cypress-bridge-browser-fixture"
            and all(approach[k] == v for k, v in FLAGS.items()), "Wrong Cypress bridge approach manifest")
    window_sha = approach["sourceWindowSha256"]
    window = read_checked(window_dir, "manifest.json", window_sha)
    east_dir = approach_dir / "fixture-bridge/world/stream-pilot"
    east_manifest = read_checked(east_dir, "manifest.json", approach["pilotManifestSha256"])
    start, end = approach["canonicalIntervalMetres"]
    station = preview["canonicalLengthMetres"]
    require(preview.get("nationalChainageOffsetMetres", 0) == 0
            and east_manifest["nationalChainageOffsetMetres"] == start
            and east_manifest["canonicalLengthMetres"] == end - start
            and start < station < approach["seamMetres"] < end
            and [window[k] for k in ("startChainageMetres", "seamChainageMetres", "endChainageMetres")]
            == [approach["supportStartMetres"], approach["seamMetres"], end]
            and window["kind"] == "offline-estimated-road-mesh-window"
            and all(window[k] == v for k, v in FLAGS.items())
            and all(m["kind"] == "development-national-world-manifest" and len(m["tiles"]) == 2
                    and m["productionReady"] is m["publicRuntimeManifest"] is m["fullRouteComplete"] is False
                    and m["candidateContentSha256"] == window["canonicalRouteSha256"]
                    for m in (preview, east_manifest)), "Previews do not share the expected offline route and overlap")
    left, west = pilot_tile(preview_dir, preview, preview["tiles"][-1])
    right, east = pilot_tile(east_dir, east_manifest, east_manifest["tiles"][0])
    _, _, chainage, ortho, ellipsoid, _ = left["samples"][-1]
    require(left["endChainage"] == chainage == station and right["startChainage"] == 0
            and right["endChainage"] + start == approach["seamMetres"]
            and all(map(finite, (ortho, ellipsoid)))
            and left["heightDatum"].startswith("CGVD2013 reconstruction profile with estimated geoid conversion")
            and right["heightDatum"].startswith("CGVD2013 source estimates converted to WGS84 ellipsoidal"),
            "Unexpected frame or seam chainage")
    offset = ellipsoid - ortho
    rows = [p["chainageMetres"] for p in window["terrainComparison"]["samples"]
            if p["offsetM"] == 0 and p["chainageMetres"] <= approach["seamMetres"]]
    require(rows and rows[0] == approach["supportStartMetres"] and rows[-1] == approach["seamMetres"],
            "Research stations do not bind to the approach strip")

    comparisons = {}
    for kind, edge_key in (("road", "pilotRoadEdges"), ("shoulder", "pilotShoulderEdges")):
        edge = west[kind]["positions"][-6:]
        require(edge == left[edge_key]["end"], "Preview edge differs from exported vertices")
        edge_b = strip_edge_at(rows, east[kind]["positions"], station)
        a = edge_in_ecef(left["pilotMeshOrigin"], edge, offset)
        b = edge_in_ecef(right["pilotMeshOrigin"], edge_b)
        comparisons[kind] = {**gap_report(a, b), "previewWidthMetres": float(np.linalg.norm(a[1] - a[0])),
                             "approachWidthMetres": float(np.linalg.norm(b[1] - b[0]))}

    edge = strip_edge_at(rows, east["road"]["positions"], station)
    cross = edge[1, [0, 2]] - edge[0, [0, 2]]
    require(np.linalg.norm(cross) > 0, "Degenerate road cross-section")
    offsets = np.linspace(-12.5, 12.5, 51)
    xz = edge.mean(axis=0)[[0, 2]] + offsets[:, None] * cross / np.linalg.norm(cross)
    target = local_frame(right["pilotMeshOrigin"])
    a = transect_heights(terrain_triangles(west["terrain"], left["pilotMeshOrigin"], target, offset), xz)
    b = transect_heights(terrain_triangles(east["terrain"], right["pilotMeshOrigin"], target, 0), xz)
    covered = np.isfinite(a) & np.isfinite(b)
    return {
        "schemaVersion": 1, "kind": "offline-cypress-surface-overlap-audit", "productionReady": False,
        "canonicalChainageMetres": station, "previewDatumOffsetMetres": offset,
        "previewPilotManifestSha256": preview_sha, "approachFixtureManifestSha256": approach_sha,
        "approachPilotManifestSha256": approach["pilotManifestSha256"], "sourceWindowManifestSha256": window_sha,
        "surfacesAfterApproximateDatumAlignment": comparisons,
        "terrainTransect": {
            "sampledOffsetsMetres": offsets.tolist(), "samplesCoveredByBoth": int(covered.sum()),
            "approachMinusPreviewMetres": [float(d) if keep else None for d, keep in zip(b - a, covered, strict=True)],
            "maximumAbsoluteDifferenceMetres": float(np.abs((b - a)[covered]).max()) if covered.any() else None,
        },
        "limitations": "Height alignment uses a constant diagnostic geoid offset. Terrain samples compare the uppermost "
                       "exported triangles on a single transect; they do not prove full-width overlap or an actual join.",
        "newContinuouslyPlayableMetres": 0,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview-pilot", type=Path, required=True)
    parser.add_argument("--preview-pilot-sha256", required=True)
    parser.add_argument("--approach", type=Path, required=True)
    parser.add_argument("--approach-sha256", required=True)
    parser.add_argument("--road-window", type=Path, required=True)
    args = parser.parse_args()
    sys.stdout.buffer.write(encode(audit_overlap(args.preview_pilot, args.preview_pilot_sha256,
                                                args.approach, args.approach_sha256, args.road_window)))
