"""Compare Ottawa-v2 stations to pinned BC Highway 1 lane and material records."""

import argparse
import bisect
import json
import math
from pathlib import Path

import numpy as np
from shapely.geometry import LineString, Point
from shapely.ops import substring

from acquire_bc_highway_inventory import LICENCE, validate
from audit_first_release import read_checked
from package_refined_overlays import ROOT, encode, finite, require, sha
from sample_lidar_road_window import source_legs
from structure_requests import candidate


DATA = ROOT / "assets/geodata"
INVENTORY = DATA / "bc-mot-horseshoe-inventory-2861b32abd46a157.json"
SURFACE = DATA / "bc-mot-cypress-surface-source.json"
RECORD_ALIGNMENT_M = .02
MEASURE_ALIGNMENT_KM = .00002
ROUTE_OFFSET_M = 1
OPPOSITE_MARGIN_M = 2
SAMPLE_STEP_M = 4


def snapshot(folder, name, digest, size, key, *, ids=None, count=None):
    require(Path(name).name == name and name.endswith(".json.gz"), "Invalid BC snapshot path")
    data = read_checked(folder, name, digest, size, compressed=True)
    require(data.get("hasM") is True and not data.get("hasZ", False), "Expected BC route measures, not elevations")
    if ids is None:
        ids = [row["attributes"]["OBJECTID"] for row in data["features"]]
        require(len(ids) == count, "Incomplete BC inventory snapshot")
    validate(data, ids, key)
    return data["features"]


def measured_line(feature):
    paths = feature["geometry"]["paths"]
    require(len(paths) == 1 and all(len(p) == 3 and all(finite(v) for v in p) for p in paths[0]),
            "Expected one BC XYM line")
    return paths[0], LineString([p[:2] for p in paths[0]])


def event_position(path, line, carriageway):
    positions = [carriageway.project(Point(vertex[:2])) for vertex in path]
    if any(a >= b for a, b in zip(positions, positions[1:])):
        return None
    piece = substring(carriageway, positions[0], positions[-1])
    if line.hausdorff_distance(piece) > RECORD_ALIGNMENT_M:
        return None
    return positions


def events(features, roads):
    matched, unresolved = [], []
    for feature in features:
        attrs = feature["attributes"]
        if attrs["HIGHWAY_NUMBER"] != "1":
            continue
        path, line = measured_line(feature)
        measure = [p[2] for p in path]
        start, end = attrs["START_EVENT_LOCATION"], attrs["END_EVENT_LOCATION"]
        require(finite(start) and finite(end) and 0 <= start < end
                and abs(measure[0] - start) <= 1e-8 and abs(measure[-1] - end) <= 1e-8
                and all(a < b for a, b in zip(measure, measure[1:]))
                and type(attrs["CHRIS_ANCHOR_SECTION_ID"]) is int, "Invalid BC anchor measures")
        fits = [(code, positions) for code, road in roads.items()
                if (positions := event_position(path, line, road)) is not None]
        if len(fits) != 1:
            unresolved.append(attrs["OBJECTID"])
            continue
        code, positions = fits[0]
        matched.append((code, positions, measure, attrs))
    return matched, sorted(unresolved)


def station_evidence(point, roads, profiles, surfaces):
    east, west = roads["H1"], roads["H1R"]
    offset = east.distance(point)
    margin = west.distance(point) - offset
    info = {"eastboundOffsetMetres": offset, "westMinusEastOffsetMetres": margin,
            "profile": None, "surface": None}
    station = east.project(point)
    if offset > ROUTE_OFFSET_M or margin <= OPPOSITE_MARGIN_M or not 0 < station < east.length:
        return {**info, "status": "unmatched-carriageway"}
    # Positions along the independent road line select event extents. Source M
    # resets at each anchor and is not distance along Ottawa-v2.
    rows = [row for row in profiles if row[0] == "H1" and row[1][0] <= station < row[1][-1]]
    if len(rows) != 1:
        return {**info, "status": "ambiguous-profile" if rows else "unmatched-profile"}
    _, positions, measures, attr = rows[0]
    anchor = attr["CHRIS_ANCHOR_SECTION_ID"]
    km = float(np.interp(station, positions, measures))
    info["profile"] = {"id": attr["HIGHWAY_PROFILE_ID"], "anchorId": anchor, "sourceMeasureKm": km,
                       "laneCount": attr["NUMBER_OF_LANES"], "divided": attr["DIVIDED_HIGHWAY_IND"]}
    rows = [row for row in surfaces if row[0] == "H1" and row[3]["CHRIS_ANCHOR_SECTION_ID"] == anchor
            and row[1][0] <= station < row[1][-1]]
    if len(rows) != 1:
        return {**info, "status": "ambiguous-surface" if rows else "unmatched-surface"}
    _, positions, measures, attr = rows[0]
    start, end = attr["START_EVENT_LOCATION"], attr["END_EVENT_LOCATION"]
    if not start - MEASURE_ALIGNMENT_KM <= km <= end + MEASURE_ALIGNMENT_KM or abs(
        float(np.interp(station, positions, measures)) - km
    ) > MEASURE_ALIGNMENT_KM:
        return {**info, "status": "incompatible-anchor-measure"}
    info["surface"] = {"objectId": attr["OBJECTID"], "eventId": attr["CHRIS_ROAD_SURFACE_TYPE_ID"],
                       "material": attr["SURFACE_TYPE"], "inventoryYearPaved": attr["YEAR_PAVED"]}
    return {**info, "status": "inventory-match"}


def audit(route, candidate_sha, start, end, *, inventory=INVENTORY, surface=SURFACE):
    require(finite(start) and finite(end) and 0 <= start < end <= start + 2000, "Expected a window of at most 2 km")
    axis, nodes = source_legs(route, start, end, horizontal_epsg=3005)
    manifest_raw = inventory.read_bytes()
    surface_raw = surface.read_bytes()
    manifest, material = json.loads(manifest_raw), json.loads(surface_raw)
    require(manifest["schemaVersion"] == material["schemaVersion"] == 1
            and material["licence"] == LICENCE and material["spatialReference"] == "EPSG:3005",
            "Unexpected BC inventory provenance")

    def inventory_rows(key):
        ref = manifest["records"][key]
        require(ref["licence"] == LICENCE, "Unexpected BC inventory licence")
        return snapshot(inventory.parent, ref["file"], ref["gzipSha256"], ref["gzipBytes"],
                        ref["recordKey"], count=ref["count"])

    roads, ids = {}, {}
    for row in inventory_rows("road-features"):
        attr = row["attributes"]
        code = attr["HIGHWAY_NUMBER"]
        if code not in ("H1", "H1R"):
            continue
        require(code not in roads and attr["RFI_HIGHWAY_DIRECTION"] == {"H1": "Eastbound", "H1R": "Westbound"}[code],
                "Ambiguous BC carriageway identity")
        _, roads[code] = measured_line(row)
        ids[code] = attr["ROAD_FEATURE_INVNTRY_ID"]
    require(set(roads) == {"H1", "H1R"}, "Missing independent eastbound or westbound road")
    profiles, unresolved_profiles = events(inventory_rows("highway-profile"), roads)
    surfaces, unresolved_surfaces = events(snapshot(surface.parent, material["archive"], material["sha256"],
                                                     material["bytes"], "OBJECTID", ids=material["objectIds"]), roads)
    n = math.ceil((end - start) / SAMPLE_STEP_M)
    stations = sorted({start, end, *[start + (end - start) * i / n for i in range(1, n)],
                       *[float(c) for c in axis if start < c < end]})
    sections = route["sourceSections"]
    ends = [row["endChainage"] for row in sections]
    records = []
    for c in stations:
        source = sections[min(bisect.bisect_right(ends, c), len(sections) - 1)]
        require(source["province"] == "bc" and source["startChainage"] <= c <= source["endChainage"],
                "Station does not belong to a BC canonical source row")
        xy = [float(np.interp(c, axis, coord)) for coord in nodes.T]
        records.append({"chainageMetres": c, "sourceId": source["sourceId"],
                        **station_evidence(Point(xy), roads, profiles, surfaces)})
    return {
        "schemaVersion": 1, "kind": "offline-bc-road-event-audit", "sourceCRS": "EPSG:3005",
        "candidateContentSha256": candidate_sha, "inventoryManifestSha256": sha(manifest_raw),
        "surfaceManifestSha256": sha(surface_raw), "surfaceArchiveSha256": material["sha256"],
        "intervalMetres": [start, end], "roadFeatureIds": ids,
        "maximumStationSpacingMetres": SAMPLE_STEP_M, "recordAlignmentToleranceMetres": RECORD_ALIGNMENT_M,
        "routeOffsetLimitMetres": ROUTE_OFFSET_M, "oppositeRoadMarginMetres": OPPOSITE_MARGIN_M,
        "measureAlignmentToleranceKm": MEASURE_ALIGNMENT_KM,
        "unassignedProfileObjectIds": unresolved_profiles, "unassignedSurfaceObjectIds": unresolved_surfaces,
        "excludedWestboundSurfaceObjectIds": sorted(a["OBJECTID"] for code, _, _, a in surfaces if code == "H1R"),
        "stations": records, "productionReady": False, "roadSurfaceVerified": False, "collisionReady": False,
        "limitations": "Station samples of historical inventory, not continuous coverage or a pavement survey. "
                       "Unknown or conflicting records are not filled. These records do not locate lane edges, "
                       "pavement heights, clearance, legal turns or current access.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from-m", type=float, required=True)
    parser.add_argument("--to-m", type=float, required=True)
    parser.add_argument("--inventory", type=Path, default=INVENTORY)
    parser.add_argument("--surface", type=Path, default=SURFACE)
    args = parser.parse_args()
    road, digest = candidate("ottawa-v2")
    print(encode(audit(road, digest, args.from_m, args.to_m, inventory=args.inventory, surface=args.surface)).decode(), end="")
