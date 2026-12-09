"""Compare the end of the Cypress east preview with a Calgary road window."""

import argparse
from bisect import bisect_right
from pathlib import Path
import sys

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_calgary_road_batch import EDGE_TOLERANCE_M
from audit_first_release import read_checked
from compile_calgary_bridge_fixture import surface
from compile_calgary_road_window import FLAGS
from package_refined_overlays import encode, finite, require
from sample_copc_road_window import require_offline


def strip_edge_at(stations, positions, station):
    require(len(stations) >= 2 and len(positions) == 6 * len(stations)
            and all(a < b for a, b in zip(stations, stations[1:]))
            and stations[0] <= station <= stations[-1], "Road strip does not bind to its mesh stations")
    vertices = np.asarray(positions, dtype=float).reshape(-1, 2, 3)
    i = bisect_right(stations, station) - 1
    if stations[i] == station:
        return vertices[i]
    fraction = (station - stations[i]) / (stations[i + 1] - stations[i])
    return vertices[i] * (1 - fraction) + vertices[i + 1] * fraction


def edge_in_ecef(origin, edge, height_offset=0):
    lat, lon, height = (origin[k] for k in ("lat", "lon", "height"))
    require(all(map(finite, (lat, lon, height))) and abs(lat) <= 90 and abs(lon) <= 180,
            "Invalid mesh coordinate frame")
    vertices = np.asarray(edge, dtype=float).reshape(2, 3)
    require(np.isfinite(vertices).all(), "Invalid mesh edge vertices")
    frame = Transformer.from_pipeline(f"+proj=topocentric +ellps=WGS84 +lat_0={lat} +lon_0={lon} +h_0={height}")
    xyz = frame.transform(*vertices[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE, errcheck=True)
    if height_offset:
        # Convert the legacy preview surface for comparison only. Do not move either packaged mesh.
        x, y, z = Transformer.from_crs(4978, 4979, always_xy=True).transform(*xyz, errcheck=True)
        xyz = Transformer.from_crs(4979, 4978, always_xy=True).transform(x, y, z + height_offset, errcheck=True)
    return np.array(xyz).T


def gap_report(left, right):
    gaps = np.linalg.norm(right - left, axis=1).tolist()
    maximum = max(gaps)
    return {"edgeGapsMetres": gaps, "maximumEdgeGapMetres": maximum,
            "status": "PASS" if maximum <= EDGE_TOLERANCE_M else "FAIL"}


def audit_join(preview, preview_sha, window, window_sha):
    preview, window = map(require_offline, (preview, window))
    pilot = read_checked(preview, "manifest.json", preview_sha)
    compiled = read_checked(window, "manifest.json", window_sha)
    require(pilot["kind"] == "development-national-world-manifest" and pilot["pilotMeshSchema"] == 2
            and pilot["productionReady"] is pilot["publicRuntimeManifest"] is pilot["fullRouteComplete"] is False
            and pilot.get("nationalChainageOffsetMetres", 0) == 0
            and compiled["kind"] == "offline-estimated-road-mesh-window"
            and all(compiled[k] == v for k, v in FLAGS.items())
            and pilot["candidateContentSha256"] == compiled["canonicalRouteSha256"],
            "Expected matching offline Cypress preview and research window sources")
    station = pilot["canonicalLengthMetres"]
    desc = pilot["tiles"][-1]
    name = f"tile-{desc['sha256']}.bin"
    require(desc["path"] == f"world/stream-pilot/{name}" and desc["endChainage"] == station,
            "Wrong address or chainage for the last preview tile")
    tile = read_checked(preview, name, desc["sha256"], desc["bytes"], compressed=True)
    require(tile["kind"] == "development-national-world-tile" and tile["id"] == desc["id"]
            and tile["pilotMeshSchema"] == 2 and tile["endChainage"] == station
            and tile["roadSurfaceReady"] is tile["productionReady"] is tile["collisionReady"] is False
            and tile["candidateContentSha256"] == pilot["candidateContentSha256"]
            and tile["heightDatum"].startswith("CGVD2013 reconstruction profile with estimated geoid conversion"),
            "Expected the legacy CGVD2013 Cypress preview geometry")
    _, _, chainage, ground_ortho, ground_ellipsoid, road_height = tile["samples"][-1]
    require(chainage == station and all(map(finite, (ground_ortho, ground_ellipsoid, road_height))),
            "Missing preview seam height reference")
    offset = ground_ellipsoid - ground_ortho
    before, = (value for value in tile["pilotSurfaces"] if value["kind"] == "road")
    old_edge = tile["pilotRoadEdges"]["end"]
    require(old_edge == before["positions"][-6:], "Preview edge does not match mesh vertices")

    ref, = (value for value in compiled["tiles"] if value["startChainage"] <= station < value["endChainage"])
    mesh = surface(window, ref, "road", "offline-estimated-road-mesh-tile")
    require((mesh["startChainage"], mesh["endChainage"]) == (ref["startChainage"], ref["endChainage"]),
            "Research road span differs from its descriptor")
    stations = [p["chainageMetres"] for p in compiled["terrainComparison"]["samples"]
                if p["offsetM"] == 0 and mesh["startChainage"] <= p["chainageMetres"] <= mesh["endChainage"]]
    require(stations and (stations[0], stations[-1]) == (mesh["startChainage"], mesh["endChainage"]),
            "Research strip does not cover the declared endpoints")
    new_edge = strip_edge_at(stations, mesh["surface"]["positions"], station)
    right = edge_in_ecef(mesh["origin"], new_edge)
    raw = gap_report(edge_in_ecef(tile["pilotMeshOrigin"], old_edge), right)
    aligned = gap_report(edge_in_ecef(tile["pilotMeshOrigin"], old_edge, offset), right)
    return {
        "schemaVersion": 1, "kind": "offline-cypress-bridge-road-edge-comparison", "productionReady": False,
        "previewManifestSha256": preview_sha, "previewTileSha256": desc["sha256"],
        "roadWindowManifestSha256": window_sha, "roadWindowTileSha256": ref["sha256"],
        "canonicalChainageMetres": station, "edgeToleranceMetres": EDGE_TOLERANCE_M,
        "previewDatumOffsetMetres": offset, "asPackaged": raw, "afterApproximateDatumAlignment": aligned,
        "method": "Compare corresponding paved edges in EPSG:4978. Interpolate the research strip at the preview end. "
                  "For diagnosis only, add the preview's ground ellipsoid-minus-orthometric offset to its legacy edge heights.",
        "limitations": "Research road support only. Does not join meshes or verify shoulders, terrain, clearance or collision.",
        "newContinuouslyPlayableMetres": 0,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview-pilot", required=True, type=Path, help="The east preview's world/stream-pilot directory")
    parser.add_argument("--preview-pilot-sha256", required=True)
    parser.add_argument("--road-window", required=True, type=Path, help="The LiDAR-guided bridge research road window")
    parser.add_argument("--road-window-sha256", required=True)
    args = parser.parse_args()
    sys.stdout.buffer.write(encode(audit_join(args.preview_pilot, args.preview_pilot_sha256,
                                             args.road_window, args.road_window_sha256)))
