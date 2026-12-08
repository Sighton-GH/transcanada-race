"""Capture a bounded LidarBC footprint snapshot and plan cloud selection offline."""

import argparse
import json
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import urlopen

from pyproj import Transformer
from shapely import is_valid_reason
from shapely.geometry import LineString, shape
from shapely.strtree import STRtree

from audit_first_release import read_checked
from package_refined_overlays import ROOT, encode, finite, require, sha
from plan_copc_acquisition import SPACING_M, calgary_route, footprint_windows, union_windows, window_points


LAYER = "https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4"
CATALOGUE = "https://catalogue.data.gov.bc.ca/dataset/lidarbc-open-lidar-data-portal"
LICENCE = "https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61"
ATTRIBUTION = "Source: GeoBC, LidarBC Program. Contains information licensed under the Open Government Licence - British Columbia."
CRS = {"type": "name", "properties": {"name": "EPSG:4326"}}
FIELDS = "OBJECTID,maptile,year,vert_datum,projection,s3Url,s3RptUrl,contract"
MAX_WINDOW_M = 25_000
MAX_FEATURES = 250
MAX_RESPONSE_BYTES = 8 * 1024**2
OBJECT_HOST = "nrs.objectstore.gov.bc.ca"


def selection(build, start, end):
    require(finite(start) and finite(end) and 0 < end - start <= MAX_WINDOW_M,
            f"Select a nonempty window of at most {MAX_WINDOW_M} m")
    points, binding = calgary_route(build)
    window = window_points(points, start, end)
    transform = Transformer.from_crs(4617, 4326, always_xy=True, allow_ballpark=False)
    lon, lat = transform.transform([p[0] for p in window], [p[1] for p in window], errcheck=True)
    # Pad the query envelope by roughly 20 m so a touching footprint is not
    # dropped by query/output coordinate rounding. Coverage is clipped later.
    bounds = [min(lon) - .0003, min(lat) - .0003, max(lon) + .0003, max(lat) + .0003]
    legs = [LineString(pair) for pair in zip(zip(lon, lat), zip(lon[1:], lat[1:]))]
    return {**binding, "intervalMetres": [start, end], "boundsEPSG4326": bounds,
            "coordinateOperation": transform.description, "densificationMaxMetres": SPACING_M}, legs, [p[2] for p in window]


def id_query(bounds):
    return LAYER + "/query?" + urlencode(dict(
        f="json", where="1=1", geometryType="esriGeometryEnvelope",
        geometry=",".join(format(n, ".12f") for n in bounds), inSR=4326,
        spatialRel="esriSpatialRelIntersects", returnIdsOnly="true"))


def footprint_query(ids):
    return LAYER + "/query?" + urlencode(dict(
        f="geojson", objectIds=",".join(map(str, ids)), outFields=FIELDS,
        orderByFields="OBJECTID", outSR=4326, returnGeometry="true")) if ids else None


def fetch(url):
    with urlopen(url, timeout=45) as response:
        raw = response.read(MAX_RESPONSE_BYTES + 1)
    require(0 < len(raw) <= MAX_RESPONSE_BYTES, "Empty or oversized LidarBC response")
    return raw


def object_ids(data):
    ids = data.get("objectIds")
    require(data.get("objectIdFieldName") == "OBJECTID" and isinstance(ids, list)
            and not data.get("exceededTransferLimit") and "error" not in data, "Incomplete LidarBC ID inventory")
    require(len(ids) <= MAX_FEATURES and all(type(i) is int and i > 0 for i in ids)
            and len(set(ids)) == len(ids), f"Invalid LidarBC ID list; split windows with more than {MAX_FEATURES} entries")
    return sorted(ids)


def features(data, ids):
    rows = data.get("features")
    require(data.get("type") == "FeatureCollection" and data.get("crs") == CRS and isinstance(rows, list)
            and not data.get("exceededTransferLimit") and "error" not in data, "Incomplete or unprojected LidarBC footprints")
    for entry in rows:
        require(entry.get("type") == "Feature" and type(entry["properties"]["OBJECTID"]) is int,
                "Malformed LidarBC footprint identity")
    require(sorted(row["properties"]["OBJECTID"] for row in rows) == ids, "LidarBC response does not match selected IDs")
    return sorted(rows, key=lambda entry: entry["properties"]["OBJECTID"])


def acquire(build, start, end, output):
    output = output.resolve()
    require(not output.exists() and output.parent.is_dir(), "Choose a new snapshot directory under an existing parent")
    require(not output.is_relative_to(ROOT) or output.is_relative_to(ROOT / "artifacts/temp"),
            "Keep LidarBC downloads outside the tracked game and data directories")
    scope, _, _ = selection(build, start, end)
    ids_url = id_query(scope["boundsEPSG4326"])
    ids_raw = fetch(ids_url)
    ids = object_ids(json.loads(ids_raw))
    footprints_url = footprint_query(ids)
    raw = fetch(footprints_url) if footprints_url else encode({"type": "FeatureCollection", "crs": CRS, "features": []})
    features(json.loads(raw), ids)
    manifest = encode({
        "schemaVersion": 1, "kind": "offline-lidarbc-index-snapshot", "scope": scope,
        "layer": LAYER, "catalogue": CATALOGUE, "licence": LICENCE, "attribution": ATTRIBUTION,
        "queries": {"objectIds": ids_url, "footprints": footprints_url},
        "objectIds": {"sha256": sha(ids_raw), "bytes": len(ids_raw)},
        "footprints": {"sha256": sha(raw), "bytes": len(raw)}, "featureCount": len(ids),
    })
    output.mkdir()
    (output / "object-ids.json").write_bytes(ids_raw)
    (output / "footprints.geojson").write_bytes(raw)
    (output / "manifest.json").write_bytes(manifest)
    return {"snapshot": str(output), "featureCount": len(ids), "manifestSha256": sha(manifest)}


def valid_cloud_url(url):
    if not isinstance(url, str):
        return False
    try:
        p = urlsplit(url)
    except ValueError:
        return False
    return (p.scheme == "https" and p.netloc == OBJECT_HOST and not p.query and not p.fragment
            and url == f"https://{OBJECT_HOST}{p.path}" and p.path.startswith("/gdwuts/")
            and p.path.lower().endswith(".laz") and not any(c.isspace() or c in "%\\" for c in p.path)
            and all(part not in ("", ".", "..") for part in p.path.split("/")[1:]))


def map_sources(rows, legs, axis):
    tree = STRtree(legs)
    sources, excluded = [], []
    for entry in rows:
        prop = entry["properties"]
        source_id = f'lidarbc-point-cloud:{prop["OBJECTID"]}'
        geometry = entry.get("geometry")
        if not geometry or geometry.get("type") not in ("Polygon", "MultiPolygon"):
            excluded.append({"sourceId": source_id, "reason": "Not a nonempty horizontal polygon"})
            continue
        geom = shape(geometry)
        if geom.is_empty or geom.has_z or geom.has_m:
            excluded.append({"sourceId": source_id, "reason": "Not a nonempty horizontal polygon"})
            continue
        if not geom.is_valid:
            excluded.append({"sourceId": source_id, "reason": is_valid_reason(geom)})
            continue
        candidates = tree.query(geom)
        spans = footprint_windows(legs, axis, geom, candidates)
        if not spans:
            continue
        if not valid_cloud_url(prop.get("s3Url")):
            excluded.append({"sourceId": source_id, "reason": "No canonical LidarBC LAZ object URL"})
            continue
        sources.append({"sourceId": source_id, "url": prop["s3Url"], "tile": prop["maptile"],
                        "year": prop["year"], "contract": prop["contract"], "projection": prop["projection"],
                        "reportedVerticalDatum": prop["vert_datum"], "metadataUrl": prop["s3RptUrl"],
                        "centrelineWindowsMetres": spans})
    return sorted(sources, key=lambda row: (row["centrelineWindowsMetres"][0][0], row["sourceId"])), excluded


def subtract(windows, covered):
    result = []
    for start, end in windows:
        cursor = start
        for a, b in covered:
            if b <= cursor:
                continue
            if a >= end:
                break
            if a > cursor:
                result.append([cursor, a])
            cursor = max(cursor, b)
        if cursor < end:
            result.append([cursor, end])
    return result


def metres(windows):
    return sum(b - a for a, b in windows)


def compare_copc(copc_file, digest, scope, covered):
    plan = read_checked(copc_file.parent, copc_file.name, digest)
    require(plan["kind"] == "offline-copc-acquisition-plan" and plan["schemaVersion"] == 1
            and plan["productionReady"] is plan["roadSurfaceVerified"] is False
            and all(plan[key] == scope[key] for key in ("candidateContentSha256", "sourceManifestSha256", "approachSha256")),
            "CanElevation plan does not describe the same source route")
    plan_start, plan_end = plan["intervalMetres"]
    start, end = scope["intervalMetres"]
    require(finite(plan_start) and finite(plan_end) and plan_start <= start < end <= plan_end,
            "CanElevation plan must include the complete LidarBC query window")
    gaps = plan["unindexedWindowsMetres"]
    require(all(finite(a) and finite(b) and plan_start <= a < b <= plan_end for a, b in gaps)
            and gaps == union_windows(gaps), "Invalid CanElevation gap windows")
    clipped = [[max(a, start), min(b, end)] for a, b in gaps if max(a, start) < min(b, end)]
    unresolved = subtract(clipped, covered)
    added = subtract(clipped, unresolved)
    return {"planSha256": digest, "copcUnindexedMetres": metres(clipped),
            "additionalLidarBCIndexedMetres": metres(added), "additionalLidarBCWindowsMetres": added,
            "unindexedByEitherMetres": metres(unresolved), "unindexedByEitherWindowsMetres": unresolved}


def plan(build, snapshot, digest, copc_file=None, copc_sha=None):
    manifest = read_checked(snapshot, "manifest.json", digest)
    scope, legs, axis = selection(build, *manifest["scope"]["intervalMetres"])
    require(manifest["kind"] == "offline-lidarbc-index-snapshot" and manifest["schemaVersion"] == 1
            and manifest["scope"] == scope and manifest["layer"] == LAYER
            and manifest["catalogue"] == CATALOGUE and manifest["licence"] == LICENCE
            and manifest["attribution"] == ATTRIBUTION, "Wrong LidarBC route binding or source")
    identity, asset = manifest["objectIds"], manifest["footprints"]
    ids = object_ids(read_checked(snapshot, "object-ids.json", identity["sha256"], identity["bytes"]))
    require(manifest["queries"] == {"objectIds": id_query(scope["boundsEPSG4326"]), "footprints": footprint_query(ids)}
            and manifest["featureCount"] == len(ids), "Wrong LidarBC query selection")
    rows = features(read_checked(snapshot, "footprints.geojson", asset["sha256"], asset["bytes"]), ids)
    sources, excluded = map_sources(rows, legs, axis)
    covered = union_windows(span for row in sources for span in row["centrelineWindowsMetres"])
    gaps = subtract([scope["intervalMetres"]], covered)
    require((copc_file is None) == (copc_sha is None), "Provide both CanElevation plan path and SHA-256")
    comparison = compare_copc(copc_file, copc_sha, scope, covered) if copc_file is not None else None
    return {"schemaVersion": 1, "kind": "offline-lidarbc-acquisition-plan", **scope,
            "snapshotSha256": digest, "catalogue": CATALOGUE, "licence": LICENCE, "attribution": ATTRIBUTION,
            "roadSurfaceVerified": False, "productionReady": False, "indexedCentrelineMetres": metres(covered),
            "unindexedCentrelineMetres": metres(gaps), "unindexedWindowsMetres": gaps, "sources": sources,
            "excludedFootprints": excluded, "copcComparison": comparison,
            "limitations": "Footprint overlap with catalogue object URLs; check each cloud's reuse terms and reported "
                           "datum separately. No point returns, shoulders, pavement, structures, collision or playable distance are verified."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    capture = commands.add_parser("acquire", help="Read only the LidarBC footprint index")
    offline = commands.add_parser("plan", help="Use a pinned local snapshot without network access")
    for command in (capture, offline):
        command.add_argument("--build", required=True, type=Path, help="compile_world.py output with --alberta-nrn")
    capture.add_argument("--from-m", required=True, type=float)
    capture.add_argument("--to-m", required=True, type=float)
    capture.add_argument("--output", required=True, type=Path)
    offline.add_argument("--snapshot", required=True, type=Path)
    offline.add_argument("--sha256", required=True, help="SHA-256 of the local snapshot's manifest.json")
    offline.add_argument("--copc-plan", type=Path)
    offline.add_argument("--copc-plan-sha256")
    args = parser.parse_args()
    if args.command == "acquire":
        result = acquire(args.build, args.from_m, args.to_m, args.output)
    else:
        result = plan(args.build, args.snapshot, args.sha256, args.copc_plan, args.copc_plan_sha256)
    print(encode(result).decode(), end="")


if __name__ == "__main__":
    main()
