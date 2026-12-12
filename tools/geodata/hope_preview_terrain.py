"""Sample pinned MRDEM patch vertices for the offline Hope development drive."""

from functools import lru_cache

import numpy as np
from pyproj import Transformer
from pyproj.enums import TransformDirection

from audit_first_release import read_checked
from compile_calgary_bridge_fixture import surface
from compile_terrain import CELL, PATCH, PROJECTED_CRS
from package_refined_overlays import require
from sample_copc_road_window import require_offline
from vertical import GEOID_SHA256


TERRAIN_SHA = "fe5b549b196c52059fa45be70dde982519bbf2a58482953d7a99dd8bab04f2e2"
ROUTE_SHA = "5cfa562e30edce981d2b909962e6a5af2b80c46c087a585ef6bad9a4bda4138a"
TO_GRID = Transformer.from_crs(4979, PROJECTED_CRS, always_xy=True)
FROM_ECEF = Transformer.from_crs(4978, 4979, always_xy=True)


@lru_cache(maxsize=2)
def _inputs(build):
    release = require_offline(build) / "first-release"
    manifest = read_checked(release / "terrain", "manifest.json", TERRAIN_SHA)
    plan = read_checked(release, "terrain-plan.json", manifest["planSha256"])
    require(manifest["kind"] == "offline-first-release-terrain-manifest"
            and plan["kind"] == "offline-mrdem-terrain-plan"
            and manifest["productionReady"] is plan["productionReady"] is False
            and manifest["candidateContentSha256"] == plan["candidateContentSha256"] == ROUTE_SHA
            and manifest["nativeSpacingMetres"] == plan["nativeSpacingMetres"] == CELL
            and manifest["patchIntervals"] == plan["patchIntervals"] == PATCH
            and manifest["source"]["sourceCRS"] == f"EPSG:{PROJECTED_CRS}"
            and manifest["verticalTransformation"]["sourceSha256"] == GEOID_SHA256,
            "Wrong Hope terrain grid or datum")
    refs = {(ref["row"], ref["column"]): ref for ref in manifest["patches"]}
    return manifest, plan["northwestPixelCentre"], refs


def terrain_provenance(build):
    manifest, _, _ = _inputs(build)
    return {"terrainManifestSha256": TERRAIN_SHA, "canonicalRouteSha256": ROUTE_SHA,
            "method": "Bilinear interpolation in EPSG:3979 of WGS84 ellipsoidal heights recovered from native patches.",
            **{k: manifest[k] for k in ("source", "sourceLedgerSha256", "planSha256", "nativeSpacingMetres",
                                       "verticalTransformation", "attribution")}}


def _heights_from_patch(patch):
    # Native tiles store east, up, north. Invert their local tangent frame
    # before interpolation so curvature is not misinterpreted as relief.
    origin, mesh = patch["origin"], patch["surface"]
    require(mesh["kind"] == "terrain" and len(mesh["positions"]) == (PATCH + 1)**2 * 3,
            "Expected native MRDEM patch vertices")
    frame = Transformer.from_pipeline(
        f"+proj=topocentric +ellps=WGS84 +lat_0={origin['lat']} +lon_0={origin['lon']} +h_0={origin['height']}")
    positions = np.array(mesh["positions"], dtype=float).reshape(-1, 3)
    ecef = frame.transform(*positions[:, (0, 2, 1)].T, direction=TransformDirection.INVERSE, errcheck=True)
    _, _, h = FROM_ECEF.transform(*ecef, errcheck=True)
    require(np.isfinite(h).all(), "Invalid MRDEM elevation")
    # Patch rows run from south to north in the mesh, north to south in the raster.
    return h.reshape(PATCH + 1, PATCH + 1)[::-1]


@lru_cache(maxsize=192)
def _grid(build, row, col):
    _, _, refs = _inputs(build)
    ref = refs.get((row, col))
    require(ref is not None, f"Outside pinned Hope terrain at patch {row}:{col}")
    patch = surface(build / "first-release/terrain", ref, "ground", "offline-mrdem-ground-patch")
    require(all(patch[k] == ref[k] for k in ("row", "column", "pixelWindowSha256")),
            "Wrong native terrain patch address or pixel digest")
    return _heights_from_patch(patch)


def _sample(build, row, col):
    # Group requests by patch once. Adjacent patches share one row/column.
    ri, ci = np.floor(row).astype(int), np.floor(col).astype(int)
    order = np.lexsort((ci // PATCH, ri // PATCH))
    changes = (np.diff(ri[order] // PATCH) != 0) | (np.diff(ci[order] // PATCH) != 0)
    result = np.empty(row.size)
    for ids in np.split(order, np.flatnonzero(changes) + 1):
        grid = _grid(build, int(ri[ids[0]] // PATCH), int(ci[ids[0]] // PATCH))
        r, c = ri[ids] % PATCH, ci[ids] % PATCH
        v, u = row[ids] - ri[ids], col[ids] - ci[ids]
        result[ids] = ((1 - v) * ((1 - u) * grid[r, c] + u * grid[r, c + 1])
                       + v * ((1 - u) * grid[r + 1, c] + u * grid[r + 1, c + 1]))
    return result


def terrain_heights(build, lon, lat):
    """Return WGS84 ellipsoidal ground metres for same-shaped WGS84 arrays."""
    lon, lat = np.asarray(lon, dtype=float), np.asarray(lat, dtype=float)
    require(lon.shape == lat.shape and lon.size > 0 and np.isfinite(lon).all() and np.isfinite(lat).all()
            and np.all(abs(lon) <= 180) and np.all(abs(lat) <= 90), "Invalid terrain query coordinates")
    _, (west, north), _ = _inputs(build)
    x, y = TO_GRID.transform(lon.ravel(), lat.ravel(), errcheck=True)
    return _sample(build, (north - y) / CELL, (x - west) / CELL).reshape(lon.shape)
