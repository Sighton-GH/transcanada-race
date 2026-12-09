"""Mesh a bounded Calgary grade window and compare it with intact native terrain."""

import argparse
import bisect
import json
from pathlib import Path
import subprocess

from pyproj import Transformer

from audit_first_release import read_checked, release_crossings
from compile_calgary_grade import SAMPLE_FIELDS, SPACING_M as GRADE_SPACING_M
from compile_terrain import CELL
from lidar_approach_profile import fit_exposed_approach_profile
from lidar_bridge_profile import STRUCTURE_CONTACT_SCAN, fit_bridge_profile, read_bridge_window, read_hrdem_deck_observations
from compile_world import atomic_write, cached, pack
from package_refined_overlays import ROOT, encode, finite, require, sha
from sample_copc_road_window import require_offline


FLAGS = dict(schemaVersion=1, productionReady=False, collisionReady=False, roadSurfaceVerified=False)
MAX_WINDOW_M = 2000
PATCH_MARGIN_M = 100


def profile_rows(folder, manifest, start, end):
    rows, sections, used = [], [], []
    previous = 0
    for ref in manifest["tiles"]:
        lo, hi = ref["startChainage"], ref["endChainage"]
        require(lo == previous and finite(hi) and lo < hi, "Broken profile tile chainage")
        previous = hi
        if hi <= start or lo >= end:
            continue
        name = f"grade-{ref['sha256']}.json.gz"
        require(ref["path"] == name, "Wrong grade tile address")
        tile = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
        require(tile["schemaVersion"] == 1 and tile["kind"] == "offline-estimated-road-profile-tile"
                and tile["productionReady"] is tile["roadSurfaceVerified"] is False
                and tile["sampleFields"] == SAMPLE_FIELDS
                and (tile["startChainage"], tile["endChainage"]) == (lo, hi), "Wrong grade tile")
        points = tile["samples"]
        require(len(points) == ref["sampleCount"] >= 2
                and all(len(row) == len(SAMPLE_FIELDS) and all(map(finite, row[:6])) for row in points)
                and (points[0][2], points[-1][2]) == (lo, hi)
                and all(a[2] < b[2] for a, b in zip(points, points[1:])), "Invalid grade samples")
        if rows:
            require(rows[-1] == points[0], f"Grade seam differs at {lo} m")
        rows.extend(points[1:] if rows else points)
        sections.extend(row for row in tile["sourceSections"]
                        if row["startChainage"] < end and start < row["endChainage"])
        used.append(ref)
    require(previous == manifest["sourceLengthMetres"] and rows and rows[0][2] <= start < end <= rows[-1][2],
            "Grade tiles do not cover the window")
    require(sections and sections[0]["startChainage"] <= start < end <= sections[-1]["endChainage"]
            and all(p["sourceId"] and p["startChainage"] < p["endChainage"] for p in sections)
            and all(a["endChainage"] == b["startChainage"] for a, b in zip(sections, sections[1:])),
            "Source sections do not cover the window")
    return rows, sections, used


def road_support(rows, sections, start, end):
    axis = [row[2] for row in rows]
    sources = [p["startChainage"] for p in sections]
    # A clipped endpoint can be between two knots; retain their tangent neighbors.
    first = max(0, bisect.bisect_right(axis, start) - 2)
    last = min(len(rows), bisect.bisect_left(axis, end) + 2)
    points = []
    for lon, lat, station, _, _, height, _ in rows[first:last]:
        source_index = bisect.bisect_right(sources, station) - 1
        require(source_index >= 0 and station <= sections[source_index]["endChainage"], "Missing road support source")
        source = sections[source_index]
        lanes = source.get("sourceLaneCount")
        lanes = lanes if finite(lanes) and lanes == int(lanes) and 1 <= lanes <= 8 else 2
        points.append(dict(lon=lon, lat=lat, height=height, chainage=station, sourceId=source["sourceId"],
                           width=max(7.2, min(18, lanes * 3.6 + 2)),
                           structure={"Bridge": "bridge", "Tunnel": "tunnel", "None": "road"}.get(
                               source["structure"], "unknown")))
    return points


def ground_patches(folder, manifest, plan, points):
    x, y = Transformer.from_crs(4979, 3979, always_xy=True).transform(
        [p["lon"] for p in points], [p["lat"] for p in points], errcheck=True)
    west, north = plan["northwestPixelCentre"]
    intervals = plan["patchIntervals"]
    require(plan["nativeSpacingMetres"] == manifest["nativeSpacingMetres"] == CELL
            and intervals == manifest["patchIntervals"] and type(intervals) is int and 1 <= intervals <= 128,
            "Invalid native terrain spacing")
    require([(p["row"], p["column"]) for p in manifest["patches"]] ==
            sorted({(p["row"], p["column"]) for p in plan["patches"]}), "Terrain manifest does not cover the planned patches")
    side = intervals * CELL
    min_x, max_x = min(x) - PATCH_MARGIN_M, max(x) + PATCH_MARGIN_M
    min_y, max_y = min(y) - PATCH_MARGIN_M, max(y) + PATCH_MARGIN_M
    meshes, used = [], []
    for ref in manifest["patches"]:
        r, c = ref["row"], ref["column"]
        x0, y1 = west + c * side, north - r * side
        if x0 > max_x or x0 + side < min_x or y1 - side > max_y or y1 < min_y:
            continue
        name = f"ground-{ref['sha256']}.json.gz"
        require(ref["path"] == name, "Wrong ground patch address")
        data = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
        mesh = data["surface"]
        require(data["schemaVersion"] == 1 and data["kind"] == "offline-mrdem-ground-patch"
                and data["productionReady"] is data["roadSurfaceVerified"] is False
                and data["pixelWindowSha256"] == ref["pixelWindowSha256"] and (data["row"], data["column"]) == (r, c)
                and mesh["kind"] == "terrain" and len(mesh["positions"]) == (intervals + 1)**2 * 3
                and len(mesh["indices"]) == intervals**2 * 6, "Wrong ground patch")
        meshes.append({"origin": data["origin"], "surface": {"positions": mesh["positions"], "indices": mesh["indices"]}})
        used.append(ref)
    return meshes, used


def compile_window(build, output, cache, start, seam, end, *, lidar_bridge_window=None, lidar_approach_window=None,
                   hrdem_bridge_deck=False):
    build, output, cache = map(require_offline, (build, output, cache))
    require(all(map(finite, (start, seam, end))) and 0 <= start < seam < end <= start + MAX_WINDOW_M,
            "Provide ordered start, seam and end chainages in a window of at most 2000 m")
    require(output.parent.is_dir() and not output.exists(), "Choose a new offline road window output")
    require(all(output != path and output not in path.parents and path not in output.parents
                for path in (cache, build)), "Output, build and cache must be separate directories")
    folder = build / "first-release"
    grade_dir, terrain_dir = folder / "estimated-grade", folder / "terrain"
    release_raw = (folder / "manifest.json").read_bytes()
    grade_raw = (grade_dir / "manifest.json").read_bytes()
    terrain_raw = (terrain_dir / "manifest.json").read_bytes()
    plan_raw = (folder / "terrain-plan.json").read_bytes()
    release, grade, terrain, plan = map(json.loads, (release_raw, grade_raw, terrain_raw, plan_raw))
    require(release["kind"] == "offline-first-release-source-manifest"
            and grade["kind"] == "offline-first-release-estimated-road-profile"
            and terrain["kind"] == "offline-first-release-terrain-manifest"
            and plan["kind"] == "offline-mrdem-terrain-plan"
            and all(doc["schemaVersion"] == 1 and doc["productionReady"] is False for doc in (release, grade, terrain, plan))
            and grade["roadSurfaceVerified"] is False and grade["releaseManifestSha256"] == sha(release_raw)
            and terrain["planSha256"] == sha(plan_raw)
            and all(doc["candidateContentSha256"] == release["candidateContentSha256"] for doc in (grade, terrain, plan))
            and plan["approachSha256"] == grade["approachSha256"] == release["approach"]["sha256"]
            and terrain["sourceLedgerSha256"] == grade["groundLedgerSha256"]
            and terrain["verticalTransformation"] == grade["verticalTransformation"]
            and end <= grade["sourceLengthMetres"] == release["sourceLengthMetres"], "Mismatched Calgary grade and terrain inputs")
    contacts, _ = release_crossings(folder, release, start, end)
    support_start, support_end = start, end
    fit_input, fit_report = None, None
    require(lidar_bridge_window is None or lidar_approach_window is None, "Choose only one LiDAR fit type")
    require(not hrdem_bridge_deck or lidar_bridge_window is not None, "An HRDEM deck reference needs a LiDAR bridge window")
    source_window = lidar_approach_window if lidar_approach_window is not None else lidar_bridge_window
    if source_window is not None:
        directory, digest = source_window
        fit_input = read_bridge_window(require_offline(Path(directory)), digest, grade['candidateContentSha256'])
        fit_start, fit_end = fit_input[0]
        crossing_rows, scan = release_crossings(folder, release, fit_start, fit_end)
        require(scan["status"] == STRUCTURE_CONTACT_SCAN, "LiDAR fit needs a complete provincial structure contact scan")
        if lidar_approach_window is not None:
            require(fit_start <= start < end <= fit_end and not crossing_rows,
                    "Exposed LiDAR fit needs a scanned interval without crossing contacts")
        else:
            require(start < fit_end and fit_start < end, 'LiDAR bridge window does not overlap the requested road mesh')
            require(not crossing_rows, 'LiDAR bridge fit cannot fill a separate unresolved crossing')
            if hrdem_bridge_deck:
                require(fit_start <= start < end <= fit_end, "An HRDEM deck fit needs a scanned interval covering the mesh")
        support_start, support_end = min(start, fit_start), max(end, fit_end)
    padding = 3 * GRADE_SPACING_M
    rows, support_sections, profile_inputs = profile_rows(grade_dir, grade, max(0, support_start - padding),
                                                          min(grade["sourceLengthMetres"], support_end + padding))
    if fit_input is not None:
        fit_interval, returns, fit_ref = fit_input
        if lidar_approach_window is not None:
            fit_start, fit_end = fit_interval
            require(not any(fit_start <= w["endChainage"] and w["startChainage"] <= fit_end
                            for w in grade["gradeChangesForReview"]), "Exposed LiDAR fit intersects a flagged grade window")
            rows, fit = fit_exposed_approach_profile(rows, support_sections, fit_interval, returns)
        else:
            hrdem = read_hrdem_deck_observations(grade["candidateContentSha256"]) if hrdem_bridge_deck else None
            rows, fit = fit_bridge_profile(rows, support_sections, fit_interval, returns, hrdem_observations=hrdem,
                                           lidar_window_sha256=fit_ref["windowManifestSha256"])
            if hrdem_bridge_deck:
                deck_start, deck_end = fit["mappedBridgeMetres"]
                require(start < deck_start < deck_end < end, "The mesh must cover the whole 1 m referenced deck")
        fit_report = {**fit_ref, **fit, "structureContactScan": scan}
    sections = [p for p in support_sections if p["startChainage"] < end and start < p["endChainage"]]
    points = road_support(rows, support_sections, start, end)
    ground, terrain_inputs = ground_patches(terrain_dir, terrain, plan, points)
    origin = {k: points[0][k] for k in ("lat", "lon", "height")}
    route = {**FLAGS, "id": "calgary-road-window", "title": "Calgary estimated road window",
             "fullRouteComplete": False, "elevationStatus": "Estimate only", "points": points, "origin": origin,
             "sourceIds": sorted({p["sourceId"] for p in points})}
    tool = Path(__file__).with_name("compile_preview_mesh.mjs")
    compiler = sha(encode([sha(p.read_bytes()) for p in (
        Path(__file__), tool, Path(__file__).with_name("compile_calgary_grade.py"),
        *([Path(__file__).with_name("lidar_bridge_profile.py")] if fit_input is not None else []),
        *([Path(__file__).with_name("lidar_approach_profile.py")] if lidar_approach_window is not None else []),
        Path(__file__).with_name("route_inputs.py"), Path(__file__).with_name("requirements.txt"),
        ROOT / "package-lock.json", *(ROOT / "src/world" / name for name in
                                     ("road-surface.ts", "route.ts", "geodesy.ts", "surface-sampler.ts")))]))
    cache.mkdir(parents=True, exist_ok=True)
    inputs = {"route": route, "seam": seam, "ground": ground, "interval": [start, end]}
    raw, hit = cached(cache, [compiler, sha(encode(inputs))], lambda: subprocess.check_output(
        ["node", str(tool), "--road-window"], input=encode(inputs), cwd=ROOT))
    report = json.loads(raw)
    output.mkdir()
    tiles = []
    for tile in report["tiles"]:
        body = encode({**FLAGS, **tile, "kind": "offline-estimated-road-mesh-tile"})
        packed = pack(body)
        digest = sha(packed)
        name = f"road-{digest}.json.gz"
        atomic_write(output / name, packed)
        tiles.append(dict(path=name, sha256=digest, bytes=len(packed), contentSha256=sha(body),
                          startChainage=tile["startChainage"], endChainage=tile["endChainage"]))
    probes = report["probes"]
    valid = [p for p in probes if p["terrainMinusRoadMetres"] is not None]
    manifest = {
        **FLAGS, "kind": "offline-estimated-road-mesh-window", "startChainageMetres": start, "endChainageMetres": end,
        "seamChainageMetres": seam, "roadSeamGapMetres": report["roadSeamGapMetres"],
        "canonicalRouteSha256": grade["candidateContentSha256"], "gradeManifestSha256": sha(grade_raw),
        "terrainManifestSha256": sha(terrain_raw), "compilerSha256": compiler, "profileInputs": profile_inputs,
        "terrainInputs": terrain_inputs, "tiles": tiles, "sourceSections": sections, "crossingContacts": contacts,
        "reversedOrDegenerateRoadTriangles": report["reversedTriangles"],
        "gradeReviewWindows": [w for w in grade["gradeChangesForReview"]
                               if start <= w["endChainage"] and w["startChainage"] <= end],
        "researchRoadMeshMetres": end - start, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "terrainComparison": {
            "frameOrigin": origin, "probes": len(probes), "missingGround": sum(p["terrainUpMetres"] is None for p in probes),
            "missingRoad": sum(p["roadUpMetres"] is None for p in probes),
            "groundAboveRoad": sum(p["terrainMinusRoadMetres"] > 0 for p in valid),
            "lowestGroundRelativeToRoad": min(valid, key=lambda p: p["terrainMinusRoadMetres"], default=None),
            "highestGroundRelativeToRoad": max(valid, key=lambda p: p["terrainMinusRoadMetres"], default=None),
            "samples": probes,
        },
        "limitations": ["Width uses the source lane count with two lanes as the missing-data default, 3.6 m per lane "
                        "plus 2 m total margin, bounded to 7.2-18 m. Crossfall is not modelled.",
                        "Widths at shared grade knots use the downstream source section. Offsets join at those knots before the mesh is clipped to the window.",
                        "Probe deltas compare mesh triangles before cuts or fill. They do not establish clearance, "
                        "deck or tunnel geometry, lane connections, or collision suitability."],
        "attribution": grade["attribution"],
    }
    if fit_report is not None:
        key = "lidarApproachGrade" if lidar_approach_window is not None else "lidarBridgeGrade"
        manifest[key] = fit_report
        manifest["attribution"] = [*manifest["attribution"],
                                   "Contains information licensed under the Open Government Licence - British Columbia (LidarBC)."]
    final = encode(manifest)
    atomic_write(output / "manifest.json", final)
    return {"manifestSha256": sha(final), "meshCacheHit": hit, "researchRoadMeshMetres": end - start}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("calgary-build", "output", "cache"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    parser.add_argument("--window", nargs=3, type=float, metavar=("START_M", "SEAM_M", "END_M"), required=True)
    lidar = parser.add_mutually_exclusive_group()
    lidar.add_argument("--lidar-bridge-window", nargs=2, metavar=("DIR", "MANIFEST_SHA256"),
                       help="Opt-in pinned LidarBC returns for one exposed bridge and approaches")
    lidar.add_argument("--lidar-approach-window", nargs=2, metavar=("DIR", "MANIFEST_SHA256"),
                       help="Opt-in pinned LidarBC ground returns for an exposed road without structures")
    parser.add_argument("--hrdem-bridge-deck", action="store_true",
                        help="Compare the LiDAR deck with pinned Ottawa-v2 CanElevation 1 m surface observations")
    args = parser.parse_args()
    if args.hrdem_bridge_deck and args.lidar_bridge_window is None:
        parser.error("--hrdem-bridge-deck requires --lidar-bridge-window")
    print(json.dumps(compile_window(args.calgary_build, args.output, args.cache, *args.window,
                                    lidar_bridge_window=args.lidar_bridge_window,
                                    lidar_approach_window=args.lidar_approach_window,
                                    hrdem_bridge_deck=args.hrdem_bridge_deck)))
