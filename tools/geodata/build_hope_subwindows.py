"""Batch the existing road and clearance compilers over screened Hope subwindows."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from math import fsum
from pathlib import Path
from subprocess import CalledProcessError

from audit_first_release import read_checked
from compile_calgary_exposed_fixture import compile_exposed_fixture
from compile_calgary_road_window import FLAGS, compile_window
from compile_world import atomic_write
from fit_approach_ground import ApproachCutLimitError
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


MIN_REBUILD_METRES = 32


def recovery_intervals(interval, conflicts):
    """Partition every metre of the original window using the failed face stations."""
    start, end = interval
    joined = []
    for lo, hi in conflicts:
        require(start <= lo < hi <= end and (not joined or lo >= joined[-1][0]),
                "Unexpected cut conflict interval")
        if joined and lo <= joined[-1][1]:
            joined[-1][1] = max(joined[-1][1], hi)
        else:
            joined.append([lo, hi])
    require(joined, "Missing failed cut faces")
    cursor = start
    for lo, hi in joined:
        if cursor < lo:
            yield [cursor, lo], None if lo - cursor >= MIN_REBUILD_METRES else "short-clear-fragment"
        yield [lo, hi], "over-limit-parent-faces"
        cursor = hi
    if cursor < end:
        yield [cursor, end], None if end - cursor >= MIN_REBUILD_METRES else "short-clear-fragment"


def selected_subwindows(plan, interval, *, crossings_only=False):
    require(plan["kind"] == "offline-hope-release-worklist" and plan["productionReady"] is False
            and finite(interval[0]) and finite(interval[1])
            and plan["intervalMetres"][0] <= interval[0] < interval[1] <= plan["intervalMetres"][1],
            "Invalid Hope worklist or build interval")
    crossing_ids = {window["windowId"] for window in plan.get("crossingWindows", ())}
    require(not crossings_only or crossing_ids, "Crossing-only builds need a Hope plan with crossing windows")
    selected = []
    previous = 0
    for index, row in enumerate(plan["exposedSubwindows"]):
        lo, hi = row["intervalMetres"]
        seam = row["seamMetres"]
        require(finite(lo) and finite(seam) and finite(hi) and previous <= lo < seam < hi <= plan["intervalMetres"][1],
                "Invalid or overlapping Hope subwindow")
        previous = hi
        if interval[0] <= lo and hi <= interval[1] and (not crossings_only or row["windowId"] in crossing_ids):
            selected.append((index, row))
    return selected


def build_subwindows(plan_path, plan_sha, build, cache, output, interval, jobs, *, recover_cuts=False,
                     crossings_only=False):
    plan_path, build, cache, output = map(require_offline, (plan_path, build, cache, output))
    require(type(jobs) is int and 1 <= jobs <= 4 and output.parent.is_dir() and not output.exists()
            and all(not output.is_relative_to(p) and not p.is_relative_to(output) for p in (plan_path, build, cache)),
            "Use one to four workers and a fresh offline output separate from all inputs")
    plan = read_checked(plan_path.parent, plan_path.name, plan_sha)
    selected = selected_subwindows(plan, interval, crossings_only=crossings_only)
    require(selected, "No complete subwindows within the requested interval")
    grade = read_checked(build / "first-release/estimated-grade", "manifest.json", plan["gradeManifestSha256"])
    require(grade["candidateContentSha256"] == plan["candidateContentSha256"], "Worklist and road profile disagree")
    output.mkdir()

    def compile_span(row, target):
        lo, hi = row["intervalMetres"]
        target.mkdir()
        result = {"id": target.name, **row}
        try:
            road = compile_window(build, target / "road", cache, lo, row["seamMetres"], hi)
            candidate = compile_exposed_fixture(build, target / "road", road["manifestSha256"], target / "candidate",
                                               expected_window=([lo, hi], plan["candidateContentSha256"],
                                                                plan["gradeManifestSha256"]))
        except ApproachCutLimitError as error:
            result.update(status="REJECTED", reason="full-width-cut-limit", requiredCutMetres=error.required_m)
            if recover_cuts:
                result["roadManifestSha256"] = road["manifestSha256"]
                result["cutConflictIntervalsMetres"] = error.conflict_intervals
            return result
        except (ValueError, FileNotFoundError, CalledProcessError) as error:
            return {**result, "status": "FAILED", "reason": str(error)}
        return {**result, "status": "BUILT", "roadManifestSha256": road["manifestSha256"],
                "candidateManifestSha256": candidate["manifestSha256"]}

    def run(item):
        index, row = item
        label = f"span-{index:04d}"
        result = compile_span(row, output / label)
        if not recover_cuts or result.get("reason") != "full-width-cut-limit":
            return result
        trials = []
        for i, (bounds, reason) in enumerate(recovery_intervals(row["intervalMetres"], result["cutConflictIntervalsMetres"])):
            fragment = f"{label}-part-{i:02d}"
            if reason is None:
                trials.append(compile_span({**row, "intervalMetres": bounds, "seamMetres": sum(bounds) / 2}, output / fragment))
            else:
                trials.append({"id": fragment, "intervalMetres": bounds, "status": "NOT RUN", "reason": reason})
        result["cutRecovery"] = trials
        return result

    with ThreadPoolExecutor(max_workers=jobs) as pool:
        outcomes = list(pool.map(run, selected))
    report = {**FLAGS, "kind": "offline-hope-subwindow-batch", "worklistSha256": plan_sha,
              "intervalMetres": list(interval), "windows": outcomes,
              "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0}
    if crossings_only:
        report["crossingsOnly"] = True
    if recover_cuts:
        rebuilt = [part["intervalMetres"] for w in outcomes for part in w.get("cutRecovery", ()) if part["status"] == "BUILT"]
        report["cutRecovery"] = {
            "minimumRebuildMetres": MIN_REBUILD_METRES,
            "rebuiltMetres": fsum(hi - lo for lo, hi in rebuilt),
        }
    raw = encode(report)
    atomic_write(output / "manifest.json", raw)
    return {"manifestSha256": sha(raw), "counts": {status: sum(w["status"] == status for w in outcomes)
                                                  for status in ("BUILT", "REJECTED", "FAILED")}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("plan", "build", "cache", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--plan-sha256", required=True)
    parser.add_argument("--interval", nargs=2, type=float, required=True)
    parser.add_argument("--jobs", type=int, default=2)
    parser.add_argument("--recover-cuts", action="store_true", help="Rebuild open spans between over-limit faces")
    parser.add_argument("--crossings-only", action="store_true", help="Build subwindows from newly screened crossing windows")
    args = parser.parse_args()
    print(encode(build_subwindows(args.plan, args.plan_sha256, args.build, args.cache, args.output,
                                  args.interval, args.jobs, recover_cuts=args.recover_cuts,
                                  crossings_only=args.crossings_only)).decode(), end="")
