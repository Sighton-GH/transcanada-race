"""Plan and mesh offline first-release terrain from pinned native MRDEM pixels."""

from collections import OrderedDict
from contextlib import contextmanager
import gzip
import io
import json
from pathlib import Path
import subprocess

import numpy as np
from pyproj import Transformer
from shapely.geometry import LineString, box

from build_horseshoe import local_frame
from package_refined_overlays import ROOT, encode, require, sha
from route_inputs import densify
from vertical import GEOID_SHA256, VerticalTransform


SOURCE_LEDGER = ROOT / "assets/geodata/national-elevation-provenance-ottawa-v2.json"
PROJECTED_CRS = 3979
BLOCK = 512
CELL = 30
PATCH = 64  # Intervals, not vertices; adjacent patches share the last sample row or column.
PADDING = 900  # Projected scenery planning margin; not a road corridor or streaming distance.


def terrain_plan(route, approach, release, source):
    """Select map-grid patches independently of how the highway is split into worklists."""
    require(approach["sourceCRS"] == route["coordinateReferenceSystem"] == "EPSG:4617"
            and release["productionReady"] is approach["productionReady"] is False, "Wrong terrain plan inputs")
    branch, finish = release["highwayEndChainageMetres"], release["sourceLengthMetres"]
    prefix = [point for point in route["points"] if point[2] <= branch]
    require(prefix and prefix[0][2] == 0 and approach["points"] and prefix[-1] == approach["points"][0]
            and prefix[-1][2] == branch and approach["points"][-1][2] == finish, "Unbound Calgary branch")
    width, height = source["sourceRasterWidth"], source["sourceRasterHeight"]
    a, b, west, d, e, north = source["sourceAffineTransform"]
    require((a, b, d, e) == (CELL, 0, 0, -CELL) and source["nativeResolutionMetres"] == CELL
            and source["sourceCRS"] == f"EPSG:{PROJECTED_CRS}"
            and source["verticalDatum"] == "CGVD2013 orthometric metres", "Wrong native terrain grid")
    x0, y0 = west + CELL / 2, north - CELL / 2
    side = PATCH * CELL
    route_line = np.array(densify([*prefix, *approach["points"][1:]], 250))
    x, y = Transformer.from_crs(4617, PROJECTED_CRS, always_xy=True).transform(
        route_line[:, 0], route_line[:, 1], errcheck=True)
    require(np.isfinite(x).all() and np.isfinite(y).all(), "Invalid projected first-release alignment")
    patches = set()
    for i in range(len(x) - 1):
        line = LineString(((x[i], y[i]), (x[i + 1], y[i + 1])))
        xmin, ymin, xmax, ymax = line.bounds
        for r in range(int(np.ceil((y0 - ymax - PADDING) / side)) - 1, int(np.floor((y0 - ymin + PADDING) / side)) + 1):
            for c in range(int(np.ceil((xmin - x0 - PADDING) / side)) - 1, int(np.floor((xmax - x0 + PADDING) / side)) + 1):
                if (r, c) in patches:
                    continue
                left, top = x0 + side * c, y0 - side * r
                if line.distance(box(left, top - side, left + side, top)) <= PADDING:
                    require(0 <= r * PATCH < r * PATCH + PATCH < height
                            and 0 <= c * PATCH < c * PATCH + PATCH < width, "Terrain patch outside the pinned raster")
                    patches.add((r, c))
    blocks = set()
    for r, c in patches:
        for br in range(r * PATCH // BLOCK, (r + 1) * PATCH // BLOCK + 1):
            for bc in range(c * PATCH // BLOCK, (c + 1) * PATCH // BLOCK + 1):
                require((br + 1) * BLOCK <= height and (bc + 1) * BLOCK <= width,
                        "Terrain plan requires unsupported partial raster block")
                blocks.add((br, bc))
    return {
        "schemaVersion": 1, "kind": "offline-mrdem-terrain-plan", "productionReady": False,
        "candidateContentSha256": release["candidateContentSha256"],
        "approachSha256": release["approach"]["sha256"],
        "source": {"url": source["sourceUrl"], "etag": source["sourceETag"],
                   "sourceCRS": source["sourceCRS"], "heightDatum": source["verticalDatum"],
                   "licence": source["license"]},
        "nativeSpacingMetres": CELL, "patchIntervals": PATCH, "projectedPaddingMetres": PADDING,
        "northwestPixelCentre": [x0, y0],
        "patches": [{"row": r, "column": c} for r, c in sorted(patches)],
        "blocks": [{"row": r, "column": c} for r, c in sorted(blocks)],
    }


def patch_pixels(r, c, read_block):
    r0, c0 = r * PATCH, c * PATCH
    out = np.empty((PATCH + 1, PATCH + 1), dtype="<f4")
    for br in range(r0 // BLOCK, (r0 + PATCH) // BLOCK + 1):
        for bc in range(c0 // BLOCK, (c0 + PATCH) // BLOCK + 1):
            y, x = br * BLOCK, bc * BLOCK
            a, b = max(y, r0), min(y + BLOCK, r0 + PATCH + 1)
            u, v = max(x, c0), min(x + BLOCK, c0 + PATCH + 1)
            out[a - r0:b - r0, u - c0:v - c0] = read_block(br, bc)[a - y:b - y, u - x:v - x]
    return out


def terrain_input(r, c, x0, y0, pixels, source, transformer, vertical):
    require(np.isfinite(pixels).all() and (pixels != source["sourceNoData"]).all(),
            f"Missing native ground pixels in patch {r}:{c}")
    x, y = np.meshgrid(x0 + CELL * (c * PATCH + np.arange(PATCH + 1)),
                       y0 - CELL * (r * PATCH + np.arange(PATCH, -1, -1)))
    lon, lat = transformer.transform(x.ravel(), y.ravel(), errcheck=True)
    lo, la, h = vertical.convert(lon, lat, pixels[::-1].ravel().astype(np.float64) * source["sourceBandScaleApplied"]
                                 + source["sourceBandOffsetApplied"])
    mid = (PATCH + 1) ** 2 // 2
    origin = dict(lon=float(lo[mid]), lat=float(la[mid]), height=float(h[mid]))
    frame = local_frame(origin)
    ground = frame(lo, la, h)
    require(np.isfinite(ground).all(), f"Invalid transformed ground in patch {r}:{c}")
    zlon, zlat, zh = vertical.convert(lon[mid], lat[mid], 0)
    terrain = {
        "schemaVersion": 1, "id": f"terrain-{r:04d}-{c:04d}", "sourceId": "nrcan-mrdem-30-dtm",
        "origin": origin, "columns": PATCH + 1, "rows": PATCH + 1, "positions": ground.T.ravel().tolist(),
        "waterLevelLocal": float(frame(zlon, zlat, zh)[1]), "heightDatum": "WGS84 ellipsoidal to local east/up/north",
        "nativeResolutionMetres": CELL, "renderGridSpacingMetres": [CELL, CELL],
    }
    return terrain, [float(x[0, 0]), float(y[0, 0])]


@contextmanager
def mesh_builder():
    # Bundle the game's builders once, even when compiling hundreds of patches.
    program = """
import { createInterface } from 'node:readline';
import { terrainSurface } from './tools/geodata/compile_terrain_mesh.mjs';
for await (const input of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { terrain, uvOrigin } = JSON.parse(input);
  process.stdout.write(JSON.stringify(terrainSurface(terrain, uvOrigin)) + '\\n');
}
"""
    with subprocess.Popen(["node", "--input-type=module", "-e", program], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        def build(terrain, uv_origin):
            try:
                process.stdin.write(encode({"terrain": terrain, "uvOrigin": uv_origin}))
                process.stdin.flush()
                line = process.stdout.readline()
            except BrokenPipeError as error:
                raise ValueError("The shared terrain mesh builder stopped") from error
            require(bool(line), "No output from the shared terrain mesh builder")
            return json.loads(line)

        try:
            yield build
            process.stdin.close()
            require(process.wait() == 0, "The shared terrain mesh builder failed")
        finally:
            if process.poll() is None:
                process.terminate()


def compile_terrain(route, release, folder, cache, compiler_hash, block_cache, geoid, *, cached, atomic_write, pack):
    source_raw = SOURCE_LEDGER.read_bytes()
    source = json.loads(source_raw)
    desc = release["approach"]
    packed = (folder / desc["path"]).read_bytes()
    require(sha(packed) == desc["sha256"] and len(packed) == desc["bytes"], "Wrong Calgary approach")
    require(source["candidateVersion"] == "ottawa-v2"
            and source["candidateContentSha256"] == release["candidateContentSha256"], "Wrong MRDEM source ledger")
    plan = terrain_plan(route, json.loads(gzip.decompress(packed)), release, source)
    plan_raw = encode(plan)
    atomic_write(folder / "terrain-plan.json", plan_raw)
    if block_cache is None:
        return len(plan["patches"]), 0, 0

    from acquire_terrain_blocks import cache_folder, load_block

    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Wrong or missing local CGG2013a raster")
    folder = folder / "terrain"
    require(not (folder / "manifest.json").exists(), "Use a fresh output directory for terrain compilation")
    folder.mkdir(exist_ok=True)
    native = cache_folder(block_cache, source["sourceETag"])
    pinned = {(block["row"], block["column"]): block["pixelArraySha256"] for block in source["blocks"]}
    by_block, memo = {}, OrderedDict()

    def read_block(row, column):
        key = row, column
        if key in memo:
            memo.move_to_end(key)
        else:
            block, digest = load_block(native, row, column, pinned.get(key))
            require(by_block.setdefault(key, digest) == digest, f"Ground block changed during compile: {key}")
            memo[key] = block
            if len(memo) > 16:
                memo.popitem(last=False)
        return memo[key]

    def build_patch(r, c, pixels, samples_sha, build_mesh):
        terrain, uv_origin = terrain_input(r, c, *plan["northwestPixelCentre"], pixels, source, from_grid, vertical)
        return pack(encode({
            "schemaVersion": 1, "kind": "offline-mrdem-ground-patch", "id": terrain["id"],
            "row": r, "column": c, "origin": terrain["origin"], "surface": build_mesh(terrain, uv_origin),
            "pixelWindowSha256": samples_sha, "productionReady": False, "roadSurfaceVerified": False,
        }))

    vertical = VerticalTransform(geoid)
    from_grid = Transformer.from_crs(PROJECTED_CRS, 4617, always_xy=True)
    built, hits = [], 0
    grid_id = [source["sourceCRS"], source["verticalDatum"],
               source["sourceAffineTransform"], source["sourceNoData"], source["sourceBandScaleApplied"],
               source["sourceBandOffsetApplied"]]
    with mesh_builder() as build_mesh:
        for patch in plan["patches"]:
            r, c = patch["row"], patch["column"]
            pixels = patch_pixels(r, c, read_block)
            samples_sha = sha(pixels.tobytes())
            archive, hit = cached(
                cache, [compiler_hash, "native-terrain", grid_id, r, c, samples_sha, GEOID_SHA256],
                lambda: build_patch(r, c, pixels, samples_sha, build_mesh),
            )
            digest = sha(archive)
            name = f"ground-{digest}.json.gz"
            atomic_write(folder / name, archive)
            hits += hit
            built.append({**patch, "path": name, "sha256": digest, "bytes": len(archive), "pixelWindowSha256": samples_sha})
    blocks = [{**block, "pixelArraySha256": by_block[block["row"], block["column"]]} for block in plan["blocks"]]
    result = {
        "schemaVersion": 1, "kind": "offline-first-release-terrain-manifest", "productionReady": False,
        "candidateContentSha256": plan["candidateContentSha256"], "planSha256": sha(plan_raw),
        "sourceLedgerSha256": sha(source_raw), "source": plan["source"], "sourceBlocks": blocks,
        "nativeSpacingMetres": CELL, "patchIntervals": PATCH, "projectedPaddingMetres": PADDING,
        "verticalTransformation": vertical.provenance(), "patches": built,
        "totalCompressedBytes": sum(item["bytes"] for item in built),
        "generatedRoadMetres": 0, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "attribution": ["Contains information licensed under the Open Government Licence - Canada.",
                        "Natural Resources Canada, CanElevation MRDEM 30 m DTM. In part produced using Copernicus "
                        "WorldDEM-30 (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, "
                        "provided under COPERNICUS by the European Union and ESA; all rights reserved."],
    }
    atomic_write(folder / "manifest.json", encode(result))
    return len(plan["patches"]), len(built), hits
