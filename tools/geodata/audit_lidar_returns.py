"""Report where each pinned LiDAR cloud does and does not observe the road corridor."""

import argparse
import io
from pathlib import Path
import re

import numpy as np

from audit_first_release import read_checked
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import HORIZONTAL_EPSG, NATIVE_FIELDS
from sample_lidar_road_window import FIELDS
from sample_metro_vancouver_road_window import HEIGHT_DATUM as METRO_DATUM, SOURCE_PREFIX as METRO_PREFIX, WINDOW_KIND as METRO_KIND


MAX_ARRAY_BYTES = 128 * 1024**2
CGVD2013 = "CGVD2013 orthometric metres"
SOURCE_PREFIXES = {"offline-lidar-road-window": "lidarbc-point-cloud",
                   "offline-copc-road-window": "nrcan-copc", METRO_KIND: METRO_PREFIX}


def read_returns(folder, source, start, end, width):
    name = source["path"]
    require(isinstance(name, str) and re.fullmatch(r"[0-9]{1,13}\.npy", name)
            and source["sourceId"].split(":")[-1] == name[:-4], "Unbound LiDAR source array")
    digest, count = source["sha256"], source["retainedReturns"]
    require(type(count) is int and 0 <= count <= MAX_ARRAY_BYTES // (8 * len(FIELDS)), "Invalid LiDAR return count")
    require(isinstance(digest, str) and re.fullmatch("[a-f0-9]{64}", digest), "Invalid LiDAR array digest")
    with (folder / name).open("rb") as stream:
        packed = stream.read(MAX_ARRAY_BYTES + 1)
    require(len(packed) <= MAX_ARRAY_BYTES and sha(packed) == digest, f"Changed or oversized LiDAR array: {name}")
    with io.BytesIO(packed) as stream:
        require(np.lib.format.read_magic(stream) == (1, 0), "Expected NPY v1 LiDAR array")
        shape, fortran_order, dtype = np.lib.format.read_array_header_1_0(stream)
        offset = stream.tell()
    require(not fortran_order and dtype == np.dtype("<f8") and shape == (count, len(FIELDS))
            and len(packed) - offset == count * len(FIELDS) * 8, "Invalid LiDAR array")
    rows = np.frombuffer(packed, dtype=dtype, offset=offset).reshape(shape)
    require(np.isfinite(rows).all(), "Nonfinite LiDAR returns")
    require(np.all((start <= rows[:, 0]) & (rows[:, 0] < end))
            and np.all(np.abs(rows[:, 1]) <= width)
            and np.all((0 <= rows[:, 3]) & (rows[:, 3] <= 255) & (rows[:, 3] == np.trunc(rows[:, 3]))),
            "LiDAR returns outside the declared window or invalid class")
    return rows


def band_stats(band):
    ground = band[:, 3] == 2

    def describe(z):
        return {"returns": len(z), "nativeZRange": [float(z.min()), float(z.max())] if len(z) else None}

    return {"groundClass": describe(band[ground, 2]), "otherClasses": describe(band[~ground, 2])}


def source_bins(rows, stations, centre):
    axes = rows[:, 0]
    order = np.argsort(axes, kind="stable")
    indices = np.searchsorted(axes, stations, sorter=order)
    result = []
    for start, end, lo, hi in zip(stations[:-1], stations[1:], indices[:-1], indices[1:], strict=True):
        local = rows[order[lo:hi]]
        side = local[:, 1]
        result.append({
            "intervalMetres": [start, end],
            "right": band_stats(local[side < -centre]),
            "centre": band_stats(local[(side >= -centre) & (side < centre)]),
            "left": band_stats(local[side >= centre]),
        })
    return result


def audit(window, digest, start, end, step, centre=1.0):
    manifest = read_checked(window, "manifest.json", digest)
    kind = manifest["kind"]
    require(kind in SOURCE_PREFIXES
            and manifest["schemaVersion"] == 1 and manifest["endExclusive"] is True
            and manifest["roadSurfaceVerified"] is manifest["productionReady"] is False
            and manifest["fields"] == (FIELDS if kind == "offline-lidar-road-window" else NATIVE_FIELDS),
            "Not a supported offline LiDAR observation manifest")
    window_start, window_end = manifest["intervalMetres"]
    width = manifest["halfWidthMetres"]
    require(all(finite(n) for n in (window_start, window_end, start, end, width, step, centre))
            and 0 <= window_start <= start < end <= window_end <= window_start + 2000
            and .5 <= step <= 50 and 0 < centre < width <= 25, "Invalid LiDAR audit window")
    stations = [start, *(s for i in range(1, int(np.ceil((end - start) / step)))
                         if (s := start + i * step) < end), end]
    sources = manifest["sources"]
    require(isinstance(sources, list) and 1 <= len(sources) <= 8, "Invalid LiDAR source inventory")
    reports = []
    ids = set()
    for source in sources:
        source_id = source["sourceId"]
        prefix = SOURCE_PREFIXES[kind]
        require(isinstance(source_id, str) and re.fullmatch(rf"{prefix}:[0-9]{{1,13}}", source_id)
                and source_id not in ids, "Invalid or duplicate LiDAR source ID")
        ids.add(source_id)
        if kind == "offline-lidar-road-window":
            horizontal, datum = manifest["horizontalCRS"], manifest["heightDatum"]
            require(horizontal == "EPSG:3157" and datum == CGVD2013, "Unexpected LidarBC source frame")
        elif kind == METRO_KIND:
            horizontal, datum = source["horizontalCRS"], source["heightDatum"]
            require(horizontal == "EPSG:3157" and datum == METRO_DATUM, "Unexpected Metro Vancouver source frame")
        else:
            horizontal = source["horizontalCRS"]
            datum = CGVD2013 if source["verticalCRS"] == "EPSG:6647" else "Unverified; raw native Z only"
            require(source["heightDatum"] == datum and horizontal in {f"EPSG:{epsg}" for epsg in HORIZONTAL_EPSG},
                    "Unexpected CanElevation source frame")
        rows = read_returns(window, source, window_start, window_end, width)
        reports.append({
            "sourceId": source_id, "observationSha256": source["sha256"], "horizontalCRS": horizontal,
            "heightDatum": datum, "bands": source_bins(rows, stations, centre),
        })
    binding_keys = ("candidateContentSha256", "sourceManifestSha256", "approachSha256")
    bindings = {key: manifest[key] for key in binding_keys if key in manifest}
    require(len(bindings) in (1, 3) and "candidateContentSha256" in bindings
            and all(isinstance(value, str) and re.fullmatch("[a-f0-9]{64}", value) for value in bindings.values()),
            "LiDAR window lacks a route binding")
    return {
        "schemaVersion": 1, "kind": "offline-lidar-return-audit", **bindings, "windowManifestSha256": digest,
        "productionReady": False, "roadSurfaceVerified": False, "collisionVerifiedMetres": 0,
        "continuouslyPlayableMetres": 0, "intervalMetres": [start, end], "stepMetres": step,
        "lateralEdgesMetres": [-width, -centre, centre, width], "sources": reports,
        "limitations": "Intervals exclude their upper end. Lateral offsets are positive to the left; interior "
                       "boundaries belong to the band on their left. Height ranges are per cloud in its native "
                       "datum. Class 2 is ground, not a pavement, shoulder or deck classification. Empty bins "
                       "show a lack of retained returns, not that a road is absent. No clouds are merged.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--window", type=Path, required=True, help="Existing LidarBC, CanElevation, or Metro Vancouver sampler output")
    parser.add_argument("--sha256", required=True, help="Pinned SHA-256 of the window manifest")
    parser.add_argument("--interval", type=float, nargs=2, required=True, metavar=("START_M", "END_M"))
    parser.add_argument("--step-m", type=float, default=2)
    parser.add_argument("--centre-half-width-m", type=float, default=1)
    args = parser.parse_args()
    print(encode(audit(args.window, args.sha256, *args.interval, args.step_m, args.centre_half_width_m)).decode(), end="")
