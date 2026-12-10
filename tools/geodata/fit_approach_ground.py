"""Reconcile an exposed road with native terrain without cutting beneath structures."""

import numpy as np
from shapely import get_coordinates
from shapely.geometry import Polygon
from shapely.strtree import STRtree

from package_refined_overlays import require


GROUND_MARGIN_M = .05
MAX_CUT_M = 1.5
MAX_FRAME_ROUNDOFF_M = 1e-6


class ApproachCutLimitError(ValueError):
    def __init__(self, required_m, surface_index, face_index):
        super().__init__(f'Approach overlap exceeds the terrain cut limit: {required_m:.6f} m (limit {MAX_CUT_M:g} m)')
        self.required_m = required_m
        self.surface_index = surface_index
        self.face_index = face_index
        self.maximum_surface_above_native = {}
        self.over_limit_faces = ()
        self.conflict_intervals = ()


def regular_triangles(rows, columns):
    a = np.arange(rows * columns).reshape(rows, columns)[:-1, :-1].ravel()
    return np.column_stack((a, a + columns, a + 1, a + 1, a + columns, a + columns + 1)).reshape(-1, 3)


def refine_grid(grid, divisions):
    """Subdivide each native triangle on the original diagonal, with shared edges."""
    rows, columns, _ = grid.shape
    y, x = np.indices(((rows - 1) * divisions + 1, (columns - 1) * divisions + 1))
    i, j = np.minimum(y // divisions, rows - 2), np.minimum(x // divisions, columns - 2)
    u, v = ((x - j * divisions) / divisions)[..., None], ((y - i * divisions) / divisions)[..., None]
    a, b, c, d = grid[i, j], grid[i, j + 1], grid[i + 1, j], grid[i + 1, j + 1]
    out = np.where(u + v <= 1, a + u * (b - a) + v * (c - a), d + (1 - u) * (c - d) + (1 - v) * (b - d))
    return out.reshape(-1, 3), regular_triangles(*out.shape[:2])


def height_weights(triangle, xy):
    xz = triangle[:, (0, 2)]
    uv = (xy - xz[0]) @ np.linalg.inv(xz[1:] - xz[0])
    return np.column_stack((1 - uv.sum(axis=1), uv))


def reconcile_ground(positions, indices, surfaces, *, fixed_vertices=(), audit_support=False, observe_native_face=None,
                     fixed_vertex_roundoff_m=0.):
    """Lower only bounded approach conflicts; prove separation at all overlap vertices.

    Each surface supplies positions, triangles and one protection flag per face.
    The two height functions are affine on each overlap polygon, so checking
    its vertices also bounds every point between them.
    The optional observer receives (surface index, face index, highest terrain
    minus surface, highest surface minus terrain) for each covered face.
    A reframed join may account for sub-micrometre differences at fixed vertices.
    """
    require(0 <= fixed_vertex_roundoff_m <= MAX_FRAME_ROUNDOFF_M, "Excessive fixed terrain frame roundoff")
    triangles = positions[indices]
    polys = [Polygon(t[:, (0, 2)]) for t in triangles]
    require(all(p.is_valid and p.area > 0 for p in polys), "Invalid native ground triangle")
    tree = STRtree(polys)
    protected = set()
    boundary = set(fixed_vertices)
    cuts = np.zeros(len(positions))
    comparisons = []
    support = {}
    peak = (0.0, -1, -1)
    over_limit_faces = set()
    for surface_index, (vertices, faces, fixed) in enumerate(surfaces):
        for face_index, (face, preserve) in enumerate(zip(faces, fixed, strict=True)):
            top = vertices[face]
            area = Polygon(top[:, (0, 2)])
            require(area.is_valid and area.area > 0 and not area.exterior.is_ccw, "Folded or degenerate road or verge")
            covered_area = 0
            above_surface = above_ground = -np.inf
            for j in tree.query(area, predicate="intersects"):
                overlap = area.intersection(polys[j])
                if overlap.is_empty:
                    continue
                covered_area += overlap.area
                xy = get_coordinates(overlap)
                indices_j = indices[j]
                gw = height_weights(triangles[j], xy)
                road_y = height_weights(top, xy) @ top[:, 1]
                difference = gw @ triangles[j, :, 1] - road_y
                delta = float(difference.max())
                if audit_support or observe_native_face is not None:
                    gap = -float(difference.min())
                    if audit_support and (surface_index not in support or gap > support[surface_index]["gapMetres"]):
                        support[surface_index] = dict(gapMetres=gap, surfaceFaceIndex=face_index)
                    if observe_native_face is not None:
                        above_surface = max(above_surface, delta)
                        above_ground = max(above_ground, gap)
                comparisons.append((indices_j, gw, road_y, delta, preserve))
                if preserve:
                    protected.update(indices_j)
                else:
                    depth = delta + GROUND_MARGIN_M
                    cuts[indices_j] = np.maximum(cuts[indices_j], depth)
                    if depth > MAX_CUT_M:
                        over_limit_faces.add((surface_index, face_index))
                    if depth > peak[0]:
                        peak = (depth, surface_index, face_index)
            require(abs(covered_area - area.area) <= max(1e-6, area.area * 1e-7), "Native terrain does not cover the full road and verge")
            if observe_native_face is not None:
                require(np.isfinite((above_surface, above_ground)).all(), "Missing native face heights")
                observe_native_face(surface_index, face_index, above_surface, above_ground)
    require(comparisons, "No road and terrain overlaps to audit")
    require(not any(cuts[i] > 0 for i in protected), "An approach cut would alter native terrain beneath a protected structure")
    boundary_cut = max((cuts[i] for i in boundary), default=0.)
    require(boundary_cut <= fixed_vertex_roundoff_m, "An approach cut would alter the fixed terrain boundary")
    if boundary_cut:
        cuts[sorted(boundary)] = 0.
    if float(cuts.max()) > MAX_CUT_M:
        error = ApproachCutLimitError(*peak)
        error.maximum_surface_above_native = support
        error.over_limit_faces = tuple(sorted(over_limit_faces))
        raise error
    result = positions.copy()
    result[:, 1] -= cuts
    gaps = [(float((gw @ result[ids, 1] - road_y).max()), preserve)
            for ids, gw, road_y, _, preserve in comparisons]
    maximum = max(gap for gap, _ in gaps)
    protected_maximum = max((gap for gap, preserve in gaps if preserve), default=-np.inf)
    require(maximum <= -GROUND_MARGIN_M + max(1e-7, boundary_cut)
            and protected_maximum <= -GROUND_MARGIN_M + 1e-7,
            "Terrain still intersects the road, verge or protected structure")
    report = {
        "intersectionTests": len(comparisons),
        "nativeMaximumTerrainMinusSurfaceMetres": max(delta for *_, delta, _ in comparisons),
        "reconstructedMaximumTerrainMinusSurfaceMetres": maximum,
        "loweredVertices": int(np.count_nonzero(cuts)),
        "maximumCutMetres": float(cuts.max()),
        "unchangedProtectedVertices": len(protected),
        "unchangedBoundaryVertices": len(boundary),
    }
    if audit_support:
        report["maximumSurfaceAboveNative"] = support
    if fixed_vertex_roundoff_m:
        report["fixedVertexFrameRoundoffMetres"] = float(boundary_cut)
    return result, report
