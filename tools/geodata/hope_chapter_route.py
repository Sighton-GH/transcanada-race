"""Build the offline Horseshoe Bay–Hope route index input, without collision authority."""

import argparse
import bisect
import math
from pathlib import Path
import subprocess

from pyproj import Geod

from audit_first_release import read_checked
from compile_calgary_road_window import FLAGS, profile_rows, road_support
from compile_cypress_preview import point_at
from compile_world import atomic_write
from package_refined_overlays import DATA, ROOT, encode, require, sha
from plan_hope_release import CHECKPOINT_SPACING_M, FINISH_SOURCE_ID, HOPE_ROADS, HOPE_ROADS_SHA, hope_finish
from sample_copc_road_window import require_offline
from structure_requests import candidate


GRADE_SHA = "e1a9a616826b5214b951c2149588b34e4065d886adcf15dab46be79867f90221"
PROFILE_SHA = "370c2609eb3e6dc390395cbe126dc7f1eaea20e866a939a5b6eee6d6cb1d8ef3"
OPENING_SHA = "a68dad2507fa9655fe95d8adb2f6e0d63a998a9bc6faea99bc047980e86ec461"
RUNOUT_SOURCE_ID = "NRN_BC_14_0_ROADSEG:ba12fc14968311d99c9f000ea65e52d8:2186:0"
DOUGLAS_SOURCE_ID = "NRN_BC_14_0_ROADSEG:545a70fa968311d99c9f000ea65e52d8:236681:0"
RUNOUT_M = 90


def chapter_finish(source, roads):
    finish = hope_finish(source, roads)
    by_id = {f["properties"]["sourceId"]: f for f in roads["features"]}
    runout, street = by_id[RUNOUT_SOURCE_ID], by_id[DOUGLAS_SOURCE_ID]
    section, = [s for s in source["sourceSections"] if s["sourceId"] == RUNOUT_SOURCE_ID]
    coords = source["points"][section["startVertex"]:section["endVertex"] + 1]
    require(section["startChainage"] == finish["chainageMetres"]
            and section["endChainage"] >= finish["chainageMetres"] + RUNOUT_M
            and section["structure"] == "None" and not section["reversed"]
            and runout["properties"]["L_STNAME_C"] == runout["properties"]["R_STNAME_C"] == "Water Avenue"
            and runout["geometry"]["coordinates"] == [p[:2] for p in coords]
            and street["properties"]["L_STNAME_C"] == street["properties"]["R_STNAME_C"] == "Douglas Street"
            and street["geometry"]["coordinates"][0] == coords[0][:2] == finish["sourceCoordinates"],
            "The Douglas Street junction and Water Avenue runout must meet the canonical finish")
    return finish


def audit_scale(points):
    geod = Geod(ellps="WGS84")
    distances, worst = [], 0
    for a, b in zip(points, points[1:]):
        distance = geod.inv(a["lon"], a["lat"], b["lon"], b["lat"])[2]
        delta = b["chainage"] - a["chainage"]
        require(0 < delta <= 500 and distance > 0 and abs(delta - distance) <= .005 * distance,
                f"Invalid local scale or gap at {a['chainage']} m")
        distances.append(distance)
        worst = max(worst, abs(delta - distance) / distance)
    return {"geodesicMetres": math.fsum(distances), "maximumSegmentRelativeError": worst}


def chapter_points(rows, sections, scoring, cap):
    # Clip inside the final NRN segment. Keep all interior knots and the
    # downstream lane/structure convention used by the road mesh compiler.
    stop = bisect.bisect_left([row[2] for row in rows], cap)
    require(0 < stop < len(rows), "Grade misses the end of the runout")
    support = road_support(rows[:stop + 1], sections, 0, cap)
    axis = [p["chainage"] for p in support]
    knot = bisect.bisect_left(axis, scoring)
    require(axis[0] == 0 and knot > 0 and axis[knot] == scoring
            and support[knot - 1]["sourceId"] == FINISH_SOURCE_ID
            and all(p["sourceId"] == RUNOUT_SOURCE_ID and p["structure"] == "road" for p in support[knot:]),
            "Grade misses the Water Avenue scoring knot or runout")
    return [*support[:-1], point_at(support, axis, cap)]


def compile_chapter(grade_dir, output, grade_sha=GRADE_SHA):
    grade_dir, output = map(require_offline, (grade_dir, output))
    require(output.parent.is_dir() and not output.exists() and not output.is_relative_to(grade_dir),
            "Choose a fresh offline directory outside the input")
    grade = read_checked(grade_dir, "manifest.json", grade_sha)
    source, route_hash = candidate("ottawa-v2")
    require(grade["candidateContentSha256"] == route_hash and grade["kind"] == "offline-first-release-estimated-road-profile"
            and grade["productionReady"] is grade["roadSurfaceVerified"] is False, "Wrong Hope grade source")
    finish = chapter_finish(source, read_checked(DATA, HOPE_ROADS, HOPE_ROADS_SHA, compressed=True))
    scoring = finish["chainageMetres"]
    cap = scoring + RUNOUT_M
    rows, sections, tiles = profile_rows(grade_dir, grade, 0, cap)
    # Rebuilding the Calgary compiler changes its manifest digest. Still
    # require the identical decoded grade, datum and source lineage for Hope.
    require(sha(encode([rows, sections, grade["verticalTransformation"], route_hash])) == PROFILE_SHA,
            "Hope road profile or source lineage changed")
    points = chapter_points(rows, sections, scoring, cap)
    stations = {p["chainage"] for p in points}
    checkpoints = list(range(CHECKPOINT_SPACING_M, int(scoring) + 1, CHECKPOINT_SPACING_M))
    vertices = [p[2] for p in source["points"] if p[2] <= cap]
    require(set(vertices + checkpoints) <= stations, "Lost a canonical vertex or checkpoint")
    # Share the opening coordinate frame only. The pilot's local road fits
    # still need reconciliation with this corridor's estimated grade.
    opening = read_checked(ROOT / "public/world", f"route-{OPENING_SHA[:16]}.json", OPENING_SHA)
    route = {**FLAGS, "id": "nrn-bc-hope-offline-v1", "title": "Horseshoe Bay to Hope · offline route only",
             "fullRouteComplete": False, "origin": opening["origin"], "points": points,
             "sourceIds": sorted({p["sourceId"] for p in points}),
             "elevationStatus": "Estimated WGS84 ellipsoidal road profile. Collision and fitted surfaces unverified.",
             "chapterFinish": {"kind": "hope-water-avenue", "scoringChainageM": scoring}}
    raw = encode(route)
    archive = subprocess.check_output(["gzip", "-n", "-9", "-c"], input=raw)
    report = {**FLAGS, "kind": "offline-hope-chapter-route", "canonicalRouteSha256": route_hash,
              "gradeManifestSha256": grade_sha, "profileSha256": PROFILE_SHA, "hopeRoadsSha256": HOPE_ROADS_SHA,
              "openingFrameSourceSha256": OPENING_SHA,
              "route": {"id": route["id"], "path": "route.json", "sha256": sha(raw), "bytes": len(raw)},
              "archive": {"path": "route.json.gz", "sha256": sha(archive), "bytes": len(archive)},
              "gradeTileCount": len(tiles), "canonicalVertexCount": len(vertices), "stationCount": len(points),
              "sourceCount": len(route["sourceIds"]), "checkpointMetres": checkpoints,
              "scoringLine": finish, "crossStreetSourceId": DOUGLAS_SOURCE_ID, "runoutSourceId": RUNOUT_SOURCE_ID,
              "intervalMetres": [0, cap], "runoutMetres": RUNOUT_M, **audit_scale(points),
              "attribution": ["Adapted from Statistics Canada, National Road Network, British Columbia edition 14.0. "
                              "This does not constitute an endorsement by Statistics Canada of this product.",
                              *dict.fromkeys(grade["attribution"])],
              "verticalTransformation": grade["verticalTransformation"],
              "limitations": ["Lane-based width and grade are estimates. No collision, support or drivability proof.",
                              "Local measured fits and structure geometry require separate integration."]}
    output.mkdir()
    atomic_write(output / "route.json", raw)
    atomic_write(output / "route.json.gz", archive)
    atomic_write(output / "report.json", encode(report))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grade", type=Path, required=True)
    parser.add_argument("--grade-sha256", default=GRADE_SHA)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    print(encode(compile_chapter(args.grade, args.output, args.grade_sha256)).decode(), end="")
