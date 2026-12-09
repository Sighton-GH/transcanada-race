"""Fetch a bounded CanElevation bare-earth or visible-surface crop."""

import argparse
import io
from pathlib import Path
from urllib.request import Request, urlopen

import numpy as np
import rasterio
from rasterio.windows import Window

from audit_first_release import read_checked
from compile_world import atomic_write
from package_refined_overlays import encode, require, sha
from sample_copc_road_window import require_offline


URL = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/2_3-mosaic-1m-dtm.tif"
ETAG = '"6af5ce3ffc6d44efff8a6c179cca19b3-487"'
AFFINE = (1., 0., -2000000., 0., -1., 500000.)
SIZE = 500_000
MAX_SIDE = 1024
NODATA = -32767.
PRODUCTS = {
    "dtm": (URL, ETAG, "offline-hrdem-1m-ground-crop", "ground.npy"),
    "dsm": (URL.replace("-dtm.tif", "-dsm.tif"), '"c54439cc879d959f68a2899b610a9308-497"',
            "offline-hrdem-1m-visible-surface-crop", "surface.npy"),
}


def verify_etag(url, etag):
    with urlopen(Request(url, headers={"If-Match": etag}, method="HEAD"), timeout=20) as response:
        require(response.headers.get("ETag") == etag, "CanElevation 1 m source changed")


def checked_crop(crop):
    r, c, r1, c1 = crop
    require(all(type(v) is int for v in crop) and 0 <= r < r1 <= SIZE and 0 <= c < c1 <= SIZE
            and 2 <= r1 - r <= MAX_SIDE and 2 <= c1 - c <= MAX_SIDE, "Invalid or unbounded 1 m crop")
    return r, c, r1, c1


def acquire(output, crop, *, product="dtm"):
    output = require_offline(output)
    require(output.parent.is_dir() and not output.exists(), "Choose a new offline crop directory")
    r, c, r1, c1 = checked_crop(crop)
    url, etag, kind, name = PRODUCTS[product]
    verify_etag(url, etag)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
                      GDAL_HTTP_HEADERS=f"If-Match: {etag}", GDAL_HTTP_TIMEOUT="30", GDAL_HTTP_MAX_RETRY="1",
                      GDAL_CACHEMAX=32 * 1024**2):
        with rasterio.open(url) as source:
            require(source.crs.to_epsg() == 3979 and tuple(source.transform)[:6] == AFFINE
                    and source.shape == (SIZE, SIZE) and source.nodata == NODATA
                    and source.scales == (1.,) and source.offsets == (0.,) and source.count == 1
                    and source.dtypes == ("float32",), "Unexpected CanElevation 1 m ground grid")
            pixels = source.read(1, window=Window(c, r, c1 - c, r1 - r))
    verify_etag(url, etag)
    require(pixels.shape == (r1-r, c1-c) and np.isfinite(pixels).all() and (pixels != NODATA).all(),
            "CanElevation crop contains missing heights")
    array = io.BytesIO()
    np.save(array, pixels.astype("<f4", copy=False), allow_pickle=False)
    raw = array.getvalue()
    report = dict(schemaVersion=1, kind=kind, productionReady=False,
                  sourceUrl=url, sourceETag=etag, sourceCRS="EPSG:3979", sourceAffineTransform=AFFINE,
                  verticalDatum="CGVD2013 orthometric metres", sourceWindow=crop, path=name,
                  pixelArraySha256=sha(pixels.astype("<f4", copy=False).tobytes()), bytes=len(raw), sha256=sha(raw),
                  attribution="Contains information licensed under the Open Government Licence - Canada (CanElevation HRDEM).")
    body = encode(report)
    output.mkdir()
    atomic_write(output / name, raw)
    atomic_write(output / "manifest.json", body)
    return {"manifestSha256": sha(body), "pixelArraySha256": report["pixelArraySha256"]}


def read_crop(folder, digest, *, product="dtm"):
    url, etag, kind, name = PRODUCTS[product]
    manifest = read_checked(folder, "manifest.json", digest)
    require(manifest["kind"] == kind and manifest["schemaVersion"] == 1
            and manifest["productionReady"] is False and manifest["path"] == name
            and manifest["sourceUrl"] == url and manifest["sourceETag"] == etag
            and manifest["sourceCRS"] == "EPSG:3979" and tuple(manifest["sourceAffineTransform"]) == AFFINE
            and manifest["verticalDatum"] == "CGVD2013 orthometric metres", f"Mismatched 1 m {product.upper()} crop")
    r, c, r1, c1 = checked_crop(manifest["sourceWindow"])
    shape = (r1 - r, c1 - c)
    pixel_bytes = 4 * shape[0] * shape[1]
    with (folder / name).open("rb") as source:
        raw = source.read(pixel_bytes + 1024)
    require(len(raw) == manifest["bytes"] and sha(raw) == manifest["sha256"], "Changed 1 m crop")
    with io.BytesIO(raw) as source:
        require(np.lib.format.read_magic(source) == (1, 0), "Expected NPY v1 crop")
        dimensions, fortran, dtype = np.lib.format.read_array_header_1_0(source)
        offset = source.tell()
    require(dimensions == shape and not fortran and dtype == np.dtype("<f4") and len(raw) - offset == pixel_bytes
            and sha(raw[offset:]) == manifest["pixelArraySha256"], "Invalid 1 m crop pixels")
    heights = np.frombuffer(raw, dtype="<f4", offset=offset).reshape(shape)
    require(np.isfinite(heights).all() and (heights != NODATA).all(), "Missing 1 m crop heights")
    return manifest, heights


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pixels", nargs=4, type=int, required=True, metavar=("ROW0", "COL0", "ROW1", "COL1"))
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--product", choices=PRODUCTS, default="dtm", help="DTM is bare earth; DSM includes visible objects")
    args = parser.parse_args()
    print(encode(acquire(args.output, args.pixels, product=args.product)).decode(), end="")
