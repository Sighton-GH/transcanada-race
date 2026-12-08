"""Index an entire adopted BC municipality against the Ottawa-v2 source route.

This is an incidence index, not a navigable graph. Even exactly coincident
endpoints do not establish an accessible junction. Never snap, clip, or
turn a geometric crossing or an unknown travel direction into a driveable link.
"""
import argparse
import collections
import gzip
import hashlib
import io
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "assets/geodata"
INVENTORY = DATA / "national-town-inventory.json"
ROUTE = DATA / "national-route-candidate-ottawa-v2.json.gz"
BASE = DATA / "national-packages-ottawa-v2/manifest.json"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, why):
    if not condition:
        raise ValueError(why)


def build(features, route):
    nodes, edges, ends = {}, {}, collections.defaultdict(list)
    interiors = collections.defaultdict(set)
    for row, feature in enumerate(features):
        geom, props = feature["geometry"], feature["properties"]
        sid = props["sourceId"]
        check(isinstance(sid, str) and sid and sid not in edges, "Duplicate or missing source road identity")
        check(geom["type"] == "LineString", "Unsupported multipart road: preserve separately, do not splice")
        coords = geom["coordinates"]
        check(len(coords) >= 2, "Road has no extent")
        for lon, lat in coords:
            check(all(type(n) in (int, float) and math.isfinite(n) for n in (lat, lon))
                  and abs(lon) <= 180 and abs(lat) <= 90, "Invalid source datum coordinate")
        endpoints = []
        for label, coord in (("start", coords[0]), ("end", coords[-1])):
            key = tuple(coord)
            endpoints.append(nodes.setdefault(key, len(nodes)))
            ends[key].append([row, label])
        for coord in coords[1:-1]:
            interiors[tuple(coord)].add(row)
        edges[sid] = {"sourceRow": row, "sourceId": sid, "endpoints": endpoints,
                      "vertexCount": len(coords), "roadClass": props["ROADCLASS"],
                      "structure": props["STRUCTTYPE"], "trafficDirection": props["TRAFFICDIR"],
                      "jurisdiction": props["ROADJURIS"], "closing": props["CLOSING"],
                      "nationalSourceMatches": []}
    for section_index, section in enumerate(route["sourceSections"]):
        edge = edges.get(section["sourceId"])
        if edge is None:
            continue
        coords = features[edge["sourceRow"]]["geometry"]["coordinates"]
        axis = route["points"][section["startVertex"]:section["endVertex"] + 1]
        check(len(axis) >= 2 and axis[0][2] == section["startChainage"] and
              axis[-1][2] == section["endChainage"], "Canonical station/section disagreement")
        # Partial traversals are legitimate. Accept only a unique, contiguous
        # ordered sequence of the original vertices; an ID match alone is not proof.
        points = [r[:2] for r in axis]
        step = -1 if section["reversed"] else 1
        starts = [i for i, point in enumerate(coords) if point == points[0]
                  and 0 <= i + step * (len(points) - 1) < len(coords)
                  and all(coords[i + step * j] == p for j, p in enumerate(points))]
        check(len(starts) == 1, f"Ambiguous or altered canonical geometry: {edge['sourceId']}")
        edge["nationalSourceMatches"].append({"section": section_index, "fromSourceVertex": starts[0],
                                              "toSourceVertex": starts[0] + step * (len(points) - 1),
                                              "startChainage": axis[0][2], "endChainage": axis[-1][2]})
    nodes_out = [{"xy": list(xy), "incidentEnds": ends[xy],
                  "interiorVertexRowsForReview": sorted(interiors.get(xy, set()))} for xy in nodes]
    return nodes_out, list(edges.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--town", default="bc-municipality-121", help="ID in the official municipal extraction inventory")
    town = parser.parse_args().town
    inventory_bytes = INVENTORY.read_bytes()
    record, = (r for r in json.loads(inventory_bytes)["officialBoundaryExtractions"] if r["id"] == town)
    path = (ROOT / record["sourcePath"]).resolve()
    check(path.parent == DATA and record["fullSourcePolygonExtraction"] is True, "Not a whole municipal source")
    zipped = path.read_bytes()
    check(sha(zipped) == record["sourceSha256"] and len(zipped) == record["sourceBytes"], "Changed road archive")
    raw = gzip.decompress(zipped)
    check(sha(raw) == record["sourceContentSha256"], "Changed uncompressed road source")
    src = json.loads(raw)
    check(src["crs"]["properties"]["name"] == "EPSG:4617" and len(src["features"]) == record["roadCount"],
          "Unexpected CRS or incomplete source road inventory")
    national = gzip.decompress(ROUTE.read_bytes())
    check(sha(national) == json.loads(BASE.read_bytes())["candidateContentSha256"], "National source version mismatch")
    nodes, edges = build(src["features"], json.loads(national))
    output = {"schemaVersion": 1, "kind": "offline-municipal-source-incidence", "townId": town,
              "name": record["officialName"], "sourceCRS": "EPSG:4617", "municipalSource": record["sourcePath"],
              "municipalSourceSha256": sha(zipped), "municipalSourceContentSha256": sha(raw),
              "boundarySource": record["boundarySource"], "boundarySourceId": record["sourceBoundaryId"],
              "boundarySourceSha256": sha((ROOT / record["boundarySource"]).read_bytes()),
              "inventorySha256": sha(inventory_bytes), "nationalRoute": str(ROUTE.relative_to(ROOT)),
              "nationalRouteContentSha256": sha(national), "attribution": record["attribution"],
              "selection": record["selection"], "nodes": nodes, "sourceRoads": edges,
              "accessVerified": False, "junctionsVerified": False, "collisionReady": False, "fullTownPlayable": False}
    encoded = (json.dumps(output, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n").encode()
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", fileobj=buf, mode="wb", compresslevel=9, mtime=0) as stream:
        stream.write(encoded)
    packed = buf.getvalue()
    target = DATA / f"town-incidence-{town}-{sha(packed)[:16]}.json.gz"
    if target.exists():
        check(target.read_bytes() == packed, "Existing artifact does not match hash")
    else:
        with target.open("xb") as out:
            out.write(packed)
    print(json.dumps({"path": str(target.relative_to(ROOT)), "sha256": sha(packed), "bytes": len(packed),
                      "sourceRoads": len(edges), "endpointPositions": len(nodes),
                      "canonicalSourceSectionsMatched": sum(len(e["nationalSourceMatches"]) for e in edges),
                      "endpointPositionsOnInteriorVertices": sum(bool(n["interiorVertexRowsForReview"]) for n in nodes),
                      "fullTownPlayable": False}, indent=2))


if __name__ == "__main__":
    main()
