"""Generate a continuous, estimated first-release road profile from cached sources."""

import argparse
import bisect
from collections import Counter
import gzip
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from acquire_terrain_blocks import BLOCK_SIZE, cache_folder, load_block
from audit_first_release import read_checked, release_crossings
from compile_world import atomic_write, cached, pack
from package_refined_overlays import DATA, encode, require, sha
from route_inputs import GEO, densify
from sample_copc_road_window import require_offline
from structure_requests import candidate
from vertical import GEOID_SHA256, VerticalTransform


SPACING_M = 16.0
SMOOTH_RADIUS_M = 45.0
CROSSING_RADIUS_M = 30.0
MAX_GRADE = .12
REVIEW_CORRECTION_M = 2.0
SAMPLE_FIELDS = ["longitudeWGS84", "latitudeWGS84", "canonicalChainageMetres",
                 "groundCGVD2013Metres", "estimatedRoadCGVD2013Metres",
                 "estimatedRoadWGS84EllipsoidalMetres", "method"]


def pinned_json(filename, size, packed_hash, raw_hash):
    packed = (DATA / filename).read_bytes()
    require(len(packed) == size and sha(packed) == packed_hash, f"Changed {filename} archive")
    raw = gzip.decompress(packed)
    require(sha(raw) == raw_hash, f"Changed {filename} payload")
    return json.loads(raw)


def sample_connector(points, ledger, cache):
    """Bilinear ground observations, not road elevations."""
    a, b, x0, d, e, y0 = ledger["sourceAffineTransform"]
    require((a, b, d, e) == (30, 0, 0, -30) and ledger["sourceCRS"] == "EPSG:3979"
            and ledger["verticalDatum"] == "CGVD2013 orthometric metres", "Wrong source raster grid")
    x, y = Transformer.from_crs(4617, 3979, always_xy=True).transform(points[:, 0], points[:, 1], errcheck=True)
    c, r = (x - x0) / a - .5, (y - y0) / e - .5
    ci, ri = np.floor(c).astype(int), np.floor(r).astype(int)
    u, v = c - ci, r - ri
    require(np.all((ci >= 0) & (ri >= 0) & (ci + 1 < ledger["sourceRasterWidth"])
                   & (ri + 1 < ledger["sourceRasterHeight"])), "Connector leaves the MRDEM raster")
    source = cache_folder(cache, ledger["sourceETag"])
    pinned = {(b["row"], b["column"]): b["pixelArraySha256"] for b in ledger["blocks"]}
    blocks = {}

    def cell(row, column):
        key = (row // BLOCK_SIZE, column // BLOCK_SIZE)
        if key not in blocks:
            require(key in pinned, f"Calgary ground block {key} needs a source-ledger pin")
            blocks[key] = load_block(source, *key, pinned[key])
        pixel = float(blocks[key][0][row % BLOCK_SIZE, column % BLOCK_SIZE])
        require(np.isfinite(pixel) and pixel != ledger["sourceNoData"],
                f"No ground observation at MRDEM pixel {row}:{column}")
        return pixel * ledger["sourceBandScaleApplied"] + ledger["sourceBandOffsetApplied"]

    heights = [(cell(i, j) * (1 - s) + cell(i, j + 1) * s) * (1 - t)
               + (cell(i + 1, j) * (1 - s) + cell(i + 1, j + 1) * s) * t
               for i, j, s, t in zip(ri, ci, u, v, strict=True)]
    return np.array(heights), [{"row": int(r), "column": int(c), "pixelArraySha256": value[1]}
                              for (r, c), value in sorted(blocks.items())]


def moving_mean(stations, heights, radius):
    """Use distance-weighted windows, not vertex counts from the source line."""
    integral = np.r_[0, np.cumsum(np.diff(stations) * (heights[:-1] + heights[1:]) / 2)]

    def area(ends):
        i = np.clip(np.searchsorted(stations, ends, side="right") - 1, 0, len(stations) - 2)
        delta = ends - stations[i]
        return integral[i] + delta * (heights[i] + np.interp(ends, stations, heights)) / 2

    lo, hi = np.maximum(stations[0], stations - radius), np.minimum(stations[-1], stations + radius)
    return (area(hi) - area(lo)) / (hi - lo)


def constrain_grade(axis, target):
    """Closest upper/lower grade-limited envelopes, averaged symmetrically."""
    low, high = target.copy(), target.copy()
    for indices, direction in ((range(1, len(axis)), 1), (range(len(axis) - 2, -1, -1), -1)):
        for i in indices:
            j = i - direction
            delta = MAX_GRADE * abs(axis[i] - axis[j])
            low[i] = min(low[i], low[j] + delta)
            high[i] = max(high[i], high[j] - delta)
    return (low + high) / 2


def reconstructed_heights(axis, ground, profiles, contacts, highway_end):
    windows = []
    hidden = np.zeros(len(axis), dtype=bool)
    for p in profiles:
        if p["startChainage"] >= highway_end:
            break
        a = np.searchsorted(axis, p["startChainage"], side="left")
        b = np.searchsorted(axis, min(p["endChainage"], highway_end), side="right")
        if a == b:
            continue
        if (p["structure"] in ("None", "Bridge") and p["numericCandidateAvailable"]
                and p["numericalSanityPassed"] and not p["blockingReasons"]):
            windows.append((a, b, p))
        elif p["structure"] != "None":
            hidden[a:b] = True
    for row in contacts:
        # A contact's map line has no road width. Mask at least one ground
        # raster cell either side rather than treating its height as asphalt.
        a = np.searchsorted(axis, row["startChainage"] - CROSSING_RADIUS_M, side="left")
        b = np.searchsorted(axis, row["endChainage"] + CROSSING_RADIUS_M, side="right")
        hidden[a:b] = True
    require(not (hidden[0] or hidden[-1]), "No two approach anchors for an endpoint structure")
    visible = ~hidden
    heights = moving_mean(axis, np.interp(axis, axis[visible], ground[visible]), SMOOTH_RADIUS_M)
    methods = np.full(len(axis), "ground-guided-estimate", dtype="<U35")
    edges = axis[hidden]
    for a, b, p in windows:
        samples = np.array(p["samples"])
        values = np.interp(axis[a:b], samples[:, 2], samples[:, 3])
        if p["structure"] == "Bridge":
            heights[a:b] = values
            methods[a:b] = "source-guided-deck-estimate"
        else:
            distance = np.minimum(axis[a:b] - p["startChainage"], p["endChainage"] - axis[a:b])
            weight = np.clip(distance / SMOOTH_RADIUS_M, 0, 1)
            # A ground-derived prior may itself have sampled beneath a crossing.
            # Taper its contribution to zero around every hidden station.
            if edges.size:
                best = np.searchsorted(edges, axis[a:b])
                before = edges[np.maximum(0, best - 1)]
                after = edges[np.minimum(len(edges) - 1, best)]
                weight *= np.clip(np.minimum(abs(axis[a:b] - before), abs(axis[a:b] - after)) / SMOOTH_RADIUS_M, 0, 1)
            heights[a:b] = values * weight + heights[a:b] * (1 - weight)
            methods[a:b] = "ground-and-profile-estimate"
    # Hidden heights never constrain grade; interpolate between the accepted
    # numerical approach estimates after bounding both sides.
    grades = constrain_grade(axis[visible], heights[visible])
    road = np.interp(axis, axis[visible], grades)
    methods[hidden] = "approach-interpolation-estimate"
    changes = np.zeros(len(axis))
    changes[visible] = np.abs(heights[visible] - grades)
    return road, methods, changes


def correction_windows(axis, corrections, sections):
    starts = [p["startChainage"] for p in sections]
    boundaries = np.flatnonzero(np.diff(np.r_[False, corrections > REVIEW_CORRECTION_M, False]))
    for first, end in zip(boundaries[::2], boundaries[1::2], strict=True):
        peak = first + int(np.argmax(corrections[first:end]))
        a, b = float(axis[first]), float(axis[end - 1])
        lo, hi = bisect.bisect_right(starts, a) - 1, bisect.bisect_right(starts, b)
        yield {"startChainage": a, "endChainage": b, "peakChainage": float(axis[peak]),
               "maximumGradeCorrectionMetres": float(corrections[peak]),
               "sourceIds": [p["sourceId"] for p in sections[lo:hi]]}


def release_profile(build, output, cache, native, geoid):
    build, output, cache, native, geoid = map(require_offline, (build, output, cache, native, geoid))
    require(output.parent.is_dir() and not output.exists(), "Choose a new offline profile output")
    require(output != cache and cache not in output.parents and output not in cache.parents,
            "Output and cache must be separate directories")
    folder = build / "first-release"
    raw = (folder / "manifest.json").read_bytes()
    release = json.loads(raw)
    route, route_hash = candidate("ottawa-v2")
    require(release["schemaVersion"] == 1 and release["kind"] == "offline-first-release-source-manifest" and release["productionReady"] is False
            and release["candidateContentSha256"] == route_hash, "Wrong Calgary source build")
    desc = release["approach"]
    require(desc["path"] == f"approach-{desc['sha256']}.json.gz", "Wrong approach address")
    approach = read_checked(folder, desc["path"], desc["sha256"], desc["bytes"], compressed=True)
    require(approach["schemaVersion"] == 1 and approach["kind"] == "offline-calgary-approach"
            and approach["sourceCRS"] == route["coordinateReferenceSystem"] == "EPSG:4617"
            and approach["productionReady"] is approach["roadSurfaceVerified"] is False, "Wrong approach")
    branch, end = release["highwayEndChainageMetres"], release["sourceLengthMetres"]
    highway = [p for p in route["points"] if p[2] <= branch]
    require(highway[0][2] == 0 and highway[-1] == approach["points"][0]
            and highway[-1][2] == branch and approach["points"][-1][2] == end, "Mismatched Calgary branch")
    sections = [p for p in route["sourceSections"] if p["startChainage"] < branch] + approach["sourceSections"]
    require(sections[0]["startChainage"] == 0 and sections[-1]["endChainage"] == end
            and all(a["endChainage"] == b["startChainage"] for a, b in zip(sections, sections[1:])),
            "Source section coverage changed")
    require(release["checkpointSpacingMetres"] == 25000 and
            [p["chainageMetres"] for p in release["checkpoints"]] == list(range(25000, int(end) + 1, 25000)),
            "Changed checkpoint schedule")
    contacts, _ = release_crossings(folder, release, 0, end)
    require("structureCrossings" in release, "Build the provincial structure scan first")

    ledger_bytes = (DATA / "national-elevation-provenance-ottawa-v2.json").read_bytes()
    ledger = json.loads(ledger_bytes)
    ground = pinned_json("national-elevation-samples-ottawa-v2.json.gz",
                         ledger["bytes"], ledger["sha256"], ledger["contentSha256"])
    require(ground["candidateContentSha256"] == ledger["candidateContentSha256"] == route_hash and ground["missingSamples"] == 0
            and ground["sampleFields"][0] == "terrainCGVD2013Metres"
            and ground["sampleFields"][5] == "canonicalChainageMetres", "Wrong Ottawa-v2 ground observations")
    ref = json.loads((DATA / "national-road-profile-refinement-ottawa-v2.json").read_bytes())
    prior = pinned_json("national-road-profile-candidates-ottawa-v2-refined-v1.json.gz", ref["newProfileBytes"],
                        ref["newProfileSha256"], ref["newProfileContentSha256"])
    require(prior["candidateContentSha256"] == route_hash and prior["productionReady"] is False
            and prior["groundObservationContentSha256"] == ledger["contentSha256"]
            and prior["sampleFields"][3] == "candidateCGVD2013Metres", "Wrong reference road profiles")
    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Use the pinned, local geoid grid")

    points = np.array(densify([*highway, *approach["points"][1:]], SPACING_M))
    # Insert checkpoints on their exact source legs; no rescaling or shortcuts.
    added = []
    axis = points[:, 2]
    for row in release["checkpoints"]:
        station = row["chainageMetres"]
        i = bisect.bisect_left(axis, station)
        if axis[i] != station:
            a, b = points[i - 1:i + 1]
            azimuth, _, distance = GEO.inv(*a[:2], *b[:2])
            x, y, _ = GEO.fwd(*a[:2], azimuth, distance * (station - a[2]) / (b[2] - a[2]))
            added.append([x, y, station])
    if added:
        points = np.vstack((points, added))
        points = points[points[:, 2].argsort()]
    axis = points[:, 2]
    require(np.all(np.diff(axis) > 0), "Repeated route station")
    split = int(np.searchsorted(axis, branch, side="right"))
    national = np.asarray(ground["samples"])
    connector, blocks = sample_connector(points[split:], ledger, native)
    native_ground = np.r_[np.interp(axis[:split], national[:, 5], national[:, 0]), connector]
    require(np.isfinite(native_ground).all(), "Invalid ground observations")
    road, methods, corrections = reconstructed_heights(axis, native_ground, prior["profiles"], contacts, branch)
    vertical = VerticalTransform(geoid)
    lon, lat, height = vertical.convert(points[:, 0], points[:, 1], road)
    grades = np.abs(np.diff(road) / np.diff(axis))
    require(np.isfinite([lon, lat, height]).all() and np.max(grades) <= MAX_GRADE + 1e-8, "Invalid estimated grade")
    cache.mkdir(parents=True, exist_ok=True)
    output.mkdir()
    compiler = sha(encode([sha(Path(__file__).with_name(name).read_bytes()) for name in (
        Path(__file__).name, "route_inputs.py", "vertical.py", "acquire_terrain_blocks.py",
        "audit_first_release.py", "compile_world.py", "requirements.txt")]))
    tiles, hits = [], 0
    section_starts = [p["startChainage"] for p in sections]
    for lo, hi in zip([0, *(r["chainageMetres"] for r in release["checkpoints"])],
                      [*(r["chainageMetres"] for r in release["checkpoints"]), end], strict=True):
        first, last = np.searchsorted(axis, [lo, hi])
        require(axis[first] == lo and axis[last] == hi and last > first, "Profile tile endpoints changed")
        rows = [[float(lon[i]), float(lat[i]), float(axis[i]), float(native_ground[i]), float(road[i]),
                 float(height[i]), str(methods[i])] for i in range(first, last + 1)]
        sources = [{**p, "startChainage": max(p["startChainage"], lo), "endChainage": min(p["endChainage"], hi)}
                   for p in sections[bisect.bisect_right(section_starts, lo) - 1:bisect.bisect_left(section_starts, hi)]]
        body = encode({"schemaVersion": 1, "kind": "offline-estimated-road-profile-tile", "productionReady": False,
                       "roadSurfaceVerified": False, "startChainage": lo, "endChainage": hi,
                       "sampleFields": SAMPLE_FIELDS, "samples": rows, "sourceSections": sources})
        archive, hit = cached(cache, [compiler, sha(body)], lambda: pack(body))
        digest = sha(archive)
        name = f"grade-{digest}.json.gz"
        atomic_write(output / name, archive)
        hits += hit
        tiles.append({"path": name, "bytes": len(archive), "sha256": digest, "contentSha256": sha(body),
                      "startChainage": lo, "endChainage": hi, "sampleCount": len(rows)})
    report = {
        "schemaVersion": 1, "kind": "offline-first-release-estimated-road-profile", "productionReady": False,
        "roadSurfaceVerified": False, "candidateContentSha256": route_hash, "releaseManifestSha256": sha(raw),
        "compilerSha256": compiler, "approachSha256": desc["sha256"], "groundLedgerSha256": sha(ledger_bytes),
        "groundObservationsSha256": ledger["contentSha256"], "profileInputsSha256": ref["newProfileContentSha256"],
        "structureCrossingsSha256": release["structureCrossings"]["sha256"], "verticalTransformation": vertical.provenance(),
        "connectorNativeBlocks": blocks, "sourceLengthMetres": end, "estimatedProfileMetres": end,
        "generatedMeshMetres": 0, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "checkpoints": release["checkpoints"], "stationCount": len(points), "stationsByMethod": dict(Counter(methods)),
        "crossingContacts": len(contacts), "maximumGrade": float(np.max(grades)),
        "maximumGradeLimitChangeMetres": float(np.max(corrections)),
        "gradeChangesForReviewAboveMetres": REVIEW_CORRECTION_M,
        "gradeChangesForReview": list(correction_windows(axis, corrections, sections)), "tiles": tiles,
        "limitations": ["The grade and all structure fills are engineering estimates for simulation, not pavement data.",
                        "Buffers mask map-line crossings, not surveyed structure limits or vertical ordering.",
                        "Grade limiting may move the road away from the terrain; cut/fill, clearances, widths and shoulders need mesh validation.",
                        "Opening legacy preview, separate Cypress test and boarding area are not joined to this profile."],
        "attribution": release["attribution"],
    }
    atomic_write(output / "manifest.json", encode(report))
    return {"manifestSha256": sha(encode(report)), "tiles": len(tiles), "cacheHits": hits,
            "estimatedProfileMetres": end}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("calgary-build", "output", "cache", "terrain-block-cache", "geoid"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(release_profile(args.calgary_build, args.output, args.cache, args.terrain_block_cache, args.geoid)))
