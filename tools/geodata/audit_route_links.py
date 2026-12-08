"""Check exact source-road endpoint incidence without inferring permitted turns."""

import argparse
from collections import defaultdict
from pathlib import Path

from audit_first_release import MAX_INPUT_BYTES, read_checked
from package_refined_overlays import encode, finite, require, sha
from plan_copc_acquisition import calgary_route
from structure_requests import candidate


MAX_TOPOLOGY_BYTES = 128 * 1024 * 1024


def end_evidence(town, road, section, points, *, arrival):
    result = {"sourceId": section["sourceId"], "sourceVertex": None, "node": None}
    if road is None:
        return {**result, "status": "road-not-in-town"}
    row = road["sourceRow"]
    feature = town["roadCollection"]["features"][row]
    vertices = feature["geometry"]["coordinates"]
    require(feature["properties"]["sourceId"] == result["sourceId"]
            and len(vertices) == road["vertexCount"] >= 2, "Town source road identity mismatch")
    result.update(sourceDirection=road["trafficDirection"], sourceJurisdiction=road["jurisdiction"],
                  sourceClosing=road["closing"])
    travel = [p[:2] for p in points[section["startVertex"]:section["endVertex"] + 1]]
    require(len(travel) >= 2 and type(section["reversed"]) is bool, "Invalid route link geometry")
    step = -1 if section["reversed"] else 1
    matches = []
    for i, xy in enumerate(vertices):
        last = i + step * (len(travel) - 1)
        if xy == travel[0] and 0 <= last < len(vertices) and all(
            vertices[i + j * step] == p for j, p in enumerate(travel)
        ):
            matches.append(last if arrival else i)
    if len(matches) != 1:
        return {**result, "status": "no-unique-exact-source-match"}
    index, = matches
    result["sourceVertex"] = index
    if index not in (0, len(vertices) - 1):
        return {**result, "status": "source-interior-vertex"}
    is_start = index == 0
    node_id = road["endpoints"][0 if is_start else 1]
    node = town["nodes"][node_id]
    require(node["xy"] == vertices[index] and [row, "start" if is_start else "end"] in node["incidentEnds"],
            "Town node does not bind the exact road end")
    return {**result, "status": "exact-source-endpoint", "node": node_id}


def route_links(town, points, sections, start, end):
    by_id = {row["sourceId"]: row for row in town["sourceRoads"]}
    require(len(by_id) == len(town["sourceRoads"]), "Duplicate town source road ID")
    official = town["officialJunctionEvidence"]
    junctions, passages = {}, defaultdict(list)
    if official is not None:
        require(official["sourceCRS"] == town["sourceCRS"], "Mismatched official junction frame")
        junctions = {row["node"]: row["junctions"] for row in official["nodeBindings"]}
        require(len(junctions) == len(official["nodeBindings"]), "Duplicate official node binding")
        for record in official["blockedPassages"]:
            for sid in record["sourceRoads"]:
                passages[sid].append(record["row"])
    links = []
    for left, right in zip(sections, sections[1:]):
        station = left["endChainage"]
        left_id, right_id = left["sourceId"], right["sourceId"]
        if not start <= station <= end or left_id == right_id or not (left_id in by_id or right_id in by_id):
            continue
        require(left["endVertex"] == right["startVertex"]
                and points[left["endVertex"]][2] == station == right["startChainage"],
                "Discontinuous canonical route link")
        a = end_evidence(town, by_id.get(left_id), left, points, arrival=True)
        b = end_evidence(town, by_id.get(right_id), right, points, arrival=False)
        node = a["node"] if a["node"] is not None and a["node"] == b["node"] else None
        interiors = town["nodes"][node]["interiorVertexRowsForReview"] if node is not None else []
        links.append({
            "chainageMetres": station, "from": a, "to": b,
            "horizontalIncidence": "exact-shared-source-endpoint" if node is not None else "unknown",
            "sharedNode": node,
            "coincidentInteriorSourceRoads": [town["sourceRoads"][i]["sourceId"] for i in interiors],
            "officialJunctions": junctions.get(node, []) if official is not None else None,
            "roadLinkedPassageRows": sorted(set(passages[left_id] + passages[right_id])) if official is not None else None,
            "sameGrade": "unknown", "turnLegality": "unknown", "publicAccess": "unknown",
        })
    return links


def artifact(folder, ref, kind, max_expanded_bytes):
    name = f"{kind}-{ref['sha256']}.json.gz"
    require(ref["path"] == name, f"Invalid address for {kind}")
    return read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True,
                        max_expanded_bytes=max_expanded_bytes)


def audit(build, town_id, start=0.0, end=None):
    points, bindings = calgary_route(build)
    route, digest = candidate("ottawa-v2")
    first = build / "first-release"
    release = read_checked(first, "manifest.json", bindings["sourceManifestSha256"])
    branch = release["highwayEndChainageMetres"]
    end = points[-1][2] if end is None else end
    require(digest == bindings["candidateContentSha256"] and finite(start) and finite(end)
            and 0 <= start <= end <= points[-1][2], "Wrong source candidate or chainage window")
    sections = [row for row in route["sourceSections"] if row["endChainage"] <= branch]
    require(sections and sections[-1]["endChainage"] == branch, "Calgary branch ends inside a source section")
    offset = sections[-1]["endVertex"]
    approach = artifact(first, release["approach"], "approach", MAX_INPUT_BYTES)
    require(approach["upstreamSourceId"] == sections[-1]["sourceId"], "Wrong approach parent road")
    sections.extend({**row, "startVertex": row["startVertex"] + offset, "endVertex": row["endVertex"] + offset}
                    for row in approach["sourceSections"])
    folder = build / "towns"
    if town_id == release["town"]["id"]:
        folder, ref = first, release["town"]
    else:
        raw = (folder / "manifest.json").read_bytes()
        manifest = read_checked(folder, "manifest.json", sha(raw))
        require(manifest["schemaVersion"] == 2 and manifest["candidateContentSha256"] == digest
                and manifest["productionReady"] is False, "Wrong town manifest for Ottawa-v2")
        matches = [row for row in manifest["towns"] if row["boundaryId"] == town_id]
        require(len(matches) == 1, "Town ID is not unique in this compiler build")
        ref, = matches
    town = artifact(folder, ref, "topology", MAX_TOPOLOGY_BYTES)
    require(town["schemaVersion"] == 1 and town["kind"] == "offline-town-topology"
            and town["boundaryId"] == town_id and town["sourceCRS"] == "EPSG:4617"
            and town["productionReady"] is town["collisionReady"] is town["junctionsVerified"] is False
            and all(row["sourceRow"] == i for i, row in enumerate(town["sourceRoads"])),
            "Wrong offline town topology")
    return {
        "schemaVersion": 1, "kind": "offline-first-release-route-link-audit", **bindings,
        "townId": town_id, "topologySha256": ref["sha256"], "sourceCRS": town["sourceCRS"],
        "intervalMetres": [start, end], "links": route_links(town, points, sections, start, end),
        "productionReady": False, "collisionReady": False,
        "limitations": "Only route transitions involving roads in this town extract. Exact incidence checks "
                       "geometry in the source datum, not same grade, an allowed turn or current access. "
                       "Passages are linked by source road, not assigned to a turn; no linked row is not "
                       "evidence of unrestricted travel.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True, help="compile_world.py output with --alberta-nrn")
    parser.add_argument("--town", required=True, help="Boundary ID in towns/manifest.json or first-release/manifest.json")
    parser.add_argument("--from-m", type=float, default=0.0, help="First chainage in metres (inclusive)")
    parser.add_argument("--to-m", type=float, help="Last chainage in metres (inclusive); defaults to Calgary end")
    args = parser.parse_args()
    print(encode(audit(args.build, args.town, args.from_m, args.to_m)).decode(), end="")
