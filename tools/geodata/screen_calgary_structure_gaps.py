"""Find exposed-road subwindows inside blocked Calgary mesh windows (no mesh output)."""

import argparse
import json
import math
from pathlib import Path

from audit_first_release import read_checked
from package_refined_overlays import ROOT, encode, finite, require, sha


# One diagonal of the 30 m native terrain grid. This is a planning margin,
# not evidence that a terrain cut outside it cannot reach a structure.
SCREEN_MARGIN_M = 30 * math.sqrt(2)


def read_span(span, start, end):
    lo, hi = span
    require(finite(lo) and finite(hi) and start <= lo <= hi <= end,
            "Invalid structure, crossing or grade interval")
    return lo, hi


def merge_spans(spans):
    result = []
    for lo, hi in sorted(spans):
        if result and lo <= result[-1][1]:
            result[-1][1] = max(result[-1][1], hi)
        else:
            result.append([lo, hi])
    return result


def between_spans(lo, hi, protected):
    for start, end in protected:
        if end <= lo:
            continue
        if start >= hi:
            break
        if lo < start:
            yield [lo, start]
        lo = end
    if lo < hi:
        yield [lo, hi]


def checked_crossing_window(batch_dir, batch, row):
    path = f"{row['id']}/manifest.json"
    require(row["reportPath"] == path, "Unexpected crossing source report address")
    report = read_checked(batch_dir, path, row["reportSha256"])
    require(report["kind"] == "offline-estimated-road-mesh-window"
            and report["productionReady"] is report["collisionReady"] is report["roadSurfaceVerified"] is False
            and report["canonicalRouteSha256"] == batch["candidateContentSha256"]
            and report["gradeManifestSha256"] == batch["gradeManifestSha256"]
            and [report["startChainageMetres"], report["endChainageMetres"]] == row["intervalMetres"]
            and not report["reversedOrDegenerateRoadTriangles"]
            and report["crossingContacts"] == row["crossingContacts"], "Crossing exclusions do not match the road report")
    for contact in row["crossingContacts"]:
        lo, hi = read_span((contact["startChainage"], contact["endChainage"]), *row["intervalMetres"])
        code = "structure-crossing-height-unverified" if lo == hi else "structure-overlap-height-unverified"
        require(contact["code"] == code and all(isinstance(contact.get(k), str) and contact[k]
                                                for k in ("sourceId", "structureSourceId")),
                "Malformed crossing exclusion provenance")
    return {"windowId": row["id"], "intervalMetres": row["intervalMetres"],
            "roadReportSha256": row["reportSha256"], "contacts": row["crossingContacts"]}


def screen_batch(batch_dir, batch_hash, grade_dir, *, include_unresolved_crossings=False):
    batch = read_checked(batch_dir, "manifest.json", batch_hash)
    grade = read_checked(grade_dir, "manifest.json", batch["gradeManifestSha256"])
    start, end = batch["intervalMetres"]
    require(batch["kind"] == "offline-calgary-road-mesh-batch-audit"
            and grade["kind"] == "offline-first-release-estimated-road-profile"
            and batch["schemaVersion"] == grade["schemaVersion"] == 1
            and batch["productionReady"] is batch["collisionReady"] is batch["roadSurfaceVerified"] is False
            and grade["productionReady"] is grade["roadSurfaceVerified"] is False
            and batch["candidateContentSha256"] == grade["candidateContentSha256"]
            and start == 0 and finite(end) and end > 0
            and end == batch["sourceLengthMetres"] == grade["sourceLengthMetres"],
            "Expected a full, matching Calgary batch and grade profile")
    checkpoints = batch["checkpointsInIntervalMetres"]
    require(checkpoints == [p["chainageMetres"] for p in grade["checkpoints"]]
            == list(range(25_000, math.floor(end) + 1, 25_000)), "Mismatched checkpoint schedule")

    exclusions = [read_span((g["startChainage"], g["endChainage"]), start, end)
                  for g in grade["gradeChangesForReview"]]
    windows = batch["windows"]
    blocked = []
    crossing_windows = []
    source_sections = set()
    previous = start
    boundaries = set()
    for index, row in enumerate(windows):
        lo, hi = read_span(row["intervalMetres"], start, end)
        require(row["id"] == f"window-{index:04d}" and lo == previous < hi and hi - lo <= 2000.000001,
                "Invalid Calgary audit window")
        sections = row["structureIntervals"]
        status = row["meshStatus"]
        require((status == "GENERATED" and (include_unresolved_crossings or not sections))
                or (status == "BLOCKED" and row["blockReason"] == "mapped-structure" and sections),
                "A failed or unclassified window cannot screen nearby crossings")
        if sections:
            blocked.append((row["id"], lo, hi))
        elif include_unresolved_crossings and row["crossingContacts"] and not row["foldedTriangles"]:
            crossing_windows.append(checked_crossing_window(batch_dir, batch, row))
            blocked.append((row["id"], lo, hi))
        for section in sections:
            a, b = read_span(section["intervalMetres"], lo, hi)
            require(a < b and section["structure"] not in ("", "None") and section["sourceId"],
                    "Invalid mapped structure")
            source_sections.add((section["structure"], section["sourceId"]))
            exclusions.append((a, b))
        exclusions.extend(read_span((c["startChainage"], c["endChainage"]), lo, hi)
                          for c in row["crossingContacts"])
        previous = hi
        boundaries.add(hi)
    require(previous == end and set(checkpoints) <= boundaries, "A window boundary or checkpoint is missing")

    protected = merge_spans((max(start, lo - SCREEN_MARGIN_M), min(end, hi + SCREEN_MARGIN_M))
                            for lo, hi in exclusions)
    candidates = [{"windowId": label, "intervalMetres": span}
                  for label, lo, hi in blocked for span in between_spans(lo, hi, protected)]
    return {
        "schemaVersion": 1, "kind": "offline-calgary-exposed-subwindow-screen",
        "productionReady": False, "collisionReady": False, "roadSurfaceVerified": False,
        "batchManifestSha256": batch_hash, "gradeManifestSha256": batch["gradeManifestSha256"],
        "candidateContentSha256": batch["candidateContentSha256"], "intervalMetres": [start, end],
        "checkpointsInIntervalMetres": checkpoints, "screenMarginMetres": SCREEN_MARGIN_M,
        "blockedWindowMetres": math.fsum(hi - lo for _, lo, hi in blocked),
        "remainingMetresWithinBlockedWindows": math.fsum(b - a for row in candidates for a, b in [row["intervalMetres"]]),
        "distinctMappedSectionsByType": {kind: sum(t == kind for t, _ in source_sections)
                                        for kind in sorted({t for t, _ in source_sections})},
        "protectedSpans": protected, "candidateSubwindows": candidates,
        **({"crossingWindows": crossing_windows} if include_unresolved_crossings else {}),
        "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "limitations": ["The screen rules out mapped structure, crossing and flagged grade intervals with padding.",
                        "Candidates need full-width ground and support checks and verified entry and exit joins.",
                        "An unknown or unmapped structure is not ruled out; no terrain is cut or road emitted."],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--batch", type=Path, required=True)
    parser.add_argument("--batch-sha256", required=True)
    parser.add_argument("--grade", type=Path, required=True, help="The build's first-release/estimated-grade directory")
    parser.add_argument("--include-unresolved-crossings", action="store_true",
                        help="Also screen generated windows blocked by known structure crossings")
    parser.add_argument("--output", type=Path, required=True, help="New worklist JSON outside the runtime and inputs")
    args = parser.parse_args()
    batch, grade, output = (p.resolve() for p in (args.batch, args.grade, args.output))
    require(output.parent.is_dir() and all(not output.is_relative_to(p) for p in (batch, grade))
            and (not output.is_relative_to(ROOT) or output.is_relative_to(ROOT / "artifacts/temp")),
            "Choose a new offline worklist file outside the inputs")
    result = screen_batch(batch, args.batch_sha256, grade, include_unresolved_crossings=args.include_unresolved_crossings)
    raw = encode(result)
    with output.open("xb") as stream:
        stream.write(raw)
    print(json.dumps({"sha256": sha(raw), "candidateSubwindows": len(result["candidateSubwindows"]),
                      "remainingMetresWithinBlockedWindows": result["remainingMetresWithinBlockedWindows"]}))
