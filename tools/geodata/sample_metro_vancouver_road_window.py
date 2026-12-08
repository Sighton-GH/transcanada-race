"""Sample one LAS member of Metro Vancouver's pinned 2022 West Vancouver LiDAR archive."""

import argparse
import io
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np

from http_ranges import RangeArchive
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import NATIVE_FIELDS, query_bounds, require_offline
from sample_lidar_road_window import project_returns, source_legs
from structure_requests import candidate


ITEM = "e7044067fc2e4e6499558b33030bcd17"
CATALOGUE = f"https://open-data-portal-metrovancouver.hub.arcgis.com/content/{ITEM}"
LICENCE = "https://open-data-portal-metrovancouver.hub.arcgis.com/pages/Open%20Government%20Licence"
ATTRIBUTION = "Contains information licensed under the Open Government Licence - Metro Vancouver."
ARCHIVE_URL = f"https://www.arcgis.com/sharing/rest/content/items/{ITEM}/data"
SIZE = 18139259329
ETAG = '"220f61fef1c310b088996a2676e2b879-692"'
METADATA = "2022_MV_LiDAR_Metadata.txt"
METADATA_SHA256 = "ed0af6a642b611cd63fd20730aca4969e911b3cba8a9cc24a7c90cfbaba1b4e1"
HEIGHT_DATUM = "CGVD28GVRD2018 native heights; not transformed to CGVD2013"
WINDOW_KIND = "offline-metro-vancouver-lidar-road-window"
SOURCE_PREFIX = "metrovancouver-2022-lidar"
MAX_COMPRESSED_BYTES = 750 * 1024**2
MAX_MEMBER_BYTES = 1536 * 1024**2
MAX_RETURNS = 1_000_000
BLOCK_BYTES = 16 * 1024**2


def sample_points(cloud, axis, nodes, start, end, width, member_bytes):
    import laspy

    with laspy.open(cloud, closefd=False, read_evlrs=False) as source:
        header = source.header
        crs = header.parse_crs()
        require(not header.are_points_compressed and crs is not None and crs.to_epsg() == 3157
                and 0 < header.point_count and header.offset_to_point_data
                + header.point_count * header.point_format.size <= member_bytes,
                "Unexpected LAS header or horizontal CRS")
        requested = query_bounds(axis, nodes, start, end, width, np.full(2, -np.inf), np.full(2, np.inf))
        low, high = requested
        require(np.all(header.mins[:2] <= low) and np.all(high <= header.maxs[:2]),
                "The selected LAS member does not bound the full requested corridor")
        kept, read, matches = 0, 0, []
        for points in source.chunk_iterator(250_000):
            read += len(points)
            x, y = np.asarray(points.x), np.asarray(points.y)
            near = np.flatnonzero((low[0] <= x) & (x <= high[0]) & (low[1] <= y) & (y <= high[1]))
            if not len(near):
                continue
            keep, along, across = project_returns(np.column_stack((x[near], y[near])),
                                                  axis, nodes, start, end, width)
            indices = near[keep]
            if not len(indices):
                continue
            kept += len(indices)
            require(kept <= MAX_RETURNS, "Too many retained points; use a shorter window")
            matches.append(np.column_stack((along, across, np.asarray(points.z)[indices],
                                           np.asarray(points.classification)[indices],
                                           np.asarray(points.return_number)[indices],
                                           np.asarray(points.number_of_returns)[indices],
                                           np.asarray(points.point_source_id)[indices])))
        require(read == header.point_count, "Incomplete LAS point stream")
    # Consume ZIP member through EOF so ZipFile verifies the member CRC.
    while cloud.read(1024 * 1024):
        pass
    rows = np.concatenate(matches) if matches else np.empty((0, len(NATIVE_FIELDS)))
    require(np.isfinite(rows).all(), "Nonfinite raw returns")
    return rows, read


def collect(tile, start, end, width, output, cache):
    require(isinstance(tile, str) and re.fullmatch(r"[0-9]{6}_[0-9]{7}\.las", tile), "Invalid LAS member name")
    require(all(finite(number) for number in (start, end, width))
            and 0 <= start < end <= start + 2000 and 0 < width <= 25, "Invalid or unbounded LiDAR window")
    output, cache = require_offline(output), require_offline(cache)
    require(output.parent.is_dir() and not output.exists(), "Choose a new observation directory")
    route, digest = candidate("ottawa-v2")
    axis, nodes = source_legs(route, start, end)
    with RangeArchive(ARCHIVE_URL, cache, budget_bytes=MAX_COMPRESSED_BYTES + 2 * BLOCK_BYTES,
                      maximum_request_bytes=BLOCK_BYTES, expected_etag=ETAG, expected_size=SIZE) as raw:
        with io.BufferedReader(raw, buffer_size=BLOCK_BYTES) as buffered, ZipFile(buffered) as archive:
            meta, member = archive.getinfo(METADATA), archive.getinfo(tile)
            require(meta.file_size <= 32 * 1024 and sha(archive.read(meta)) == METADATA_SHA256,
                    "Changed vertical metadata")
            require(member.compress_type == ZIP_DEFLATED and 0 < member.compress_size <= MAX_COMPRESSED_BYTES
                    and 0 < member.file_size <= MAX_MEMBER_BYTES, "Unsupported or oversized LAS member")
            with archive.open(member) as cloud:
                rows, read = sample_points(cloud, axis, nodes, start, end, width, member.file_size)
        acquired = raw.acquired_bytes
    out = io.BytesIO()
    np.save(out, rows.astype("<f8", copy=False), allow_pickle=False)
    data = out.getbuffer()
    tile_key = tile.replace("_", "").removesuffix(".las")
    name = tile_key + ".npy"
    report = {
        "schemaVersion": 1, "kind": WINDOW_KIND,
        "candidateContentSha256": digest, "intervalMetres": [start, end], "endExclusive": True,
        "halfWidthMetres": width, "fields": NATIVE_FIELDS,
        "archiveUrl": ARCHIVE_URL, "archiveETag": ETAG, "archiveBytes": SIZE,
        "catalogue": CATALOGUE, "licence": LICENCE, "attribution": ATTRIBUTION,
        "metadataSha256": METADATA_SHA256, "roadSurfaceVerified": False, "productionReady": False,
        "sources": [{"sourceId": f"{SOURCE_PREFIX}:{tile_key}", "archiveMember": tile,
                     "memberCRC32": f"{member.CRC:08x}", "memberBytes": member.file_size,
                     "compressedMemberBytes": member.compress_size, "horizontalCRS": "EPSG:3157",
                     "heightDatum": HEIGHT_DATUM, "nativePointsRead": read, "retainedReturns": len(rows),
                     "path": name, "sha256": sha(data)}],
    }
    output.mkdir()
    with (output / name).open("xb") as file:
        file.write(data)
    (output / "manifest.json").write_bytes(encode(report))
    return {"manifestSha256": sha(encode(report)), "newArchiveBytes": acquired, "retainedReturns": len(rows)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tile", required=True, help="Exact .las member name in the pinned archive")
    parser.add_argument("--interval", required=True, nargs=2, type=float, metavar=("START_M", "END_M"))
    parser.add_argument("--half-width", default=6.0, type=float, metavar="M")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--range-cache", required=True, type=Path)
    args = parser.parse_args()
    print(encode(collect(args.tile, *args.interval, args.half_width, args.output, args.range_cache)).decode(), end="")
