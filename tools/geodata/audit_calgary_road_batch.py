"""Generate and audit contiguous Calgary mesh windows without publishing collision."""

import argparse
import bisect
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
from subprocess import CalledProcessError

from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_first_release import read_checked, release_crossings, select_blockers
from compile_calgary_road_window import FLAGS, MAX_WINDOW_M, compile_window, profile_rows
from compile_world import atomic_write
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


MAX_WINDOWS = 2048
EDGE_TOLERANCE_M = .002


def partition_windows(start, end, checkpoints):
    cuts = [start, *(s for s in checkpoints if start < s < end), end]
    require(all(a < b for a, b in zip(cuts, cuts[1:])), "Unordered checkpoint boundaries")
    spans = []
    for left, right in zip(cuts, cuts[1:]):
        # Balance the windows between checkpoint boundaries without rounding a station.
        count = math.ceil((right - left) / MAX_WINDOW_M)
        require(len(spans) + count <= MAX_WINDOWS, "Too many road windows")
        bounds = [left, *(left + (right - left) * (i / count) for i in range(1, count)), right]
        spans.extend((a, a + (b - a) / 2, b) for a, b in zip(bounds, bounds[1:]))
    return spans


def mesh_edge(folder, ref, station, start):
    name = f"road-{ref['sha256']}.json.gz"
    key = "startChainage" if start else "endChainage"
    require(ref["path"] == name and ref[key] == station, "Wrong road edge address or chainage")
    tile = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
    require(tile["kind"] == "offline-estimated-road-mesh-tile" and all(tile[k] == v for k, v in FLAGS.items())
            and tile[key] == station and tile["surface"]["kind"] == "road", "Wrong road edge tile")
    lat, lon, h = (tile["origin"][k] for k in ("lat", "lon", "height"))
    require(all(map(finite, (lat, lon, h))) and abs(lat) <= 90 and abs(lon) <= 180, "Invalid road edge frame")
    positions = tile["surface"]["positions"]
    edge = positions[:6] if start else positions[-6:]
    require(len(positions) >= 12 and len(positions) % 6 == 0 and all(map(finite, edge)), "Invalid road edge vertices")
    frame = Transformer.from_pipeline(f"+proj=topocentric +ellps=WGS84 +lat_0={lat} +lon_0={lon} +h_0={h}")
    return [frame.transform(e, n, u, direction=TransformDirection.INVERSE, errcheck=True)
            for e, u, n in (edge[:3], edge[3:])]


def summarize_window(index, span, sections, build, output, cache, *, structure_contacts=()):
    start, seam, end = span
    label = f"window-{index:04d}"
    structures = [{"sourceId": p["sourceId"], "structure": p["structure"],
                   "intervalMetres": [max(start, p["startChainage"]), min(end, p["endChainage"])]}
                  for p in sections if p["structure"] != "None"]
    base = {"id": label, "intervalMetres": [start, end], "sourceIds": list(dict.fromkeys(p["sourceId"] for p in sections)),
            "edgeSourceIds": [sections[0]["sourceId"], sections[-1]["sourceId"]],
            "structureIntervals": structures}
    if structures:
        return {**base, "meshStatus": "BLOCKED", "blockReason": "mapped-structure",
                "crossingContacts": list(structure_contacts)}, None, False
    folder = output / label
    try:
        compiled = compile_window(build, folder, cache, start, seam, end)
        report = read_checked(folder, "manifest.json", compiled["manifestSha256"])
        require(report["kind"] == "offline-estimated-road-mesh-window"
                and (report["startChainageMetres"], report["seamChainageMetres"], report["endChainageMetres"]) == span
                and report["researchRoadMeshMetres"] == end - start
                and all(report[k] == v for k, v in FLAGS.items()), "Unexpected audited road window")
        left, right = report["tiles"]
        edges = (mesh_edge(folder, left, start, True), mesh_edge(folder, right, end, False))
    except CalledProcessError as error:
        return {**base, "meshStatus": "FAILED", "error": f"Road geometry command exited {error.returncode}"}, None, False
    except FileNotFoundError as error:
        return {**base, "meshStatus": "FAILED", "error": f"Missing input: {Path(error.filename).name}"}, None, False
    except ValueError as error:
        return {**base, "meshStatus": "FAILED", "error": str(error)}, None, False
    terrain = report["terrainComparison"]
    result = {
        **base, "meshStatus": "GENERATED", "reportPath": f"{label}/manifest.json",
        "reportSha256": compiled["manifestSha256"],
        "internalSeamGapMetres": report["roadSeamGapMetres"],
        "foldedTriangles": report["reversedOrDegenerateRoadTriangles"], "crossingContacts": report["crossingContacts"],
        "gradeReviewWindows": report["gradeReviewWindows"],
        "terrainComparison": {k: v for k, v in terrain.items() if k not in ("samples", "frameOrigin")},
    }
    return result, edges, compiled["meshCacheHit"]


def join_report(before, after, left, right):
    station = before["intervalMetres"][1]
    require(station == after["intervalMetres"][0], "Noncontiguous audit windows")
    result = {"chainageMetres": station, "before": before["id"], "after": after["id"],
              "sourceIds": list(dict.fromkeys((before["edgeSourceIds"][1], after["edgeSourceIds"][0])))}
    if left is None or right is None:
        return {**result, "status": "NOT RUN", "maximumEdgeGapMetres": None}
    gap = max(math.dist(a, b) for a, b in zip(left[1], right[0], strict=True))
    return {**result, "status": "FAIL" if gap > EDGE_TOLERANCE_M else "PASS", "maximumEdgeGapMetres": gap}


def audit_batch(build, output, cache, interval=None, jobs=2):
    build, output, cache = map(require_offline, (build, output, cache))
    require(output.parent.is_dir() and not output.exists(), "Choose a new batch output directory")
    require(all(a != b and a not in b.parents and b not in a.parents
                for a, b in ((output, build), (output, cache), (build, cache))), "Separate build, output and cache directories")
    require(type(jobs) is int and 1 <= jobs <= 4, "Use one to four offline mesh processes")
    folder = build / "first-release"
    grade_dir = folder / "estimated-grade"
    release_raw = (folder / "manifest.json").read_bytes()
    release = json.loads(release_raw)
    grade_raw = (grade_dir / "manifest.json").read_bytes()
    grade = json.loads(grade_raw)
    length = release["sourceLengthMetres"]
    require(release["kind"] == "offline-first-release-source-manifest"
            and grade["kind"] == "offline-first-release-estimated-road-profile"
            and release["schemaVersion"] == grade["schemaVersion"] == 1
            and release["productionReady"] is grade["productionReady"] is grade["roadSurfaceVerified"] is False
            and grade["releaseManifestSha256"] == sha(release_raw) and grade["sourceLengthMetres"] == length
            and grade["candidateContentSha256"] == release["candidateContentSha256"]
            and grade["checkpoints"] == release["checkpoints"] and finite(length), "Mismatched Calgary source and grade")
    start, end = interval if interval is not None else (0, length)
    require(all(map(finite, (start, end))) and 0 <= start < end <= length, "Invalid Calgary batch interval")
    checkpoints = [row["chainageMetres"] for row in release["checkpoints"]]
    require(checkpoints == list(range(25000, int(length) + 1, 25000)), "Unexpected Calgary checkpoint schedule")
    spans = partition_windows(start, end, checkpoints)
    _, source_sections, _ = profile_rows(grade_dir, grade, start, end)
    starts = [s["startChainage"] for s in source_sections]
    contacts, _ = release_crossings(folder, release, start, end)

    def run(item):
        index, span = item
        lo, _, hi = span
        sections = source_sections[bisect.bisect_right(starts, lo) - 1:bisect.bisect_left(starts, hi)]
        return summarize_window(index, span, sections, build, output, cache,
                                structure_contacts=select_blockers(contacts, start, end, lo, hi))

    output.mkdir()
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        finished = list(pool.map(run, enumerate(spans)))
    windows, edges, hits = zip(*finished, strict=True)
    joins = [join_report(a, b, e, f) for a, b, e, f in zip(windows[:-1], windows[1:], edges[:-1], edges[1:], strict=True)]
    mesh_counts = dict(Counter(w["meshStatus"] for w in windows))
    seam_counts = dict(Counter(j["status"] for j in joins))
    metres = math.fsum(w["intervalMetres"][1] - w["intervalMetres"][0]
                       for w in windows if w["meshStatus"] == "GENERATED")
    manifest = {
        **FLAGS, "kind": "offline-calgary-road-mesh-batch-audit",
        "candidateContentSha256": release["candidateContentSha256"], "gradeManifestSha256": sha(grade_raw),
        "intervalMetres": [start, end], "sourceLengthMetres": length, "checkpointsInIntervalMetres":
        [s for s in checkpoints if start <= s <= end], "auditedIntervalMetres": end - start,
        "generatedWindowChainageMetres": metres, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "meshCounts": mesh_counts, "interWindowEdgeToleranceMetres": EDGE_TOLERANCE_M,
        "interWindowSeamCounts": seam_counts, "windows": windows, "interWindowSeams": joins,
        "attribution": grade["attribution"],
        "limitations": ["Generated window chainage counts emitted research meshes, including meshes with unresolved findings.",
                        "Windows containing mapped or unrecognized structures are blocked before ordinary road compilation.",
                        "The seam check compares both exported road edges in a common Earth-centred frame. It does not certify collision, terrain, turns or lane continuity.",
                        "Every emitted window uses estimated pavement. Ground observations remain separate and do not supply a missing deck or tunnel surface.",
                        "The audit does not resolve permitted turns; the source worklists retain turn blockers."],
    }
    raw = encode(manifest)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "generatedWindowChainageMetres": metres, "meshCounts": mesh_counts,
            "interWindowSeamCounts": seam_counts, "meshCacheHits": sum(hits)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("calgary-build", "output", "cache"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--interval", type=float, nargs=2, metavar=("START_M", "END_M"))
    parser.add_argument("--jobs", type=int, default=2, help="Local mesh command concurrency, 1 to 4")
    args = parser.parse_args()
    print(json.dumps(audit_batch(args.calgary_build, args.output, args.cache, args.interval, args.jobs)))
