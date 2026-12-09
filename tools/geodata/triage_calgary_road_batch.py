"""Turn a pinned Calgary mesh audit into an offline terrain and structure worklist."""

import argparse
from collections import Counter
from itertools import groupby
import json
import math
from pathlib import Path

from audit_first_release import read_checked
from audit_calgary_road_batch import EDGE_TOLERANCE_M, MAX_WINDOWS
from compile_calgary_road_window import FLAGS
from compile_terrain import CELL
from compile_world import atomic_write
from fit_approach_ground import GROUND_MARGIN_M, MAX_CUT_M
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


# A cut can affect a neighboring native triangle even when the centreline
# station falls outside the structure. This band is a screen, not a mesh test.
STRUCTURE_REVIEW_MARGIN_M = CELL * math.sqrt(2)


def structure_screen_spans(windows):
    spans = []
    for window in windows:
        intervals = [item["intervalMetres"] for item in window["structureIntervals"]]
        intervals.extend((item["startChainage"], item["endChainage"]) for item in window.get("crossingContacts", []))
        for a, b in intervals:
            require(finite(a) and finite(b) and 0 <= a <= b, "Invalid structure review interval")
            spans.append((a - STRUCTURE_REVIEW_MARGIN_M, b + STRUCTURE_REVIEW_MARGIN_M))
    return spans


def screen_probes(probes, interval, structures, flagged_grades, *, mesh_review=False):
    """Group successive flagged stations without claiming coverage between probes."""
    runs = []
    current = None
    previous = None
    for station, group in groupby(probes, key=lambda probe: probe["chainageMetres"]):
        require(finite(station) and interval[0] <= station <= interval[1]
                and (station == interval[0] if previous is None else 0 < station - previous <= 8.000001),
                "Invalid or missing road probe chainage")
        previous = station
        rows = list(group)
        source, = {p["sourceId"] for p in rows}
        offsets = [p["offsetM"] for p in rows]
        require(isinstance(source, str) and source and len(offsets) == 3 and all(map(finite, offsets))
                and offsets[0] < 0 == offsets[1] < offsets[2], "Incomplete three-point road cross-section")
        values = [p["terrainMinusRoadMetres"] for p in rows]
        for probe, delta in zip(rows, values, strict=True):
            ground, road = probe["terrainUpMetres"], probe["roadUpMetres"]
            require((ground is None or finite(ground)) and (road is None or finite(road))
                    and ((delta is None and (ground is None or road is None))
                         or (finite(delta) and ground is not None and road is not None and delta == ground - road)),
                    "Invalid road and terrain height pair")
        largest = max((x for x in values if x is not None), default=None)
        if None in values:
            reason = "missing-road-or-ground"
        elif largest <= -GROUND_MARGIN_M:
            current = None
            continue
        elif mesh_review:
            reason = "mesh-or-seam-review"
        elif any(lo <= station <= hi for lo, hi in structures):
            reason = "mapped-structure-review"
        elif any(lo <= station <= hi for lo, hi in flagged_grades):
            reason = "flagged-grade-review"
        elif largest + GROUND_MARGIN_M > MAX_CUT_M:
            reason = "exceeds-bounded-cut"
        else:
            reason = "full-width-cut-candidate"
        if current is None or (current["sourceId"], current["reason"]) != (source, reason):
            current = {"sourceId": source, "reason": reason, "sampledChainageMetres": [station, station],
                       "stations": 0, "maximumSampledGroundMinusRoadMetres": None, "peakChainageMetres": None}
            runs.append(current)
        current["sampledChainageMetres"][1] = station
        current["stations"] += 1
        peak = current["maximumSampledGroundMinusRoadMetres"]
        if largest is not None and (peak is None or largest > peak):
            current["maximumSampledGroundMinusRoadMetres"] = largest
            current["peakChainageMetres"] = station
    require(previous == interval[1], "Probes do not reach the window end")
    return runs


def window_worklist(batch_dir, batch, window, protected, unproven_joins):
    start, end = window["intervalMetres"]
    structures = window["structureIntervals"]
    row = {key: window[key] for key in ("id", "intervalMetres", "meshStatus", "sourceIds", "structureIntervals")}
    if window["meshStatus"] == "BLOCKED":
        require(window["blockReason"] == "mapped-structure" and structures, "Invalid blocked road window")
        return {**row, "blockReason": window["blockReason"], "crossingContacts": window["crossingContacts"], "terrainWork": []}
    if window["meshStatus"] == "FAILED":
        return {**row, "meshFailure": window["error"], "terrainWork": []}
    require(window["meshStatus"] == "GENERATED", "Unknown batch mesh status")
    name = f"{window['id']}/manifest.json"
    require(window["reportPath"] == name, "Wrong road-window report path")
    report = read_checked(batch_dir, name, window["reportSha256"])
    require(report["kind"] == "offline-estimated-road-mesh-window"
            and (report["startChainageMetres"], report["endChainageMetres"]) == (start, end)
            and report["canonicalRouteSha256"] == batch["candidateContentSha256"]
            and report["gradeManifestSha256"] == batch["gradeManifestSha256"]
            and all(report[key] == value for key, value in FLAGS.items()), "Wrong road-window report")
    require(all(report[k] == window[k] for k in ("crossingContacts", "gradeReviewWindows"))
            and report["reversedOrDegenerateRoadTriangles"] == window["foldedTriangles"]
            and report["roadSeamGapMetres"] == window["internalSeamGapMetres"], "Inconsistent batch window summary")
    terrain = report["terrainComparison"]
    probes = terrain["samples"]
    require(len(probes) == terrain["probes"] and probes and probes[0]["chainageMetres"] == start,
            "Probes do not cover the window")
    contacts = report["crossingContacts"]
    grades = report["gradeReviewWindows"]
    spans = [(a, b) for a, b in protected if a <= end and start <= b]
    grade_spans = [(w["startChainage"], w["endChainage"]) for w in grades]
    gap = report["roadSeamGapMetres"]
    require(finite(gap) and gap >= 0, "Invalid internal seam gap")
    mesh_review = bool(window["foldedTriangles"] or gap > EDGE_TOLERANCE_M or window["id"] in unproven_joins)
    work = screen_probes(probes, (start, end), spans, grade_spans, mesh_review=mesh_review)
    return {**row, "reportSha256": window["reportSha256"], "crossingContacts": contacts, "gradeReviewWindows": grades,
            "internalSeamGapMetres": report["roadSeamGapMetres"],
            "foldedTriangles": report["reversedOrDegenerateRoadTriangles"],
            "lowestGroundRelativeToRoad": terrain["lowestGroundRelativeToRoad"], "terrainWork": work}


def triage_batch(batch_dir, batch_hash):
    batch_dir = require_offline(batch_dir)
    batch = read_checked(batch_dir, "manifest.json", batch_hash)
    require(batch["kind"] == "offline-calgary-road-mesh-batch-audit"
            and all(batch[key] == value for key, value in FLAGS.items()), "Expected an offline Calgary batch audit")
    start, end = batch["intervalMetres"]
    sources = batch["windows"]
    require(finite(start) and finite(end) and 0 <= start < end <= batch["sourceLengthMetres"]
            and 1 <= len(sources) <= MAX_WINDOWS, "Invalid batch coverage")
    seams = []
    unproven_joins = set()
    for edge, left, right in zip(batch["interWindowSeams"], sources[:-1], sources[1:], strict=True):
        status, gap = edge["status"], edge["maximumEdgeGapMetres"]
        require(edge["before"] == left["id"] and edge["after"] == right["id"]
                and edge["chainageMetres"] == left["intervalMetres"][1] == right["intervalMetres"][0]
                and ((status == "NOT RUN" and gap is None)
                     or (finite(gap) and gap >= 0 and status == ("PASS" if gap <= EDGE_TOLERANCE_M else "FAIL"))),
                "Invalid audited inter-window seam")
        if status != "PASS":
            seams.append(edge)
            unproven_joins.update((edge["before"], edge["after"]))
    protected = structure_screen_spans(sources)
    previous = start
    windows = []
    for i, source in enumerate(sources):
        lo, hi = source["intervalMetres"]
        require(source["id"] == f"window-{i:04d}" and finite(hi) and previous == lo < hi <= end,
                "Invalid batch window identity")
        windows.append(window_worklist(batch_dir, batch, source, protected, unproven_joins))
        previous = hi
    require(windows and previous == end, "Batch windows do not cover the declared interval")
    counts = Counter()
    for w in windows:
        for run in w["terrainWork"]:
            counts[run["reason"]] += run["stations"]
    return {
        **FLAGS, "kind": "offline-calgary-road-repair-worklist", "batchManifestSha256": batch_hash,
        "candidateContentSha256": batch["candidateContentSha256"], "gradeManifestSha256": batch["gradeManifestSha256"],
        "intervalMetres": batch["intervalMetres"], "checkpointsInIntervalMetres": batch["checkpointsInIntervalMetres"],
        "attribution": batch["attribution"], "windows": windows,
        "interWindowSeamWork": seams, "structureReviewMarginMetres": STRUCTURE_REVIEW_MARGIN_M,
        "sampledStationsByReason": dict(sorted(counts.items())),
        "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "limitations": [
            "Screen only. Samples are not proof between stations, across the whole lane or under a structure.",
            "Candidate cuts are not repairs. Check the full road and verge, nearby mapped structures and terrain boundaries.",
            "Station counts can include the same station at adjacent window limits; they are not distances.",
            "Ground below the road is not verified support. Turn permissions and crossing heights still require review.",
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch", type=Path, required=True, help="Output from audit_calgary_road_batch.py")
    parser.add_argument("--batch-sha256", required=True, help="SHA-256 of the batch manifest")
    parser.add_argument("--output", type=Path, required=True, help="New offline JSON worklist")
    args = parser.parse_args()
    output = require_offline(args.output)
    batch_dir = require_offline(args.batch)
    require(output.parent.is_dir() and not output.exists() and not output.is_relative_to(batch_dir),
            "Choose a new worklist file outside the batch directory")
    report = triage_batch(batch_dir, args.batch_sha256)
    raw = encode(report)
    atomic_write(output, raw)
    print(json.dumps({"sha256": sha(raw), "windows": len(report["windows"]),
                      "sampledStationsByReason": report["sampledStationsByReason"]}))
