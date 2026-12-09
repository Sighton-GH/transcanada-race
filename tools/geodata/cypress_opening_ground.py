"""Construct the opening fixture's shared legacy-to-native ground lattice."""

import json

import numpy as np
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import LineString

from acquire_terrain_blocks import BLOCK_SIZE, cache_folder, load_block
from build_horseshoe import local_frame
from compile_terrain import CELL, PROJECTED_CRS, SOURCE_LEDGER
from fit_approach_ground import refine_grid
from package_refined_overlays import require, sha
from vertical import GEOID_SHA256


CORRIDOR_HALF_WIDTH_M = 210
GRID_PADDING_M = 340
GRID_DIVISIONS = 2


def opening_native_grid(origin, samples, manifest, candidate_hash, block_cache, vertical):
    ledger_raw = SOURCE_LEDGER.read_bytes()
    ledger = json.loads(ledger_raw)
    require(manifest["schemaVersion"] == 1 and manifest["kind"] == "offline-first-release-terrain-manifest"
            and manifest["productionReady"] is False and manifest["nativeSpacingMetres"] == CELL
            and manifest["candidateContentSha256"] == ledger["candidateContentSha256"] == candidate_hash
            and manifest["sourceLedgerSha256"] == sha(ledger_raw)
            and manifest["source"]["url"] == ledger["sourceUrl"] and manifest["source"]["etag"] == ledger["sourceETag"]
            and manifest["verticalTransformation"]["sourceSha256"] == GEOID_SHA256, "Wrong opening terrain manifest")
    a, b, west, d, e, north = ledger["sourceAffineTransform"]
    require((a, b, d, e) == (CELL, 0, 0, -CELL) and ledger["sourceCRS"] == f"EPSG:{PROJECTED_CRS}"
            and ledger["verticalDatum"] == "CGVD2013 orthometric metres", "Wrong opening native grid")
    x0, y0 = west + CELL / 2, north - CELL / 2
    x, y = Transformer.from_crs(4979, PROJECTED_CRS, always_xy=True).transform(
        [p["lon"] for p in samples], [p["lat"] for p in samples], errcheck=True)
    c0 = int((min(x) - x0 - GRID_PADDING_M) // CELL)
    c1 = int((max(x) - x0 + GRID_PADDING_M) // CELL) + 2
    r0 = int((y0 - max(y) - GRID_PADDING_M) // CELL)
    r1 = int((y0 - min(y) + GRID_PADDING_M) // CELL) + 2
    require(0 <= r0 < r1 <= ledger["sourceRasterHeight"] and 0 <= c0 < c1 <= ledger["sourceRasterWidth"]
            and 2 <= r1 - r0 <= 512 and 2 <= c1 - c0 <= 512, "Opening grid is outside its validated raster or size")
    blocks = {(b["row"], b["column"]): b["pixelArraySha256"] for b in manifest["sourceBlocks"]}
    pinned = {(b["row"], b["column"]): b["pixelArraySha256"] for b in ledger["blocks"]}
    require(len(blocks) == len(manifest["sourceBlocks"]), "Duplicate opening terrain block")
    terrain = np.empty((r1 - r0, c1 - c0), dtype="<f4")
    cache = cache_folder(block_cache, ledger["sourceETag"])
    refs = []
    for row in range(r0 // BLOCK_SIZE, (r1 - 1) // BLOCK_SIZE + 1):
        for col in range(c0 // BLOCK_SIZE, (c1 - 1) // BLOCK_SIZE + 1):
            digest = blocks.get((row, col))
            require(digest and pinned.get((row, col), digest) == digest,
                    f"Missing or mismatched planned opening terrain block {row}:{col}")
            data, actual = load_block(cache, row, col, digest)
            refs.append(dict(row=row, column=col, pixelArraySha256=actual))
            y, x = row * BLOCK_SIZE, col * BLOCK_SIZE
            a, b = max(r0, y), min(r1, y + BLOCK_SIZE)
            c, d = max(c0, x), min(c1, x + BLOCK_SIZE)
            terrain[a - r0:b - r0, c - c0:d - c0] = data[a - y:b - y, c - x:d - x]
    require(np.isfinite(terrain).all() and (terrain != ledger["sourceNoData"]).all(), "Missing opening ground pixels")
    x, y = np.meshgrid(x0 + CELL * np.arange(c0, c1), y0 - CELL * np.arange(r1 - 1, r0 - 1, -1))
    lon, lat = Transformer.from_crs(PROJECTED_CRS, 4617, always_xy=True).transform(x.ravel(), y.ravel(), errcheck=True)
    ortho = terrain[::-1].ravel().astype(float) * ledger["sourceBandScaleApplied"] + ledger["sourceBandOffsetApplied"]
    grid = local_frame(origin)(*vertical.convert(lon, lat, ortho)).T.reshape((*terrain.shape, 3))
    require(np.isfinite(grid).all(), "Invalid converted opening ground")
    return grid, refs, [r0, c0, r1, c1]


def opening_corridor(grid, centres):
    vertices, faces = refine_grid(grid, GRID_DIVISIONS)
    corridor = LineString(centres[:, (0, 2)]).buffer(CORRIDOR_HALF_WIDTH_M)
    # Keep complete triangles on one lattice; no clipped edges inside the driving band.
    faces = faces[contains_xy(corridor, *vertices[faces].mean(axis=1)[:, (0, 2)].T)]
    require(len(faces), "No opening terrain inside the corridor")
    ids, remap = np.unique(faces.ravel(), return_inverse=True)
    return vertices[ids], remap.reshape(-1, 3), ids


def opening_bootstrap_grid(grid, terrain, ids):
    """Use the same heights at retained native vertices for the coarse bootstrap."""
    bootstrap = grid.copy()
    refined_columns = (grid.shape[1] - 1) * GRID_DIVISIONS + 1
    rows, columns = np.divmod(ids, refined_columns)
    match = (rows % GRID_DIVISIONS == 0) & (columns % GRID_DIVISIONS == 0)
    bootstrap[rows[match] // GRID_DIVISIONS, columns[match] // GRID_DIVISIONS, 1] = terrain[match, 1]
    return bootstrap
