"""List the nearest source blockers on the Horseshoe Bay to Calgary candidate."""

import argparse
from collections import defaultdict
import gzip
import io
import json
from pathlib import Path
import re

from package_refined_overlays import encode, finite, require, sha


BLOCKER_GROUP = {
    "covered-road-lower-surface-unobserved": "structureHeight",
    "missing-deck-or-covered-road-height": "structureHeight",
    "structure-crossing-height-unverified": "structureHeight",
    "structure-overlap-height-unverified": "structureHeight",
    "excerpt-road-profile-reconciliation-required": "observedRoadDiscrepancy",
    "missing-road-height": "roadHeight",
    "permitted-turns-unverified": "permittedTurns",
    "ground-seam-mismatch": "seams",
    "road-seam-mismatch": "seams",
    "unverified-road-seam": "seams",
}
MAX_INPUT_BYTES = 16 * 1024 * 1024


def read_checked(folder, name, digest, expected_bytes=None, compressed=False, *, max_expanded_bytes=MAX_INPUT_BYTES):
    require(isinstance(digest, str) and re.fullmatch("[a-f0-9]{64}", digest), "Invalid source digest")
    with (folder / name).open("rb") as stream:
        raw = stream.read(MAX_INPUT_BYTES + 1)
    require(len(raw) <= MAX_INPUT_BYTES and (expected_bytes is None or expected_bytes == len(raw))
            and sha(raw) == digest, f"Bad source artifact: {name}")
    if compressed:
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
            raw = stream.read(max_expanded_bytes + 1)
        require(len(raw) <= max_expanded_bytes, f"Expanded source artifact exceeds the audit bound: {name}")
    return json.loads(raw)


def select_blockers(rows, start, end, report_start, report_end):
    for row in rows:
        lo, hi = row["startChainage"], row["endChainage"]
        require(finite(lo) and finite(hi) and 0 <= lo <= hi
                and isinstance(row["code"], str) and isinstance(row["sourceId"], str), "Invalid blocker")
        clipped_lo, clipped_hi = max(lo, start, report_start), min(hi, end, report_end)
        if clipped_lo < clipped_hi or lo == hi == clipped_lo == clipped_hi:
            yield {**row, "startChainage": clipped_lo, "endChainage": clipped_hi}


def terrain_status(folder, release):
    path = folder / "terrain-plan.json"
    if not path.exists():
        return {"status": "not-planned"}
    raw = path.read_bytes()
    plan = json.loads(raw)
    require(plan["schemaVersion"] == 1 and plan["kind"] == "offline-mrdem-terrain-plan"
            and plan["candidateContentSha256"] == release["candidateContentSha256"]
            and plan["approachSha256"] == release["approach"]["sha256"], "Wrong terrain plan for the source route")
    result = {"status": "planned-not-meshed", "nativeBlocks": len(plan["blocks"]),
              "plannedGroundPatches": len(plan["patches"]), "source": plan["source"]}
    path = folder / "terrain/manifest.json"
    if path.exists():
        manifest = json.loads(path.read_bytes())
        require(manifest["schemaVersion"] == 1 and manifest["kind"] == "offline-first-release-terrain-manifest"
                and manifest["productionReady"] is False and manifest["planSha256"] == sha(raw),
                "Wrong terrain manifest for the source route")
        result.update(status="offline-meshes-listed", listedGroundPatches=len(manifest["patches"]))
    return result


def release_crossings(folder, release, start, end):
    ref = release.get("structureCrossings")
    if ref is None:
        return [], {"status": "not-scanned-at-provincial-level"}
    name = f"crossings-{ref['sha256']}.json"
    require(ref["path"] == name, "Invalid provincial structure scan address")
    scan = read_checked(folder, name, ref["sha256"], ref["bytes"])
    version = scan["schemaVersion"]
    require(type(version) is int and version in (1, 2) and scan["kind"] == "offline-first-release-structure-crossings"
            and scan["productionReady"] is False and scan["candidateContentSha256"] == release["candidateContentSha256"]
            and scan["approachSha256"] == release["approach"]["sha256"]
            and scan["highwayEndChainageMetres"] == release["highwayEndChainageMetres"]
            and scan["sourceLengthMetres"] == release["sourceLengthMetres"]
            and isinstance(scan["blockers"], list), "Mismatched provincial structure scan")
    points, spans = 0, 0
    for row in scan["blockers"]:
        code = row["code"]
        lo, hi = row["startChainage"], row["endChainage"]
        require(isinstance(row["structureSourceId"], str) and row["structureSourceId"]
                and finite(lo) and finite(hi) and 0 <= lo <= hi <= release["sourceLengthMetres"],
                "Invalid provincial structure contact")
        if code == "structure-crossing-height-unverified" and lo == hi:
            points += 1
        elif version == 2 and code == "structure-overlap-height-unverified" and lo < hi:
            spans += 1
        else:
            raise ValueError("Invalid provincial structure contact")
    for key, count in [("pointContacts", points)] + ([("overlapSpans", spans)] if version == 2 else []):
        require(type(scan.get(key)) is type(ref.get(key)) is int and scan[key] == ref[key] == count,
                "Mismatched provincial structure scan counts")
    rows = list(select_blockers(scan["blockers"], 0, release["sourceLengthMetres"], start, end))
    window_points = sum(row["code"] == "structure-crossing-height-unverified" for row in rows)
    summary = {"status": "offline-structure-contacts" if version == 2 else "offline-point-contacts",
               "sha256": ref["sha256"], "pointContactsInWindow": window_points}
    if version == 2:
        summary["overlapSpansInWindow"] = len(rows) - window_points
    return rows, summary


def contact_key(row):
    return row["structureSourceId"], row["startChainage"], row["endChainage"]


def audit(build, start=0, end=None, limit=5):
    folder = build / "first-release"
    raw = (folder / "manifest.json").read_bytes()
    release = json.loads(raw)
    require(release["schemaVersion"] == 1 and release["kind"] == "offline-first-release-source-manifest"
            and release["productionReady"] is False, "Not a Calgary source build")
    branch, finish = release["highwayEndChainageMetres"], release["sourceLengthMetres"]
    end = finish if end is None else end
    require(all(finite(v) for v in (branch, finish, start, end)) and 0 < branch < finish
            and 0 <= start < end <= finish, "Audit window must lie within the Calgary source route")
    require(type(limit) is int and 1 <= limit <= 100, "Limit must be between 1 and 100")
    candidates, previous = [], 0
    for ref in release["highwayPrefix"]:
        lo, hi = ref["startChainage"], ref["endChainage"]
        digest = ref["worklistSha256"]
        name = f"work-{digest}.json"
        require(ref["worklist"] == f"../national/{name}" and finite(lo) and finite(hi)
                and lo == previous < hi <= branch, "Invalid highway worklist window")
        previous = hi
        if hi < start or lo > end:
            continue
        work = read_checked(build / "national", name, digest)
        require(work["schemaVersion"] == 1 and work["kind"] == "offline-world-tile-worklist"
                and work["productionReady"] is work["collisionReady"] is False
                and work["id"] == ref["id"] and work["startChainage"] == lo and work["endChainage"] >= hi,
                "Mismatched highway worklist")
        candidates.extend(select_blockers(work["blockers"], lo, hi, start, end))
    require(previous == branch, "Highway worklists do not reach the Calgary branch")
    if end >= branch:
        ref = release["approach"]
        name = f"approach-{ref['sha256']}.json.gz"
        require(ref["path"] == name, "Invalid Calgary approach address")
        approach = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
        require(approach["schemaVersion"] == 1 and approach["kind"] == "offline-calgary-approach"
                and approach["productionReady"] is approach["roadSurfaceVerified"] is False
                and approach["points"][0][2] == branch and approach["points"][-1][2] == finish,
                "Mismatched Calgary approach")
        candidates.extend(select_blockers(approach["blockers"], branch, finish, start, end))

    contacts, structure_scan = release_crossings(folder, release, start, end)
    if contacts:
        # Prefer the provincial owner and omit municipal points already described by the same source span.
        matches = {contact_key(row) for row in contacts if row["code"] == "structure-crossing-height-unverified"}
        spans = defaultdict(list)
        for row in contacts:
            if row["code"] == "structure-overlap-height-unverified":
                spans[row["structureSourceId"]].append((row["startChainage"], row["endChainage"]))
        candidates = [row for row in candidates if row["code"] != "structure-crossing-height-unverified"
                      or (contact_key(row) not in matches and not any(
                          lo <= row["startChainage"] == row["endChainage"] <= hi
                          for lo, hi in spans.get(row["structureSourceId"], ())))]
        candidates.extend(contacts)

    groups = defaultdict(lambda: {"records": 0, "nearest": []})
    seen = set()
    for row in sorted(candidates, key=lambda row: (row["startChainage"], row["endChainage"], row["code"], row["sourceId"])):
        key = json.dumps(row, sort_keys=True, allow_nan=False)
        if key in seen:
            continue
        seen.add(key)
        group = groups[BLOCKER_GROUP.get(row["code"], "other")]
        group["records"] += 1
        if len(group["nearest"]) < limit:
            group["nearest"].append(row)
    return {
        "schemaVersion": 1, "kind": "offline-first-release-source-audit", "productionReady": False,
        "sourceManifestSha256": sha(raw), "candidateContentSha256": release["candidateContentSha256"],
        "startChainage": start, "endChainage": end, "sourceLengthMetres": finish, "uniqueBlockerRecords": len(seen),
        "blockers": dict(sorted(groups.items())), "terrain": terrain_status(folder, release),
        "structureCrossings": structure_scan,
        "limitations": "Records, not unique roads or distance verified. Terrain status lists offline artifacts only. "
                       "No inference about playable distance or missing evidence outside the recorded worklists.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", type=Path, required=True, help="compile_world.py output with --alberta-nrn")
    parser.add_argument("--from-m", type=float, default=0, help="First route station in metres")
    parser.add_argument("--to-m", type=float, help="Last route station; defaults to the Calgary end")
    parser.add_argument("--limit", type=int, default=5, help="Maximum nearest records per group, not a cap on counts")
    args = parser.parse_args()
    print(encode(audit(args.build, args.from_m, args.to_m, args.limit)).decode(), end="")


if __name__ == "__main__":
    main()
