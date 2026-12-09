"""Build an isolated Cypress reconstruction candidate and seam fixture."""

import argparse
import bisect
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from audit_cypress_join import checked_returns
from compile_world import (NATIONAL, PUBLIC, atomic_write, cached, checked_tile,
                           verified_public, write_pilot_artifacts)
from cypress_road_research import START_M, WINDOW_SHA256, fit_station, read_window, source_stations
from package_refined_overlays import DATA, ROOT, encode, require, sha
from route_inputs import GEO, densify
from sample_copc_road_window import require_offline
from structure_requests import candidate


END_M = 8384.0
FIXTURE_START_M = 8224.0
FIXTURE_SEAM_M = 8272.0
FIXTURE_START_SUPPORT_M = 24.0
WEST_ANCHOR_M, EAST_ANCHOR_M = 8261.0, 8275.0
ANCHOR_RADIUS_M = 2.0
CENTRE_HALF_WIDTH_M = 1.0


def sample_line(points, chainage):
    axis = [point[2] for point in points]
    require(axis[0] <= chainage <= axis[-1], "Requested station is outside the source line")
    index = bisect.bisect_right(axis, chainage) - 1
    a = points[index]
    if a[2] == chainage:
        return list(a)
    b = points[index + 1]
    azimuth, _, distance = GEO.inv(*a[:2], *b[:2])
    lon, lat, _ = GEO.fwd(*a[:2], azimuth, distance * (chainage - a[2]) / (b[2] - a[2]))
    return [lon, lat, chainage]


def centre_anchor(points, station):
    rows = points[(np.abs(points[:, 0] - station) < ANCHOR_RADIUS_M)
                  & (np.abs(points[:, 1]) <= CENTRE_HALF_WIDTH_M) & (points[:, 3] == 2)]
    require(len(rows) >= 16, f"Insufficient exposed centre-band ground returns at {station:.3f} m")
    return {"chainageMetres": station, "groundReturns": len(rows),
            "heightCGVD2013Metres": float(np.median(rows[:, 2]))}


def covered_height(station, west, east):
    start, end = west["chainageMetres"], east["chainageMetres"]
    require(start <= station <= end and start < end, "Covered floor cannot extrapolate beyond its anchors")
    fraction = (station - start) / (end - start)
    before, after = west["heightCGVD2013Metres"], east["heightCGVD2013Metres"]
    return before + fraction * (after - before)


def rebuild_points(source, excerpt, native, wide, covered):
    fit_points, old_end, fit_end, _ = source_stations(source)
    require(old_end == covered["excerptEndMetres"] and
            fit_end < WEST_ANCHOR_M < covered["startChainage"] < covered["endChainage"] < EAST_ANCHOR_M,
            "Covered-span anchors must fall on exposed pavement, on opposite sides")
    approach = [fit_station(native, point[2]) for point in fit_points]
    anchors = [centre_anchor(wide, station) for station in
               [WEST_ANCHOR_M, EAST_ANCHOR_M, *range(8280, int(END_M) + 1, 4)]]
    extended = [fit_points[-1], *(point for point in source["points"] if fit_end < point[2] < END_M),
                sample_line(source["points"], END_M)]
    points = [*fit_points, *densify(extended, 4)[1:]]
    fit_axis = [row["chainageMetres"] for row in approach]
    fit_z = [row["centreCGVD2013Metres"] for row in approach]
    anchor_axis = [fit_end, *(row["chainageMetres"] for row in anchors)]
    anchor_z = [fit_z[-1], *(row["heightCGVD2013Metres"] for row in anchors)]
    old_axis = [p["chainage"] for p in excerpt["points"]]
    old_z = [p["height"] for p in excerpt["points"]]
    transform = Transformer.from_crs(4617, 4326, always_xy=True)
    lon, lat = transform.transform([p[0] for p in points], [p[1] for p in points], errcheck=True)
    sections = source["sourceSections"]
    section_starts = [s["startChainage"] for s in sections]
    result = [p for p in excerpt["points"] if p["chainage"] < START_M]
    width = excerpt["points"][-1]["width"]
    for a, b, (_, _, station) in zip(lon, lat, points, strict=True):
        if station <= fit_end:
            height = float(np.interp(station, fit_axis, fit_z))
        elif WEST_ANCHOR_M <= station <= EAST_ANCHOR_M:
            height = covered_height(station, *anchors[:2])
        else:
            height = float(np.interp(station, anchor_axis, anchor_z))
        if station < old_end:
            weight = (station - START_M) / (old_end - START_M)
            weight = weight * weight * (3 - 2 * weight)
            height = float(np.interp(station, old_axis, old_z)) * (1 - weight) + height * weight
        section = sections[bisect.bisect_right(section_starts, station) - 1]
        require(section["structure"] == "None", f"Unexpected on-route structure at {station:.3f} m")
        result.append(dict(lon=float(a), lat=float(b), chainage=station, height=height,
                           width=width, sourceId=section["sourceId"], structure="road"))
    grades = [abs((b["height"] - a["height"]) / (b["chainage"] - a["chainage"]))
              for a, b in zip(result, result[1:]) if b["chainage"] >= START_M]
    require(grades and max(grades) <= .15, "Reconstructed Cypress grades exceed the preview sanity bound")
    return result, anchors, max(grades)


def point_at(points, axis, station):
    i = bisect.bisect_right(axis, station) - 1
    a = points[i]
    if a["chainage"] == station:
        return a
    b = points[i + 1]
    fraction = (station - a["chainage"]) / (b["chainage"] - a["chainage"])
    return {**a, **{key: a[key] + fraction * (b[key] - a[key]) for key in ("lon", "lat", "height", "width")},
            "chainage": station}


def clip_route(points):
    axis = [point["chainage"] for point in points]
    support = FIXTURE_START_M - FIXTURE_START_SUPPORT_M
    first = point_at(points, axis, FIXTURE_START_M)
    approach = [point_at(points, axis, support), *(p for p in points if support < p["chainage"] < FIXTURE_START_M), first]
    clipped = [first, *(p for p in points if p["chainage"] > FIXTURE_START_M)]
    return [[{**p, "chainage": p["chainage"] - FIXTURE_START_M} for p in group] for group in (clipped, approach)]


def write_preview(folder, *, original, route, terrain, base, desc, tile, cache, compiler,
                  evidence_hash, seam, offset=0):
    world_dir = folder / "world"
    pilot_dir = world_dir / "stream-pilot"
    pilot_dir.mkdir(parents=True)
    body = encode(route)
    digest = sha(body)
    route_file = world_dir / f"route-{digest[:16]}.json"
    atomic_write(route_file, body)
    new_terrain = world_dir / terrain.name
    atomic_write(new_terrain, terrain.read_bytes())
    length = route["points"][-1]["chainage"]
    limits = ["This reconstruction preview is not a complete first-release route.",
              *[line for line in original["knownLimitations"] if not line.startswith((
                  "Only a ", "MRDEM 30 m scenery;", "Native HRDEM1m ground"))],
              "The legacy excerpt uses HRDEM road inputs; Cypress uses LiDAR approach fits and reconstructed terrain cuts.",
              "Cypress widths and covered highway floor are reconstruction estimates, not a pavement survey.",
              "The separate upper deck is not modelled in this candidate."]
    if offset:
        limits.append("Isolated test window; local race distances start at zero, not at Horseshoe Bay.")
    world = {**original, "id": route["id"], "title": route["title"], "totalLength": length,
             "coverage": route["title"], "knownLimitations": limits,
             "attribution": [*original["attribution"],
                             "Contains information licensed under the Open Government Licence - British Columbia."],
             "route": {"id": route["id"], "url": f"/world/{route_file.name}", "sha256": digest,
                       "bytes": len(body), "startChainage": 0, "endChainage": length}}
    atomic_write(world_dir / "route-manifest.json", encode(world))
    _, count, hit = write_pilot_artifacts(
        base, desc, tile, pilot_dir, cache, compiler, world, route, route_file, new_terrain, evidence_hash,
        seam_m=seam, chainage_offset=offset, estimates=limits[-3:] if offset else limits[-2:],
        height_datum="CGVD2013 reconstruction profile with estimated geoid conversion; not a survey")
    return {"routeSha256": digest, "tileCount": count, "meshCacheHit": hit}


def compile_preview(output, cache, fit_dir, wide_file):
    output, cache, fit_dir, wide_file = map(require_offline, (output, cache, fit_dir, wide_file))
    require(not output.exists() and output.parent.is_dir(), "Choose a new preview output directory")
    require(output != cache and output not in cache.parents and cache not in output.parents,
            "Output and cache must be separate directories")
    world = json.loads((PUBLIC / "world/route-manifest.json").read_bytes())
    _, excerpt = verified_public(world["route"])
    terrain, grid = verified_public(world["terrain"])
    base = json.loads(NATIONAL.read_bytes())
    source, candidate_hash = candidate("ottawa-v2")
    raw = (DATA / "cypress-bowl-lidar-2025.json").read_bytes()
    evidence = json.loads(raw)
    seam, = (p for p in evidence["observations"] if p["kind"] == "excerpt-seam-profile-disagreement")
    span, = (p for p in evidence["observations"] if p["kind"] == "covered-centreline-return-gap")
    require(evidence["candidateContentSha256"] == base["candidateContentSha256"] == candidate_hash
            and seam["excerptRouteSha256"] == world["route"]["sha256"]
            and not excerpt["fullRouteComplete"] and grid["origin"] == excerpt["origin"],
            "Cypress sources or fixed preview frame changed")
    native_manifest, native = read_window(fit_dir, candidate_hash)
    method = evidence["method"]
    wide = checked_returns(wide_file, method["projectedWindowReturnCount"], method["projectedWindowNpySha256"])
    points, anchors, max_grade = rebuild_points(source, excerpt, native, wide,
                                               {**span, "excerptEndMetres": seam["chainageMetres"]})
    route = {**excerpt, "id": "horseshoe-cypress-reconstruction-v1", "points": points,
             "title": "Horseshoe Bay to Cypress Bowl - reconstruction preview",
             "sourceIds": [*excerpt["sourceIds"], *(r["sourceId"] for r in native_manifest["sources"])],
             "elevationStatus": "CGVD2013 approach fits and estimated covered floor in the legacy preview frame"}
    fixture_points, fixture_approach = clip_route(points)
    fixture = {**route, "id": "cypress-reconstruction-fixture-v1", "title": "Cypress Bowl - isolated seam fixture",
               "points": fixture_points, "startApproach": fixture_approach}
    compiler = sha(encode([sha(p.read_bytes()) for p in (
        Path(__file__), *[Path(__file__).with_name(name) for name in (
            "compile_world.py", "compile_preview_mesh.mjs", "cypress_road_research.py", "audit_cypress_join.py",
            "route_inputs.py", "requirements.txt")], ROOT / "package-lock.json",
        *[ROOT / "src/world" / name for name in (
            "geodesy.ts", "route.ts", "terrain.ts", "road-surface.ts", "ground-surface.ts", "terrain-surface.ts",
            "surface-sampler.ts", "bounded-bytes.ts")])]))
    cache.mkdir(parents=True, exist_ok=True)
    output.mkdir()
    desc = base["tiles"][0]
    tile = checked_tile(desc)
    evidence_hash = sha(encode([WINDOW_SHA256, method["projectedWindowNpySha256"], sha(raw)]))
    options = dict(original=world, terrain=terrain, base=base, desc=desc, tile=tile, cache=cache,
                   compiler=compiler, evidence_hash=evidence_hash)
    preview = write_preview(output / "preview", route=route, seam=FIXTURE_SEAM_M, **options)
    browser = write_preview(output / "fixture", route=fixture, seam=FIXTURE_SEAM_M - FIXTURE_START_M,
                            offset=FIXTURE_START_M, **options)
    hits = sum(report.pop("meshCacheHit") for report in (preview, browser))
    report = {
        "schemaVersion": 1, "kind": "offline-cypress-reconstruction-preview", "productionReady": False,
        "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "candidateContentSha256": candidate_hash, "compilerSha256": compiler,
        "baseRouteSha256": world["route"]["sha256"], "baseTerrainSha256": world["terrain"]["sha256"],
        "heightEvidenceSha256": evidence_hash, "nativeWindowManifestSha256": WINDOW_SHA256,
        "wideReturnsSha256": method["projectedWindowNpySha256"],
        "approachBlendMetres": [START_M, seam["chainageMetres"]],
        "coveredFloor": {"method": "Linear grade between two exposed ground-return medians; not a survey",
                         "unobservedIntervalMetres": [span["startChainage"], span["endChainage"]],
                         "sourceId": span["sourceId"], "upperStructureSourceId": span["structureSourceId"],
                         "anchors": anchors[:2]},
        "eastApproachAnchors": anchors[2:], "estimatedFullWidthMetres": points[-1]["width"],
        "maximumAbsoluteExtendedGrade": max_grade, "newGeneratedRoadMetres": END_M - excerpt["points"][-1]["chainage"],
        "generatedRouteMetres": END_M, "fixtureIntervalMetres": [FIXTURE_START_M, END_M],
        "fixtureSeamMetres": FIXTURE_SEAM_M, "fixtureStartSupportMetres": FIXTURE_START_SUPPORT_M,
        "preview": preview, "fixture": browser,
        "limitations": ["No upper-deck mesh or real clearance claim.", "Existing CGVD2013 preview frame retained.",
                        "Widths, crossfall, markings and shoulders are not surveyed. No runtime gate is certified."],
    }
    atomic_write(output / "manifest.json", encode(report))
    return {"manifestSha256": sha(encode(report)), "meshCacheHits": hits,
            "newGeneratedRoadMetres": report["newGeneratedRoadMetres"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("output", "cache", "fit-window", "wide-returns"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(compile_preview(args.output, args.cache, args.fit_window, args.wide_returns)))
