"""Map official CanElevation tile footprints to the first-release source route."""

import argparse
from bisect import bisect_right
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import struct
from urllib.parse import urlsplit

from pyproj import Transformer
from shapely import from_wkb, is_valid_reason
from shapely.geometry import LineString, Point
from shapely.strtree import STRtree

from audit_first_release import read_checked
from package_refined_overlays import ROOT, encode, finite, require, sha
from route_inputs import GEO, densify
from structure_requests import candidate


LEDGER = ROOT / "assets/geodata/canelevation-copc-index.json"
TABLE = "index_lidartiles_tuileslidar"
SRS_ID = 100000
HOST = "canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com"
SPACING_M = 100


def calgary_route(build):
    route, digest = candidate("ottawa-v2")
    folder = build / "first-release"
    raw = (folder / "manifest.json").read_bytes()
    release = json.loads(raw)
    require(release["schemaVersion"] == 1 and release["kind"] == "offline-first-release-source-manifest"
            and release["productionReady"] is False and release["candidateContentSha256"] == digest,
            "Build must contain Calgary's offline source manifest for the installed Ottawa-v2 route")
    ref = release["approach"]
    name = f"approach-{ref['sha256']}.json.gz"
    require(ref["path"] == name, "Invalid Calgary approach address")
    approach = read_checked(folder, name, ref["sha256"], ref["bytes"], compressed=True)
    branch, finish = release["highwayEndChainageMetres"], release["sourceLengthMetres"]
    prefix = [point for point in route["points"] if point[2] <= branch]
    require(approach["schemaVersion"] == 1 and approach["kind"] == "offline-calgary-approach"
            and approach["productionReady"] is approach["roadSurfaceVerified"] is False
            and approach["sourceCRS"] == route["coordinateReferenceSystem"] == "EPSG:4617"
            and prefix and approach["points"] and prefix[0][2] == 0
            and prefix[-1][2] == branch and prefix[-1] == approach["points"][0]
            and approach["points"][-1][2] == finish, "Unbound Calgary branch")
    return [*prefix, *approach["points"][1:]], {
        "candidateContentSha256": digest, "sourceManifestSha256": sha(raw), "approachSha256": ref["sha256"],
    }


def window_points(points, start, end):
    axis = [p[2] for p in points]
    require(finite(start) and finite(end) and axis[0] <= start < end <= axis[-1], "Window outside the source route")

    def at(station):
        i = bisect_right(axis, station) - 1
        a = points[i]
        if station == a[2]:
            return a
        b = points[i + 1]
        azimuth, _, length = GEO.inv(*a[:2], *b[:2])
        lon, lat, _ = GEO.fwd(*a[:2], azimuth, length * (station - a[2]) / (b[2] - a[2]))
        return [lon, lat, station]

    return densify([at(start), *(p for p in points if start < p[2] < end), at(end)], SPACING_M)


def read_footprint(blob, fid):
    require(blob is not None and blob[:3] == b"GP\x00" and len(blob) > 8, f"Malformed footprint header: {fid}")
    flags = blob[3]
    order = "<" if flags & 1 else ">"
    envelope = (flags >> 1) & 7
    require(not flags & 0xf0 and envelope in (0, 1) and struct.unpack_from(order + "i", blob, 4)[0] == SRS_ID,
            f"Unexpected footprint frame: {fid}")
    footprint = from_wkb(blob[8 + 32 * envelope:])
    require(footprint.geom_type == "MultiPolygon" and not footprint.is_empty
            and not footprint.has_z and not footprint.has_m, f"Invalid footprint: {fid}")
    return footprint


def selected_footprints(index, bounds):
    west, south, east, north = bounds
    with closing(sqlite3.connect(index.resolve().as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        expected = db.execute("SELECT geometry_type_name,srs_id,z,m FROM gpkg_geometry_columns "
                              "WHERE table_name=? AND column_name='geom'", (TABLE,)).fetchone()
        require(expected == ("MULTIPOLYGON", SRS_ID, 0, 0), "Unexpected CanElevation index layout")
        for fid, provider, project, name, url, blob in db.execute(
                f"SELECT f.fid,f.Provider,f.Project,f.Tile_name,f.URL,f.geom "
                f"FROM rtree_{TABLE}_geom AS r JOIN {TABLE} AS f ON f.fid=r.id "
                "WHERE r.minx <= ? AND r.maxx >= ? AND r.miny <= ? AND r.maxy >= ? ORDER BY f.fid",
                (east, west, north, south)):
            yield fid, provider, project, name, url, read_footprint(blob, fid)


def line_parts(shape):
    if shape.geom_type == "LineString" and not shape.is_empty:
        yield shape
    elif shape.geom_type in ("MultiLineString", "GeometryCollection"):
        for part in shape.geoms:
            yield from line_parts(part)


def union_windows(windows):
    merged = []
    for start, end in sorted(windows):
        if merged and start <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])
    return merged


def footprint_windows(legs, axis, footprint, candidates):
    spans = []
    for i in sorted(candidates):
        leg = legs[i]
        a, b = axis[i:i + 2]
        for part in line_parts(leg.intersection(footprint)):
            fractions = [leg.project(Point(part.coords[j]), normalized=True) for j in (0, -1)]
            lo, hi = (a if f <= 0 else b if f >= 1 else a + f * (b - a) for f in sorted(fractions))
            if lo < hi:
                spans.append((lo, hi))
    return union_windows(spans)


def map_footprints(legs, axis, footprints):
    tree = STRtree(legs)
    sources, invalid = [], []
    for fid, provider, project, name, url, footprint in footprints:
        candidates = tree.query(footprint)
        if not len(candidates):
            continue
        if not footprint.is_valid:
            invalid.append({"sourceId": f"nrcan-copc:{fid}", "reason": is_valid_reason(footprint)})
            continue
        spans = footprint_windows(legs, axis, footprint, candidates)
        if not spans:
            continue
        parsed = urlsplit(url)
        require(parsed.netloc == HOST and parsed.scheme == "https" and not parsed.query and not parsed.fragment
                and parsed.path.startswith("/pointclouds_nuagespoints/") and parsed.path.endswith(".copc.laz"),
                f"Unexpected CanElevation object URL: {fid}")
        sources.append({"sourceId": f"nrcan-copc:{fid}", "provider": provider, "project": project, "tile": name,
                        "url": url, "centrelineWindowsMetres": spans})
    return sorted(sources, key=lambda row: (row["centrelineWindowsMetres"][0][0], row["sourceId"])), invalid


def plan(build, index, start=0, end=None):
    ledger_raw = LEDGER.read_bytes()
    source = json.loads(ledger_raw)
    with index.open("rb") as stream:
        require(index.stat().st_size == source["bytes"] and hashlib.file_digest(stream, "sha256").hexdigest() == source["sha256"],
                "Wrong CanElevation tile index bytes; pin a new snapshot before using it")
    points, bindings = calgary_route(build)
    end = points[-1][2] if end is None else end
    window = window_points(points, start, end)
    operation = Transformer.from_crs(4617, 4140, always_xy=True, allow_ballpark=False)
    lon, lat = operation.transform([p[0] for p in window], [p[1] for p in window], errcheck=True)
    xy = list(zip(lon, lat, strict=True))
    legs = [LineString(pair) for pair in zip(xy, xy[1:])]
    axis = [p[2] for p in window]
    sources, invalid = map_footprints(legs, axis, selected_footprints(index, (min(lon), min(lat), max(lon), max(lat))))
    covered = union_windows(span for row in sources for span in row["centrelineWindowsMetres"])
    gaps = []
    prev = start
    for a, b in covered:
        if prev < a:
            gaps.append([prev, a])
        prev = b
    if prev < end:
        gaps.append([prev, end])
    return {
        "schemaVersion": 1, "kind": "offline-copc-acquisition-plan",
        "productionReady": False, "roadSurfaceVerified": False, **bindings,
        "indexSource": source, "indexLedgerSha256": sha(ledger_raw),
        "intervalMetres": [start, end], "densificationMaxMetres": SPACING_M,
        "selectionOperation": operation.description,
        "indexedCentrelineMetres": sum(b - a for a, b in covered),
        "unindexedCentrelineMetres": sum(b - a for a, b in gaps),
        "unindexedWindowsMetres": gaps, "sources": sources, "invalidFootprintsNearCentreline": invalid,
        "limitations": "Centreline overlap estimates from index footprints, not coverage of shoulders, point returns, "
                       "vertical datum, pavement, structures, collision or playable road. "
                       "Invalid polygons are excluded. Gaps only mean absent from the selected index footprints.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", required=True, type=Path, help="compile_world.py output with --alberta-nrn")
    parser.add_argument("--index", required=True, type=Path, help="Pinned CanElevation tile index GeoPackage")
    parser.add_argument("--from-m", default=0.0, type=float)
    parser.add_argument("--to-m", type=float, help="Last station; defaults to the Calgary end")
    args = parser.parse_args()
    print(encode(plan(args.build, args.index, args.from_m, args.to_m)).decode(), end="")


if __name__ == "__main__":
    main()
