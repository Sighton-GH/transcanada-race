"""Extract raw, source-aligned returns from pinned LidarBC LAZ files."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from package_refined_overlays import require
from structure_requests import ROOT, candidate


FIELDS = ["chainageM", "signedOffsetM", "orthometricM", "class", "return", "returnCount", "pointSourceId"]


def source_legs(route, start, end, *, horizontal_epsg=3157):
    require(route["coordinateReferenceSystem"] == "EPSG:4617", "Expected NAD83(CSRS) route coordinates")
    points = np.asarray(route["points"])
    axis = points[:, 2]
    require(axis[0] <= start < end <= axis[-1], "Window is outside the canonical route")
    first = max(0, np.searchsorted(axis, start, side="left") - 1)
    last = min(len(points), np.searchsorted(axis, end, side="right") + 1)
    legs = points[first:last]
    e, n = Transformer.from_crs(4617, horizontal_epsg, always_xy=True).transform(legs[:, 0], legs[:, 1], errcheck=True)
    return legs[:, 2], np.column_stack((e, n))


def project_returns(xy, axis, nodes, start, end, half_width):
    best = np.full(len(xy), np.inf)
    along, across = np.empty(len(xy)), np.empty(len(xy))
    for i, (a, b) in enumerate(zip(nodes[:-1], nodes[1:], strict=True)):
        delta, diff = b - a, xy - a
        squared_length = delta @ delta
        require(squared_length > 0, "Canonical route contains a collapsed leg")
        fraction = np.clip((diff @ delta) / squared_length, 0, 1)
        residual = diff - fraction[:, None] * delta
        squared = np.einsum("ij,ij->i", residual, residual)
        closer = squared < best
        along[closer] = axis[i] + fraction[closer] * (axis[i + 1] - axis[i])
        signed = delta[0] * diff[closer, 1] - delta[1] * diff[closer, 0]
        across[closer] = np.copysign(np.sqrt(squared[closer]), signed)
        best[closer] = squared[closer]
    keep = (best <= half_width ** 2) & (start <= along) & (along < end)
    return keep, along[keep], across[keep]


def scan(path, expected_digest, axis, nodes, start, end, half_width):
    import laspy

    with path.open("rb") as source:
        require(hashlib.file_digest(source, "sha256").hexdigest() == expected_digest, f"Changed LAZ: {path.name}")
    # Use the full adjacent legs for nearest-point assignment, but read only
    # the requested interval's conservative envelope.
    internal = nodes[(start < axis) & (axis < end)]
    ends = np.array([np.interp([start, end], axis, nodes[:, i]) for i in range(2)]).T
    window = np.vstack((internal, ends))
    low = window.min(axis=0) - half_width
    high = window.max(axis=0) + half_width
    matches = []
    read = 0
    with laspy.open(path, laz_backend=laspy.LazBackend.Lazrs) as source:
        horizontal, vertical = source.header.parse_crs().sub_crs_list
        require(horizontal.to_epsg() == 3157 and vertical.to_epsg() == 6647,
                f"Expected EPSG:3157 horizontal and EPSG:6647 vertical datum: {path.name}")
        for chunk in source.chunk_iterator(1_000_000):
            x, y = np.asarray(chunk.x), np.asarray(chunk.y)
            read += len(x)
            nearby = np.flatnonzero((low[0] <= x) & (x <= high[0]) & (low[1] <= y) & (y <= high[1]))
            if len(nearby) == 0:
                continue
            xy = np.column_stack((x[nearby], y[nearby]))
            keep, along, across = project_returns(xy, axis, nodes, start, end, half_width)
            if not keep.any():
                continue
            selected = nearby[keep]
            matches.append(np.column_stack((along, across, np.asarray(chunk.z)[selected],
                                             np.asarray(chunk.classification)[selected],
                                             np.asarray(chunk.return_number)[selected],
                                             np.asarray(chunk.number_of_returns)[selected],
                                             np.asarray(chunk.point_source_id)[selected])))
        require(read == source.header.point_count, f"Incomplete cloud read: {path.name}")
    rows = np.concatenate(matches) if matches else np.empty((0, len(FIELDS)))
    require(np.isfinite(rows).all(), f"Nonfinite raw returns: {path.name}")
    return rows, read


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate-version", default="ottawa-v2")
    parser.add_argument("--interval", type=float, nargs=2, required=True, metavar=("START_M", "END_M"))
    parser.add_argument("--half-width", type=float, default=6, metavar="M")
    parser.add_argument("--cloud", nargs=3, action="append", required=True, metavar=("OBJECT_ID", "SHA256", "LAZ"))
    parser.add_argument("--output", type=Path, required=True, help="New directory outside repository or in artifacts/temp")
    args = parser.parse_args()
    start, end = args.interval
    require(0 <= start < end <= start + 2000 and 0 < args.half_width <= 25, "Invalid or unbounded route window")
    ids = [row[0] for row in args.cloud]
    require(0 < len(ids) <= 8 and all(key.isascii() and key.isdecimal() for key in ids)
            and len(set(ids)) == len(ids), "Expected distinct LidarBC object IDs")
    require(len({row[1] for row in args.cloud}) == len(ids)
            and all(len(digest) == 64 and set(digest) <= set("0123456789abcdef") for _, digest, _ in args.cloud),
            "Expected lowercase SHA-256 pins")
    directory = args.output.resolve()
    require(not directory.is_relative_to(ROOT) or directory.is_relative_to(ROOT / "artifacts/temp"),
            "LiDAR observations must remain outside tracked data and runtime assets")
    route, route_digest = candidate(args.candidate_version)
    axis, nodes = source_legs(route, start, end)
    directory.mkdir()
    sources = []
    for key, digest, filename in sorted(args.cloud, key=lambda row: int(row[0])):
        rows, read = scan(Path(filename), digest, axis, nodes, start, end, args.half_width)
        out = directory / f"{key}.npy"
        with out.open("xb") as output:
            np.save(output, rows.astype("<f8", copy=False), allow_pickle=False)
        sources.append({"sourceId": f"lidarbc-point-cloud:{key}", "cloudSha256": digest,
                        "nativePointsRead": read, "retainedReturns": len(rows), "path": out.name,
                        "sha256": hashlib.sha256(out.read_bytes()).hexdigest()})
    report = {
        "schemaVersion": 1, "kind": "offline-lidar-road-window",
        "candidateContentSha256": route_digest, "horizontalCRS": "EPSG:3157",
        "heightDatum": "CGVD2013 orthometric metres", "intervalMetres": [start, end], "endExclusive": True,
        "halfWidthMetres": args.half_width, "fields": FIELDS, "sources": sources,
        "roadSurfaceVerified": False, "productionReady": False,
    }
    with (directory / "manifest.json").open("x", encoding="ascii") as output:
        output.write(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
