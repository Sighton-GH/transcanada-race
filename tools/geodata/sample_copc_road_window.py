"""Read full-resolution CanElevation COPC returns from local files or pinned HTTP ranges."""

import argparse
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

import numpy as np

from http_ranges import RangeArchive
from package_refined_overlays import ROOT, require, sha
from sample_lidar_road_window import FIELDS, project_returns, source_legs
from structure_requests import candidate


NATIVE_FIELDS = [*FIELDS[:2], "nativeZ", *FIELDS[3:]]
HORIZONTAL_EPSG = (3157, 2955, 2956)  # NAD83(CSRS), UTM zones 10 to 12.
COPC_HOST = 'canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com'
REMOTE_BUDGET = 64 * 1024**2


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


def scan_stream(source, label, route, start, end, half_width):
    from laspy import CopcReader
    from laspy.copc import Bounds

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
    require(np.isfinite(rows).all(), f"Nonfinite raw returns: {label}")
    return rows, {**reference, "cloudHeaderPointCount": point_count, "boundsReturnedCount": len(points),
                  "bounds": [value.tolist() for value in bounds]}


def scan(path, digest, route, start, end, half_width):
    with path.open("rb") as source:
        require(hashlib.file_digest(source, "sha256").hexdigest() == digest, f"Changed COPC input: {path.name}")
        source.seek(0)
        return scan_stream(source, path.name, route, start, end, half_width)


class CopcRangeArchive(RangeArchive):
    def __init__(self, url, etag, size, cache):
        self.used = {}
        super().__init__(url, cache, budget_bytes=min(REMOTE_BUDGET, size - 1), expected_etag=etag, expected_size=size)

    def acquire(self, start, length):
        data = super().acquire(start, length)
        if length:
            self.used[start, length] = sha(data)
        return data


def remote_identity(url, etag, size):
    parts = urlsplit(url)
    require(url == f'https://{COPC_HOST}{parts.path}'
            and re.fullmatch(r'/pointclouds_nuagespoints/(?:[A-Za-z0-9_\-.%]+/)+[A-Za-z0-9_\-.%]+\.copc\.laz', parts.path)
            and all(segment not in ('.', '..') for segment in parts.path.split('/')),
            'Only canonical public CanElevation COPC object URLs are allowed')
    require(re.fullmatch(r'"[0-9a-f]{32}(?:-[1-9][0-9]*)?"', etag)
            and re.fullmatch(r'[1-9][0-9]{0,11}', size) and int(size) > 8,
            'Remote COPC requires a strong S3 ETag and a pinned object size')
    return int(size)


def scan_remote(url, etag, size, cache, route, start, end, half_width):
    checked_size = remote_identity(url, etag, size)
    with CopcRangeArchive(url, etag, checked_size, cache) as source:
        rows, metadata = scan_stream(source, urlsplit(url).path.rsplit('/', 1)[-1], route, start, end, half_width)
        ranges = [{'start': offset, 'length': length, 'sha256': digest}
                  for (offset, length), digest in sorted(source.used.items())]
    return rows, {'cloudUrl': url, 'cloudETag': etag, 'cloudBytes': checked_size,
                  'cloudSha256': None, 'rangeReads': ranges, **metadata}


def require_offline(path):
    directory = path.resolve()
    require(not directory.is_relative_to(ROOT) or directory.is_relative_to(ROOT / "artifacts/temp"),
            "COPC observations must remain outside tracked data and runtime assets")
    return directory


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    route_choice = parser.add_mutually_exclusive_group()
    route_choice.add_argument("--candidate-version", default="ottawa-v2")
    route_choice.add_argument("--calgary-build", type=Path, help="Scan the Calgary branch from an offline first-release build")
    parser.add_argument("--interval", type=float, nargs=2, required=True, metavar=("START_M", "END_M"))
    parser.add_argument("--half-width", type=float, default=6, metavar="M")
    parser.add_argument("--cloud", nargs=3, action="append", metavar=("OBJECT_ID", "SHA256", "COPC"))
    parser.add_argument("--remote-cloud", nargs=4, action="append", metavar=("OBJECT_ID", "ETAG", "BYTES", "URL"))
    parser.add_argument("--range-cache", type=Path)
    parser.add_argument("--output", type=Path, required=True, help="New directory outside repository or in artifacts/temp")
    args = parser.parse_args()
    start, end = args.interval
    require(0 <= start < end <= start + 2000 and 0 < args.half_width <= 25, "Invalid or unbounded route window")
    local = args.cloud or []
    remote = args.remote_cloud or []
    require(bool(local) != bool(remote), 'Choose exactly one of --cloud and --remote-cloud')
    require(bool(remote) == (args.range_cache is not None), '--range-cache is required exactly with --remote-cloud')
    inputs = local or remote
    ids = [row[0] for row in inputs]
    require(0 < len(ids) <= 8 and all(key.isascii() and key.isdecimal() and len(key) <= 12 for key in ids)
            and len(set(map(int, ids))) == len(ids), "Expected distinct CanElevation object IDs")
    if local:
        require(len({row[1] for row in local}) == len(ids)
                and all(len(digest) == 64 and set(digest) <= set("0123456789abcdef") for _, digest, _ in local),
                "Expected lowercase SHA-256 pins")
    if remote:
        require(len({(url, etag) for _, etag, _, url in remote}) == len(remote),
                "Expected distinct remote COPC objects")
        for _, etag, size, url in remote:
            remote_identity(url, etag, size)
    directory = require_offline(args.output)
    cache = require_offline(args.range_cache) if args.range_cache is not None else None
    if args.calgary_build is None:
        route, route_digest = candidate(args.candidate_version)
        binding = {"candidateContentSha256": route_digest}
    else:
        from plan_copc_acquisition import calgary_route

        points, binding = calgary_route(args.calgary_build)
        route = {"coordinateReferenceSystem": "EPSG:4617", "points": points}
    require(route["points"][0][2] <= start < end <= route["points"][-1][2], "Window is outside the selected source route")
    directory.mkdir()
    sources = []
    for key, *source in sorted(inputs, key=lambda row: int(row[0])):
        if remote:
            etag, size, url = source
            rows, metadata = scan_remote(url, etag, size, cache, route, start, end, args.half_width)
        else:
            digest, filename = source
            rows, scan_metadata = scan(Path(filename), digest, route, start, end, args.half_width)
            metadata = {'cloudSha256': digest, **scan_metadata}
        out = directory / f"{key}.npy"
        with out.open("xb") as output:
            np.save(output, rows.astype("<f8", copy=False), allow_pickle=False)
        sources.append({"sourceId": f"nrcan-copc:{key}", **metadata,
                        "retainedReturns": len(rows), "path": out.name, "sha256": sha(out.read_bytes())})
    report = {
        "schemaVersion": 1, "kind": "offline-copc-road-window",
        **binding, "intervalMetres": [start, end], "endExclusive": True,
        "halfWidthMetres": args.half_width, "fields": NATIVE_FIELDS, "sources": sources,
        "roadSurfaceVerified": False, "productionReady": False,
    }
    with (directory / "manifest.json").open("x", encoding="ascii") as output:
        output.write(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
