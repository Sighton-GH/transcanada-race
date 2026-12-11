"""Select the Hope launch corridor and queue work from an existing road batch."""

import argparse
from collections import Counter
from itertools import groupby
import math
from pathlib import Path

from audit_first_release import read_checked
from compile_calgary_exposed_fixture import MAX_JOINED_WINDOWS
from package_refined_overlays import ROOT, encode, finite, require
from screen_calgary_structure_gaps import SCREEN_MARGIN_M
from structure_requests import candidate, groups


FINISH_SOURCE_ID = "NRN_BC_14_0_ROADSEG:4de9c5fe968311d99c9f000ea65e52d8:11089:0"
HOPE_ROADS = "town-polygon-bc-municipality-93-source.geojson.gz"
HOPE_ROADS_SHA = "5c1c94f1befa4e69373f94627b18c2da1a8d0e4a1b2547cee6ea46c6bad28651"
CHECKPOINT_SPACING_M = 25_000


def hope_finish(route, town_roads):
    sections = [s for s in route["sourceSections"] if s["sourceId"] == FINISH_SOURCE_ID]
    roads = [f for f in town_roads["features"] if f["properties"]["sourceId"] == FINISH_SOURCE_ID]
    require(len(sections) == len(roads) == 1, "Missing or ambiguous Hope finish anchor")
    section, road = sections[0], roads[0]
    p = road["properties"]
    require(section["province"] == p["province"] == "bc"
            and section["structure"] == p["STRUCTTYPE"] == "None"
            and p["L_PLACENAM"] == p["R_PLACENAM"] == "Hope"
            and p["L_STNAME_C"] == p["R_STNAME_C"] == "Water Avenue"
            and p["RTNUMBER1"] == "1" and road["geometry"]["type"] == "LineString",
            "Hope finish must use the pinned Water Avenue highway segment")
    point = route["points"][section["endVertex"]]
    edge = road["geometry"]["coordinates"][0 if section["reversed"] else -1]
    require(point[2] == section["endChainage"] and point[:2] == edge
            and route["coordinateReferenceSystem"] == "EPSG:4617",
            "Hope finish differs from its source endpoint")
    return {"sourceId": FINISH_SOURCE_ID, "road": "Water Avenue", "place": "Hope, BC",
            "chainageMetres": point[2], "sourceCoordinates": point[:2], "sourceCRS": "EPSG:4617"}


def select_road_work(batch, route_hash, end):
    require(batch["kind"] == "offline-calgary-exposed-collision-candidate-batch"
            and batch["canonicalRouteSha256"] == route_hash
            and all(batch[k] is False for k in ("productionReady", "collisionReady", "roadSurfaceVerified"))
            and batch["collisionVerifiedMetres"] == batch["continuouslyPlayableMetres"] == 0,
            "Expected an offline exposed-road batch for the pinned route")
    start, batch_end = batch["intervalMetres"]
    require(start == 0 < end <= batch_end, "The batch must cover the whole Hope corridor")
    rows = []
    previous = start
    counts = Counter()
    lengths = Counter()
    for i, window in enumerate(batch["windows"]):
        lo, hi = window["intervalMetres"]
        status = window["status"]
        require(window["id"] == f"window-{i:04d}" and finite(hi) and previous == lo < hi <= batch_end
                and status in ("BUILT", "REJECTED", "SCREENED OUT"), "Invalid exposed-road window")
        previous = hi
        if lo >= end:
            break
        row = {"id": window["id"], "intervalMetres": [lo, min(hi, end)], "status": status}
        if hi > end:
            row["needsEndpointRebuild"] = True
        if status != "BUILT":
            row["reason"] = window["reason"]
        rows.append(row)
        counts[status] += 1
        lengths[status] += row["intervalMetres"][1] - lo
    require(rows and rows[-1]["intervalMetres"][1] == end, "Exposed-road windows miss Hope")
    # Retain the batch's original stations. Include neighbouring groups' shared
    # end window so separately rebuilt groups can be checked against each other.
    trials = []
    for built, run in groupby(rows, key=lambda row: row["status"] == "BUILT" and not row.get("needsEndpointRebuild")):
        if not built:
            continue
        windows = list(run)
        for i in range(0, len(windows) - 1, MAX_JOINED_WINDOWS - 1):
            trial = windows[i:i + MAX_JOINED_WINDOWS]
            trials.append({"windowIds": [w["id"] for w in trial],
                           "intervalMetres": [trial[0]["intervalMetres"][0], trial[-1]["intervalMetres"][1]]})
    require(math.isclose(sum(lengths.values()), end, abs_tol=1e-6, rel_tol=0), "Hope inventory has a chainage gap")
    return {"windowCounts": dict(counts), "windowMetres": dict(lengths), "joinTrials": trials, "windows": rows}


def select_subwindows(screen, batch, work, end):
    require(screen["kind"] == "offline-calgary-exposed-subwindow-screen"
            and screen["candidateContentSha256"] == batch["canonicalRouteSha256"]
            and screen["gradeManifestSha256"] == batch["gradeManifestSha256"]
            and screen["intervalMetres"] == batch["intervalMetres"]
            and all(screen[k] is False for k in ("productionReady", "collisionReady", "roadSurfaceVerified")),
            "Expected a structure screen for the same route and grade")
    blocked = {w["id"]: w["intervalMetres"] for w in work["windows"] if w.get("reason") == "mapped-structure"}
    if "crossingWindows" in screen:
        require(screen["batchManifestSha256"] == batch["sourceRoadBatchSha256"]
                and screen["screenMarginMetres"] == SCREEN_MARGIN_M,
                "Crossing screen must use the exposed batch's original road reports and margin")
        rejected = {w["id"]: w["intervalMetres"] for w in batch["windows"] if w.get("reason") == "unresolved-crossing"}
        for parent in screen["crossingWindows"]:
            label = parent["windowId"]
            require(label not in blocked and rejected.get(label) == parent["intervalMetres"] and parent["contacts"],
                    "Crossing window does not match its rejected source window")
            blocked[label] = parent["intervalMetres"]
    last = 0
    result = []
    for row in screen["candidateSubwindows"]:
        lo, hi = row["intervalMetres"]
        require(finite(lo) and finite(hi) and last <= lo < hi, "Overlapping structure subwindows")
        last = hi
        if lo >= end:
            break
        cap = min(hi, end)
        window = blocked.get(row["windowId"])
        require(window is not None and window[0] <= lo < cap <= window[1],
                "Structure subwindow does not match its blocked source window")
        if "crossingWindows" in screen:
            require(not any(lo < right and left < cap for left, right in screen["protectedSpans"]),
                    "Structure subwindow touches the interior of a protected span")
        result.append({"windowId": row["windowId"], "intervalMetres": [lo, cap], "seamMetres": (lo + cap) / 2})
    return result


def plan_hope_release(batch_path, batch_sha, screen_path, screen_sha):
    route, route_sha = candidate("ottawa-v2")
    roads = read_checked(ROOT / "assets/geodata", HOPE_ROADS, HOPE_ROADS_SHA, compressed=True)
    finish = hope_finish(route, roads)
    end = finish["chainageMetres"]
    batch = read_checked(batch_path.parent, batch_path.name, batch_sha)
    work = select_road_work(batch, route_sha, end)
    screen = read_checked(screen_path.parent, screen_path.name, screen_sha)
    subwindows = select_subwindows(screen, batch, work, end)
    structures = [
        {**g, "endChainage": min(g["endChainage"], end)}
        for g in groups(route) if g["province"] == "bc" and g["startChainage"] < end
    ]
    unknown = [s["sourceId"] for s in route["sourceSections"]
               if s["startChainage"] < end and s["structure"] == "Unknown"]
    return {"schemaVersion": 1, "kind": "offline-hope-release-worklist",
            "productionReady": False, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
            "candidateContentSha256": route_sha, "gradeManifestSha256": batch["gradeManifestSha256"],
            "hopeRoadsSha256": HOPE_ROADS_SHA, "batchManifestSha256": batch_sha,
            "structureScreenSha256": screen_sha,
            **({"crossingWindows": [w for w in screen["crossingWindows"] if w["intervalMetres"][0] < end],
                "screenMarginMetres": SCREEN_MARGIN_M} if "crossingWindows" in screen else {}),
            "exposedSubwindows": subwindows,
            "exposedSubwindowMetres": math.fsum(r["intervalMetres"][1] - r["intervalMetres"][0] for r in subwindows),
            "intervalMetres": [0, end], "finishPlanningAnchor": finish,
            "checkpointMetres": list(range(CHECKPOINT_SPACING_M, int(end) + 1, CHECKPOINT_SPACING_M)),
            "structureCounts": dict(Counter(s["structure"] for s in structures)), "mappedStructures": structures,
            "unknownStructureSourceIds": unknown, **work}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch-manifest", type=Path, required=True)
    parser.add_argument("--batch-sha256", required=True)
    parser.add_argument("--structure-screen", type=Path, required=True)
    parser.add_argument("--structure-screen-sha256", required=True)
    args = parser.parse_args()
    print(encode(plan_hope_release(args.batch_manifest, args.batch_sha256,
                                  args.structure_screen, args.structure_screen_sha256)).decode(), end="")
