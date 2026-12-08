"""Compile the observed Cypress Bowl approach as offline road-only research."""

import bisect
import io
import json
import math
from pathlib import Path
import subprocess

import numpy as np

from package_refined_overlays import ROOT, encode, require, sha
from route_inputs import GEO, densify
from sample_lidar_road_window import FIELDS
from vertical import GEOID_SHA256, VerticalTransform

DATA = ROOT / "assets/geodata"
WINDOW_SHA256 = "909db402a41c693a8b041f49d4a8900a8bd47697c092be5eb42cb4b1fc4880c7"
APPROACH_ID = "NRN_BC_14_0_ROADSEG:f666437ae8124fc6af40c219cab2da17:167311:0"
OPENING_ID = "NRN_BC_14_0_ROADSEG:76ee0b37b86d4af8b0284b6761b088ee:42074:0"
START_M = 7776.0
HALF_LENGTH_M = 2.0
BANDS_M = (-3, -1, 1, 3)


def read_window(folder, candidate_hash):
    raw = (folder / "manifest.json").read_bytes()
    require(sha(raw) == WINDOW_SHA256, "Wrong native Cypress road research window")
    manifest = json.loads(raw)
    require(manifest["kind"] == "offline-lidar-road-window" and manifest["candidateContentSha256"] == candidate_hash
            and manifest["fields"] == FIELDS and manifest["roadSurfaceVerified"] is False,
            "Cypress observations are not bound to the canonical candidate")
    data = []
    for source in manifest["sources"]:
        blob = (folder / source["path"]).read_bytes()
        require(sha(blob) == source["sha256"], f"Changed native returns: {source['sourceId']}")
        points = np.load(io.BytesIO(blob), allow_pickle=False)
        require(points.shape == (source["retainedReturns"], len(FIELDS)) and np.isfinite(points).all(),
                f"Invalid native return array: {source['sourceId']}")
        data.append(points)
    return manifest, np.vstack(data)


def fit_station(returns, station):
    ground = returns[(returns[:, 3] == 2) & (np.abs(returns[:, 0] - station) <= HALF_LENGTH_M)]
    bands = [ground[(lo <= ground[:, 1]) & (ground[:, 1] < hi)] for lo, hi in zip(BANDS_M[:-1], BANDS_M[1:])]
    counts = [len(band) for band in bands]
    require(min(counts) >= 16 and bands[0][:, 1].min() <= -2.75 and bands[-1][:, 1].max() >= 2.75,
            f"Insufficient ground-class support across Cypress station {station:.3f} m")
    rows = np.vstack(bands)
    # The point-cloud projection defines positive offsets to the left.
    design = np.column_stack((np.ones(len(rows)), rows[:, 0] - station, -rows[:, 1]))
    coefficients, _, rank, _ = np.linalg.lstsq(design, rows[:, 2], rcond=None)
    height, grade, right_crossfall = (float(value) for value in coefficients)
    p95 = float(np.percentile(np.abs(design @ coefficients - rows[:, 2]), 95))
    require(rank == 3 and abs(grade) <= .12 and abs(right_crossfall) <= .08 and p95 <= .12,
            f"Ground returns do not support one road plane at Cypress station {station:.3f} m")
    return {"chainageMetres": station, "centreCGVD2013Metres": round(height, 6),
            "forwardGrade": round(grade, 6), "rightCrossfall": round(right_crossfall, 6),
            "p95AbsoluteResidualMetres": round(p95, 6), "groundCountsByBand": counts}


def source_stations(route):
    sections = [section for section in route["sourceSections"] if section["sourceId"] in (OPENING_ID, APPROACH_ID)]
    require([section["sourceId"] for section in sections] == [OPENING_ID, APPROACH_ID], "Changed Cypress alignment")
    west, east = sections
    seam, end = east["startChainage"], east["endChainage"]
    require(west["startChainage"] < START_M < seam == west["endChainage"] < end <= 8257
            and all(section["structure"] == "None" for section in sections),
            "Road research would touch an unsupported Cypress structure")
    points = route["points"][west["startVertex"]:east["endVertex"] + 1]
    index = bisect.bisect_right([p[2] for p in points], START_M)
    a, b = points[index - 1:index + 1]
    azimuth, _, length = GEO.inv(*a[:2], *b[:2])
    lon, lat, _ = GEO.fwd(*a[:2], azimuth, length * (START_M - a[2]) / (b[2] - a[2]))
    return densify([[lon, lat, START_M], *points[index:]], 4), seam, end, sections


def compile_research(route, candidate_hash, window, geoid, folder, cache, compiler_hash, *, cached, atomic_write, pack):
    require(geoid.is_file() and sha(geoid.read_bytes()) == GEOID_SHA256, "Wrong or missing local CGG2013a raster")
    observations, returns = read_window(window, candidate_hash)
    stations, seam, end, sections = source_stations(route)
    flags = {"fullRouteComplete": False, "productionReady": False, "collisionReady": False, "roadSurfaceReady": False}

    def build():
        fits = [fit_station(returns, point[2]) for point in stations]
        lon, lat, _ = zip(*stations, strict=True)
        vertical = VerticalTransform(geoid)
        x, y, h = vertical.convert(lon, lat, [fit["centreCGVD2013Metres"] for fit in fits])
        coordinates = [dict(lon=float(a), lat=float(b), height=float(c), chainage=point[2],
                            width=BANDS_M[-1] - BANDS_M[0], structure="road",
                            sourceId=OPENING_ID if point[2] < seam else APPROACH_ID)
                       for a, b, c, point in zip(x, y, h, stations, strict=True)]
        origin = coordinates[0]
        mesh_inputs = {
            "route": {"schemaVersion": 1, "id": "offline-cypress-research", "title": "Cypress Bowl approach research",
                      "fullRouteComplete": False, "elevationStatus": "Ground-return fit; no verified pavement",
                      "sourceIds": [OPENING_ID, APPROACH_ID], "points": coordinates,
                      "origin": {key: origin[key] for key in ("lat", "lon", "height")}},
            "crossfall": [fit["rightCrossfall"] for fit in fits], "seam": seam,
        }
        tiles = json.loads(subprocess.check_output(
            ["node", str(Path(__file__).with_name("compile_preview_mesh.mjs")), "--road-window"],
            input=encode(mesh_inputs), cwd=ROOT))
        return encode({"fits": fits, "tiles": tiles, "vertical": vertical.provenance()})

    raw, hit = cached(cache, [compiler_hash, candidate_hash, WINDOW_SHA256, GEOID_SHA256], build)
    product = json.loads(raw)
    folder.mkdir(exist_ok=True)

    def output(name, payload):
        body = encode(payload)
        archive = pack(body)
        digest = sha(archive)
        path = f"{name}-{digest}.json.gz"
        atomic_write(folder / path, archive)
        return {"path": path, "sha256": digest, "bytes": len(archive),
                "contentSha256": sha(body), "contentBytes": len(body)}

    bindings = {"candidateContentSha256": candidate_hash, "nativeWindowManifestSha256": WINDOW_SHA256,
                "compilerSha256": compiler_hash, "geoidSourceSha256": GEOID_SHA256}
    profiles = output("fit", {**flags, **bindings, "schemaVersion": 1, "kind": "offline-road-research-fit",
                              "samplingHalfLengthMetres": HALF_LENGTH_M, "lateralBandsMetres": BANDS_M,
                              "stations": product["fits"]})
    tiles = []
    for i, tile in enumerate(product["tiles"]):
        source = sections[i]
        payload = {**flags, **bindings, **tile, "kind": "offline-road-research-tile", "schemaVersion": 1,
                   "sourceId": source["sourceId"], "fitContentSha256": profiles["contentSha256"]}
        tiles.append(dict(output(f"road-{i}", payload), sourceId=source["sourceId"],
                          startChainage=tile["startChainage"], endChainage=tile["endChainage"]))
    manifest = {
        **flags, **bindings, "schemaVersion": 1, "kind": "offline-road-research-manifest",
        "id": "cypress-bowl-approach-research-v1", "unpublishable": True,
        "tiles": tiles, "profile": profiles, "nativeObservations": observations,
        "verticalTransformation": product["vertical"], "seamChainageMetres": seam,
        "generatedMeshMetres": end - START_M, "generatedBeyondPackagedEndpointMetres": end - seam,
        "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
        "estimatedRibbonWidthMetres": BANDS_M[-1] - BANDS_M[0], "widthIsNotLaneEvidence": True,
        "attribution": ["Contains information licensed under the Open Government Licence - British Columbia.",
                        "Contains information licensed under the Open Government Licence - Canada."],
        "limitations": [
            "Research ribbon uses planes fitted to classified ground returns on the exposed carriageway. These are not surveyed road or lane boundaries.",
            "Both clouds are from the same capture; the tiles do not constitute independent pavement verification.",
            "No shoulder, terrain, structure, or turn/collision verification. The two research tiles meet each other, not the old packaged excerpt.",
            "No geometry crosses the Cypress Bowl covered span; neither terrain nor upper-deck points fill the gap.",
        ],
    }
    require(len(tiles) == 2 and tiles[0]["startChainage"] == START_M and tiles[0]["endChainage"] == seam
            and tiles[1]["startChainage"] == seam and tiles[1]["endChainage"] == end
            and math.isfinite(end), "Cypress mesh output changed its source coverage")
    atomic_write(folder / "manifest.json", encode(manifest))
    return manifest, hit
