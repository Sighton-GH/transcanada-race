"""Fit a bounded estimated embankment into an audited Hope terrain mesh."""

import argparse
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from shapely import Point, Polygon, STRtree, union_all
from shapely.ops import nearest_points

from audit_first_release import read_checked
from compile_calgary_road_window import FLAGS
from compile_cypress_terrain_join import terrain_boundary
from compile_world import atomic_write
from fit_approach_ground import MAX_FRAME_ROUNDOFF_M, height_weights, reconcile_ground, regular_triangles
from fit_hope_breakline import fit_breakline
from hope_measured_road import SUPPORT_REVIEW_GAP_M, support_runs
from package_refined_overlays import encode, finite, require, sha
from sample_copc_road_window import require_offline


MAX_RISE_M = 3.0
FILL_MARGIN_M = .08
TOE_OFFSET_M = 1.0
CREST_APRON_M = .30


def fit_terrain(vertices, indices, pavement, verge, stations, start):
    """Raise interior terrain vertices beneath the preserved verge and taper to its native toe."""
    boundary = {vertex for edge in terrain_boundary(indices) for vertex in edge}
    faces = regular_triangles(len(stations), 2)
    verge_triangles = verge[faces[stations.index(start) * 2:]]
    polygons = [Polygon(triangle[:, (0, 2)]) for triangle in verge_triangles]
    require(polygons and all(polygon.is_valid and polygon.area > 0 for polygon in polygons), "Invalid fill footprint")
    outline = union_all(polygons)
    tree = STRtree(polygons)
    west, south, east, north = outline.buffer(TOE_OFFSET_M).bounds
    eligible = np.flatnonzero((west <= vertices[:, 0]) & (vertices[:, 0] <= east)
                              & (south <= vertices[:, 2]) & (vertices[:, 2] <= north))
    fitted = vertices.copy()
    for i in eligible:
        if i in boundary:
            continue
        point = Point(vertices[i, (0, 2)])
        distance = outline.distance(point)
        if distance >= TOE_OFFSET_M:
            continue
        face = tree.nearest(point)
        crest = nearest_points(polygons[face], point)[0]
        height = height_weights(verge_triangles[face], np.asarray([crest.coords[0]]))[0] @ verge_triangles[face, :, 1]
        blend = min(1., (TOE_OFFSET_M - distance) / (TOE_OFFSET_M - CREST_APRON_M))
        fitted[i, 1] += min(MAX_RISE_M, max(0., height - FILL_MARGIN_M - vertices[i, 1])) * blend

    repaired, review, adjustment = audit_terrain(fitted, indices, pavement, verge, stations)
    require(np.array_equal(repaired, fitted), "Estimated fill changes terrain beyond the nominated raises")
    rise = repaired[:, 1] - vertices[:, 1]
    require(0 <= rise.min() and 0 < rise.max() <= MAX_RISE_M + 1e-9, "Invalid terrain fill height")
    return repaired, review, dict(intervalMetres=[start, stations[-1]], apronMetres=CREST_APRON_M,
                                 toeOffsetMetres=TOE_OFFSET_M, estimatedCrestClearanceMetres=FILL_MARGIN_M,
                                 maximumAllowedRiseMetres=MAX_RISE_M, maximumRiseMetres=float(rise.max()),
                                 raisedVertices=int(np.count_nonzero(rise)), preservedTerrainBoundaryVertices=len(boundary),
                                 **adjustment)


def audit_terrain(fitted, indices, pavement, verge, stations):
    gaps = {}

    def collect_gap(surface, face, _upper, lower):
        gaps[surface, face] = lower

    faces = regular_triangles(len(stations), 2)
    layers = [(layer, faces, np.zeros(len(faces), dtype=bool)) for layer in (pavement, verge)]
    repaired, adjustment = reconcile_ground(fitted, indices, layers, fixed_vertices=range(len(fitted)),
                                            fixed_vertex_roundoff_m=MAX_FRAME_ROUNDOFF_M,
                                            observe_native_face=collect_gap, audit_support=True)
    review = support_runs(stations, gaps)
    require(not any(review.values()), f"The bounded embankment leaves open pavement or verge gaps: {review}")
    return repaired, review, adjustment


def build_embankment(base, digest, start, output, *, breaklines=False):
    base, output = map(require_offline, (base, output))
    require(output.parent.is_dir() and not output.exists() and not output.is_relative_to(base), "Choose a new offline output")
    report = read_checked(base, "manifest.json", digest)
    lo, hi = report["canonicalIntervalMetres"]
    require(report["kind"] == "offline-hope-measured-road-candidate" and all(report[key] == value for key, value in FLAGS.items())
            and report["clearance"] == "PASS" and report["candidateTerrainEmitted"] is True
            and report["supportVerified"] is False and "estimatedEmbankment" not in report
            and report["gapReviewThresholdMetres"] == SUPPORT_REVIEW_GAP_M
            and finite(start) and lo < start < hi and (breaklines or hi - start <= 60),
            "Expected an audited source terrain with a bounded terminal fill interval")
    road = read_checked(base, "road.json", report["roadSha256"])
    terrain = read_checked(base, "terrain.json", report["terrainSha256"])
    stations = road["canonicalStationsMetres"]
    require(stations[0] == lo and stations[-1] == hi and start in stations and np.all(np.diff(stations) > 0)
            and terrain["origin"] == road["origin"]
            and np.array_equal(road["stripIndices"], regular_triangles(len(stations), 2).ravel()), "The embankment strips must match the measured stations")
    indices = np.asarray(terrain["indices"]).reshape(-1, 3)
    vertices, pavement, verge = (np.asarray(mesh[key], dtype=float).reshape(-1, 3) for mesh, key in
                                   ((terrain, "positions"), (road, "pavement"), (road, "verge")))
    if breaklines:
        fitted, indices, estimate = fit_breakline(vertices, indices, pavement, verge, stations, start)
        fitted, review, clearance = audit_terrain(fitted, indices, pavement, verge, stations)
        audit = {**estimate, **clearance}
    else:
        fitted, review, audit = fit_terrain(vertices, indices, pavement, verge, stations, start)
    fitted_bytes = encode(dict(terrain, positions=fitted.ravel().tolist(), indices=indices.ravel().tolist()))
    derived = dict(report, terrainSha256=sha(fitted_bytes), supportReviewIntervals=review,
                   minimumPostRepairSeparationMetres=-audit["reconstructedMaximumTerrainMinusSurfaceMetres"],
                   estimatedEmbankment=dict(baseManifestSha256=digest, baseTerrainSha256=report["terrainSha256"], **audit),
                   limitations="Estimated terrain under the preserved measured pavement and modeled verge. Civil support and downstream ties remain unverified.")
    with TemporaryDirectory(dir=output.parent, prefix=".hope-embankment-") as temporary:
        staged = Path(temporary) / "output"
        staged.mkdir()
        atomic_write(staged / "terrain.json", fitted_bytes)
        for filename, field in (("road.json", "roadSha256"), ("upper-layer-evidence.json", "upperLayerSha256")):
            if field in report:
                raw = (base / filename).read_bytes()
                require(sha(raw) == report[field], f"Changed evidence file: {filename}")
                atomic_write(staged / filename, raw)
        raw = encode(derived)
        atomic_write(staged / "manifest.json", raw)
        staged.rename(output)
    return {"manifestSha256": sha(raw), "terrainSha256": derived["terrainSha256"], "estimatedEmbankment": audit}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--base-sha256", required=True)
    parser.add_argument("--start", type=float, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--breaklines", action="store_true", help="Fit a conforming, bounded crest-to-toe terrain transition")
    args = parser.parse_args()
    print(encode(build_embankment(args.base, args.base_sha256, args.start, args.output, breaklines=args.breaklines)).decode(), end="")
