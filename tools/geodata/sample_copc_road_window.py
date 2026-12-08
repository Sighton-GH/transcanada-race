"""Read full-resolution local CanElevation COPC returns in a route window."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from package_refined_overlays import ROOT, require, sha
from sample_lidar_road_window import FIELDS, project_returns, source_legs
from structure_requests import candidate


NATIVE_FIELDS = [*FIELDS[:2], "nativeZ", *FIELDS[3:]]
HORIZONTAL_EPSG = (3157, 2955, 2956)  # NAD83(CSRS), UTM zones 10 to 12.


def source_reference(crs):
    require(crs is not None, "COPC source has no CRS")
    if crs.is_compound:
        parts = crs.sub_crs_list
        require(len(parts) == 2 and parts[0].is_projected and parts[1].is_vertical,
                "COPC source needs a projected CRS and a vertical CRS")
        horizontal, vertical = parts
    else:
        horizontal, vertical = crs, None
    epsg = horizontal.to_epsg()
    require(horizontal.is_projected and epsg in HORIZONTAL_EPSG, "Unsupported COPC horizontal CRS")
    vertical_epsg = vertical.to_epsg() if vertical is not None else None
    return epsg, {
        "horizontalCRS": f"EPSG:{epsg}",
        "verticalCRS": f"EPSG:{vertical_epsg}" if vertical_epsg is not None else None,
        "heightDatum": ("CGVD2013 orthometric metres" if vertical_epsg == 6647
                        else "Unverified; raw native Z only"),
    }


def query_bounds(axis, nodes, start, end, half_width, mins, maxs):
    internal = nodes[(start < axis) & (axis < end)]
    endpoints = np.column_stack([np.interp([start, end], axis, coordinate) for coordinate in nodes.T])
    envelope = np.vstack((internal, endpoints))
    low = np.maximum(envelope.min(axis=0) - half_width, mins[:2])
    high = np.minimum(envelope.max(axis=0) + half_width, maxs[:2])
    return None if np.any(low > high) else (low, high)


def scan(path, digest, route, start, end, half_width):
    from laspy import CopcReader
    from laspy.copc import Bounds

    with path.open("rb") as source:
        require(hashlib.file_digest(source, "sha256").hexdigest() == digest, f"Changed COPC input: {path.name}")
        source.seek(0)
        with CopcReader(source, close_fd=False) as reader:
            epsg, reference = source_reference(reader.header.parse_crs())
            axis, nodes = source_legs(route, start, end, horizontal_epsg=epsg)
            bounds = query_bounds(axis, nodes, start, end, half_width, reader.header.mins, reader.header.maxs)
            point_count = reader.header.point_count
            if bounds is None:
                return np.empty((0, len(NATIVE_FIELDS))), {**reference, "cloudHeaderPointCount": point_count,
                                                            "boundsReturnedCount": 0, "bounds": None}
            # No level or resolution cap: retain the available returns in the window.
            points = reader.query(bounds=Bounds(*bounds))
    xy = np.column_stack((points.x, points.y))
    keep, along, across = project_returns(xy, axis, nodes, start, end, half_width)
    rows = np.column_stack((along, across, np.asarray(points.z)[keep], np.asarray(points.classification)[keep],
                            np.asarray(points.return_number)[keep], np.asarray(points.number_of_returns)[keep],
                            np.asarray(points.point_source_id)[keep]))
    require(np.isfinite(rows).all(), f"Nonfinite raw returns: {path.name}")
    return rows, {**reference, "cloudHeaderPointCount": point_count, "boundsReturnedCount": len(points),
                  "bounds": [value.tolist() for value in bounds]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate-version", default="ottawa-v2")
    parser.add_argument("--interval", type=float, nargs=2, required=True, metavar=("START_M", "END_M"))
    parser.add_argument("--half-width", type=float, default=6, metavar="M")
    parser.add_argument("--cloud", nargs=3, action="append", required=True, metavar=("OBJECT_ID", "SHA256", "COPC"))
    parser.add_argument("--output", type=Path, required=True, help="New directory outside repository or in artifacts/temp")
    args = parser.parse_args()
    start, end = args.interval
    require(0 <= start < end <= start + 2000 and 0 < args.half_width <= 25, "Invalid or unbounded route window")
    ids = [row[0] for row in args.cloud]
    require(0 < len(ids) <= 8 and all(key.isascii() and key.isdecimal() and len(key) <= 12 for key in ids)
            and len(set(map(int, ids))) == len(ids), "Expected distinct CanElevation object IDs")
    require(len({row[1] for row in args.cloud}) == len(ids)
            and all(len(digest) == 64 and set(digest) <= set("0123456789abcdef") for _, digest, _ in args.cloud),
            "Expected lowercase SHA-256 pins")
    directory = args.output.resolve()
    require(not directory.is_relative_to(ROOT) or directory.is_relative_to(ROOT / "artifacts/temp"),
            "COPC observations must remain outside tracked data and runtime assets")
    route, route_digest = candidate(args.candidate_version)
    directory.mkdir()
    sources = []
    for key, digest, filename in sorted(args.cloud, key=lambda row: int(row[0])):
        rows, metadata = scan(Path(filename), digest, route, start, end, args.half_width)
        out = directory / f"{key}.npy"
        with out.open("xb") as output:
            np.save(output, rows.astype("<f8", copy=False), allow_pickle=False)
        sources.append({"sourceId": f"nrcan-copc:{key}", "cloudSha256": digest, **metadata,
                        "retainedReturns": len(rows), "path": out.name, "sha256": sha(out.read_bytes())})
    report = {
        "schemaVersion": 1, "kind": "offline-copc-road-window",
        "candidateContentSha256": route_digest, "intervalMetres": [start, end], "endExclusive": True,
        "halfWidthMetres": args.half_width, "fields": NATIVE_FIELDS, "sources": sources,
        "roadSurfaceVerified": False, "productionReady": False,
    }
    with (directory / "manifest.json").open("x", encoding="ascii") as output:
        output.write(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
