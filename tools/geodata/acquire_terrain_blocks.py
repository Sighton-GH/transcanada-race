#!/usr/bin/env python3
"""Acquire validated native 512x512 blocks from the pinned public MRDEM COG.

This is a narrow offline preparation step. It never downloads the whole raster,
never synthesizes missing elevations, and does not certify road or collision height.
"""

import argparse
import io
import json
import math
import re
import sys
import tempfile
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window

from package_refined_overlays import ROOT, require, sha


BLOCK_SIZE = 512
MAX_BLOCKS_PER_PLAN = 512
SOURCE_LEDGER = ROOT / "assets/geodata/national-elevation-provenance-ottawa-v2.json"
SUPPORTED_URL = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif"
PUBLIC = ROOT / "public"
DIST = ROOT / "dist"
TEMP = ROOT / "artifacts/temp"
HEX64 = re.compile(r"[0-9a-f]{64}")


def cache_folder(cache, etag):
    return Path(cache) / sha(etag.encode())[:16]


def _normalized_block(array, context):
    require(array.shape == (BLOCK_SIZE, BLOCK_SIZE), f"{context} is not a 512x512 raster block")
    require(array.dtype == np.dtype("<f4"), f"{context} is not little-endian float32")
    return np.ascontiguousarray(array)


def _pixel_sha(array):
    return sha(_normalized_block(array, "Terrain block").tobytes(order="C"))


def load_block(folder, row, column, expected_sha=None):
    """Load one validated native block and its lowercase ASCII digest stamp."""
    folder = Path(folder)
    base = f"{row}-{column}"
    pixels_path = folder / f"{base}.npy"
    sha_path = folder / f"{base}.sha256"
    missing = [str(path) for path in (pixels_path, sha_path) if not path.is_file()]
    if missing:
        raise FileNotFoundError(f"Missing cached terrain block {row}:{column}: {', '.join(missing)}")

    try:
        stamp_raw = sha_path.read_bytes()
        stamp = stamp_raw.decode("ascii")
    except UnicodeDecodeError as error:
        raise ValueError(f"Cached terrain block {row}:{column} digest is not ASCII") from error
    require(HEX64.fullmatch(stamp[:-1] if stamp.endswith("\n") else stamp) is not None
            and stamp.count("\n") <= 1 and ("\n" not in stamp[:-1]),
            f"Cached terrain block {row}:{column} digest stamp is not lowercase SHA-256")
    stored = stamp[:-1] if stamp.endswith("\n") else stamp

    try:
        with pixels_path.open("rb") as stream:
            array = np.load(stream, allow_pickle=False)
    except Exception as error:
        raise ValueError(f"Cached terrain block {row}:{column} pixels cannot be loaded") from error
    require(isinstance(array, np.ndarray), f"Cached terrain block {row}:{column} is not a NumPy array")
    array = _normalized_block(array, f"Cached terrain block {row}:{column}")
    actual = sha(array.tobytes(order="C"))
    require(actual == stored,
            f"Cached terrain block {row}:{column} changed or is corrupt: stored {stored}, actual {actual}")
    if expected_sha is not None:
        require(type(expected_sha) is str and HEX64.fullmatch(expected_sha) is not None,
                f"Expected digest for terrain block {row}:{column} is not lowercase SHA-256")
        require(actual == expected_sha,
                f"Cached terrain block {row}:{column} does not match the source ledger: "
                f"expected {expected_sha}, actual {actual}")
    return array, actual


def atomic_write(path, raw):
    """Byte atomic write matching compile_world."""
    if path.is_file() and path.read_bytes() == raw:
        return
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".compile-", delete=False) as temporary:
        temporary_path = Path(temporary.name)
        temporary.write(raw)
    try:
        temporary_path.replace(path)
    finally:
        temporary_path.unlink(missing_ok=True)


def _npy_bytes(array):
    buffer = io.BytesIO()
    np.save(buffer, array, allow_pickle=False)
    return buffer.getvalue()


def _finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _digest_map(source):
    pinned = {}
    require(isinstance(source.get("blocks"), list), "MRDEM source ledger has no block list")
    for entry in source["blocks"]:
        require(isinstance(entry, dict) and type(entry.get("row")) is int and type(entry.get("column")) is int,
                "MRDEM source ledger contains an invalid block identifier")
        key = entry["row"], entry["column"]
        digest = entry.get("pixelArraySha256")
        require(type(digest) is str and HEX64.fullmatch(digest) is not None,
                f"MRDEM source ledger contains an invalid digest for block {key[0]}:{key[1]}")
        require(pinned.get(key, digest) == digest, f"Conflicting ledger digests for block {key[0]}:{key[1]}")
        pinned[key] = digest
    return pinned


def load_source_ledger(path=None):
    path = SOURCE_LEDGER if path is None else Path(path)
    source = json.loads(path.read_text())
    require(isinstance(source, dict), "MRDEM source ledger is not an object")
    require(source.get("sourceUrl") == SUPPORTED_URL, "Unsupported terrain source URL")
    etag = source.get("sourceETag")
    require(type(etag) is str and etag.startswith('"') and etag.endswith('"') and not etag.startswith("W/"),
            "Pinned terrain source does not have a strong ETag")
    require(type(source.get("sourceRasterWidth")) is int and source["sourceRasterWidth"] > 0
            and type(source.get("sourceRasterHeight")) is int and source["sourceRasterHeight"] > 0,
            "Pinned terrain source dimensions are invalid")
    transform = source.get("sourceAffineTransform")
    require(isinstance(transform, list) and len(transform) == 6 and all(_finite_number(x) for x in transform),
            "Pinned terrain affine transform is invalid")
    require(source.get("sourceCRS") == "EPSG:3979", "Pinned terrain CRS is not EPSG:3979")
    require(_finite_number(source.get("sourceNoData"))
            and _finite_number(source.get("sourceBandScaleApplied"))
            and _finite_number(source.get("sourceBandOffsetApplied")),
            "Pinned terrain band metadata is invalid")
    return source


def validate_plan(plan, source):
    require(isinstance(plan, dict) and plan.get("schemaVersion") == 1
            and plan.get("kind") == "offline-mrdem-terrain-plan", "Invalid offline MRDEM terrain plan")
    plan_source = plan.get("source")
    require(isinstance(plan_source, dict), "Terrain plan has no source object")
    require(plan_source.get("url") == source["sourceUrl"], "Terrain plan URL does not match the pinned source")
    require(plan_source.get("etag") == source["sourceETag"], "Terrain plan ETag does not match the pinned source")
    require(isinstance(plan.get("blocks"), list) and 0 < len(plan["blocks"]) <= MAX_BLOCKS_PER_PLAN,
            "Terrain plan must request between 1 and 512 native blocks")

    width, height = source["sourceRasterWidth"], source["sourceRasterHeight"]
    blocks, seen = [], set()
    for entry in plan["blocks"]:
        require(isinstance(entry, dict) and type(entry.get("row")) is int and type(entry.get("column")) is int,
                "Terrain plan block row/column must be integers")
        row, column = entry["row"], entry["column"]
        key = row, column
        require(key not in seen, f"Duplicate terrain block request {row}:{column}")
        seen.add(key)
        require(row >= 0 and column >= 0 and (row + 1) * BLOCK_SIZE <= height
                and (column + 1) * BLOCK_SIZE <= width,
                f"Terrain block {row}:{column} is outside the pinned raster or is partial")
        blocks.append(key)
    return sorted(blocks)


def checked_cache_root(cache):
    resolved = Path(cache).resolve()
    require(resolved != PUBLIC and PUBLIC not in resolved.parents,
            "Do not write terrain blocks into public/")
    require(resolved != DIST and DIST not in resolved.parents,
            "Do not write terrain blocks into dist/")
    require((resolved != ROOT and ROOT not in resolved.parents) or TEMP in resolved.parents,
            "Terrain block cache must be external or inside artifacts/temp/")
    return resolved


def _require_remote_metadata(remote, source):
    require(remote.count == 1, "Pinned terrain source is not single-band")
    require(remote.width == source["sourceRasterWidth"] and remote.height == source["sourceRasterHeight"],
            "Pinned terrain source dimensions do not match the ledger")
    require(list(remote.transform)[:6] == list(source["sourceAffineTransform"]),
            "Pinned terrain affine transform does not match the ledger")
    require(remote.crs is not None and remote.crs.to_epsg() == 3979, "Pinned terrain CRS is not EPSG:3979")
    require(tuple(remote.block_shapes) == ((BLOCK_SIZE, BLOCK_SIZE),),
            "Pinned terrain source does not use native 512x512 blocks")
    require(len(remote.dtypes) == 1 and remote.dtypes[0].lower() == "float32",
            "Pinned terrain source datatype is not float32")
    require(remote.nodata == source["sourceNoData"], "Pinned terrain NoData value does not match the ledger")
    require(len(remote.scales) == 1 and remote.scales[0] == source["sourceBandScaleApplied"],
            "Pinned terrain band scale does not match the ledger")
    require(len(remote.offsets) == 1 and remote.offsets[0] == source["sourceBandOffsetApplied"],
            "Pinned terrain band offset does not match the ledger")


def _download_missing(folder, missing, source, pinned):
    url, etag = source["sourceUrl"], source["sourceETag"]
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                      CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                      GDAL_HTTP_TIMEOUT="30",
                      GDAL_HTTP_MAX_RETRY="2",
                      GDAL_HTTP_HEADERS=f"If-Match: {etag}",
                      VSI_CACHE="TRUE",
                      VSI_CACHE_SIZE="16777216",
                      GDAL_CACHEMAX=32 * 1024 * 1024), rasterio.open(url) as remote:
        _require_remote_metadata(remote, source)
        acquired = {}
        for row, column in missing:
            try:
                array = remote.read(1, window=Window(column * BLOCK_SIZE, row * BLOCK_SIZE,
                                                     BLOCK_SIZE, BLOCK_SIZE))
            except rasterio.errors.RasterioError as error:
                raise ValueError(f"Reading terrain block {row}:{column} failed: {error}") from error
            array = _normalized_block(array, f"Downloaded terrain block {row}:{column}")
            digest = sha(array.tobytes(order="C"))
            expected = pinned.get((row, column))
            require(expected is None or digest == expected,
                    f"Downloaded terrain block {row}:{column} does not match the source ledger: "
                    f"expected {expected}, actual {digest}")
            base = folder / f"{row}-{column}"
            atomic_write(base.with_suffix(".npy"), _npy_bytes(array))
            atomic_write(base.with_suffix(".sha256"), f"{digest}\n".encode("ascii"))
            acquired[row, column] = digest
    return acquired


def acquire(plan_path, cache):
    cache_root = checked_cache_root(cache)
    source = load_source_ledger()
    plan = json.loads(Path(plan_path).read_text())
    blocks = validate_plan(plan, source)
    pinned = _digest_map(source)
    folder = cache_folder(cache_root, source["sourceETag"]).resolve()
    require(folder.parent == cache_root, "Terrain block version folder escapes its cache root")

    reused, missing = {}, []
    for row, column in blocks:
        base = folder / f"{row}-{column}"
        if not base.with_suffix(".npy").exists() and not base.with_suffix(".sha256").exists():
            missing.append((row, column))
            continue
        try:
            _, digest = load_block(folder, row, column, pinned.get((row, column)))
        except (OSError, ValueError) as error:
            raise ValueError(f"Cached terrain block {row}:{column} is invalid and will not be overwritten: {error}") from error
        reused[row, column] = digest

    acquired = {}
    if missing:
        folder.mkdir(parents=True, exist_ok=True)
        try:
            acquired = _download_missing(folder, missing, source, pinned)
        except Exception as error:
            raise ValueError(f"Acquisition incomplete: {error}") from error
    return {"reused": len(reused), "acquired": len(acquired), "blocks": len(blocks),
            "cacheFolder": str(folder), "missing": missing}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--cache", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        result = acquire(args.plan, args.cache)
    except Exception as error:
        print(f"acquire_terrain_blocks: {error}", file=sys.stderr)
        return 1
    print(f"Reused {result['reused']} cached terrain blocks; acquired {result['acquired']} terrain blocks.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
