"""Conform the measured Hope terrain to an explicitly estimated verge and toe."""

import numpy as np
from shapely import (Point, Polygon, STRtree, constrained_delaunay_triangles, coverage_is_valid, coverage_union_all,
                     get_parts, polygonize, union_all)
from shapely.ops import nearest_points

from compile_cypress_terrain_join import terrain_boundary
from fit_approach_ground import height_weights, regular_triangles
from package_refined_overlays import require


TOE_M = 1.5
MAX_RISE_M = 4.75
SHELF_CLEARANCE_M = .10
SNAP_M = 1e-8
HEIGHT_TOLERANCE_M = 1e-6


def signed_areas(vertices, faces):
    xy = vertices[faces][:, :, (0, 2)]
    a, b = xy[:, 1] - xy[:, 0], xy[:, 2] - xy[:, 0]
    return (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2


def checked_polygons(vertices, faces):
    require(vertices.ndim == faces.ndim == 2 and vertices.shape[1] == faces.shape[1] == 3
            and len(vertices) >= 3 and len(faces) > 0 and np.isfinite(vertices).all() and np.max(abs(vertices)) <= 100_000
            and np.issubdtype(faces.dtype, np.integer) and faces.min() >= 0 and faces.max() < len(vertices),
            "Invalid breakline mesh coordinates or indices")
    areas = signed_areas(vertices, faces)
    require(np.all(areas < -1e-14), "A breakline triangle is degenerate or has reversed winding")
    polygons = [Polygon(face[:, (0, 2)]) for face in vertices[faces]]
    require(coverage_is_valid(polygons), "Breakline mesh overlaps or has mismatched edges")
    return polygons


def fit_breakline(vertices, indices, pavement, verge, stations, start):
    """Insert breaklines into the source terrain and change heights only inside the modeled toe."""
    source_polygons = checked_polygons(vertices, indices)
    source_tree = STRtree(source_polygons)
    source = vertices[indices]
    strip_faces = regular_triangles(len(stations), 2)[stations.index(start) * 2:]
    verge_polygons = checked_polygons(verge, strip_faces)
    road_polygons = checked_polygons(pavement, strip_faces)
    crest_tree = STRtree(verge_polygons)
    crest_triangles = verge[strip_faces]
    crest = union_all(verge_polygons)
    toe = crest.buffer(TOE_M, join_style='mitre')
    toe_boundary = toe.boundary
    affected = set(map(int, source_tree.query(toe, predicate='intersects')))
    require(affected and union_all([source_polygons[i] for i in sorted(affected)]).covers(toe),
            "The measured terrain does not contain the complete breakline toe")
    edges = [source_polygons[i].boundary for i in sorted(affected)]
    edges += [toe_boundary, *(p.boundary for p in verge_polygons), *(p.boundary for p in road_polygons)]
    regions = get_parts(polygonize(get_parts(union_all(edges, grid_size=SNAP_M))))

    def key(xy):
        return tuple(np.rint(np.asarray(xy) / SNAP_M).astype(np.int64))

    original = {key(row[(0, 2),]): i for i, row in enumerate(vertices)}
    require(len(original) == len(vertices), "Source vertices collapse on the breakline grid")
    known = {}
    output = vertices.tolist()
    faces = [row.tolist() for i, row in enumerate(indices) if i not in affected]
    area_totals = {i: 0. for i in affected}
    maximum_rise = 0.

    def insert(xy, owner, inside_toe):
        nonlocal maximum_rise
        coord = key(xy)
        existing = original.get(coord)
        if existing is not None:
            xy = vertices[existing, (0, 2)]
        point = Point(xy)
        require(source_polygons[owner].distance(point) <= 2 * SNAP_M,
                "A breakline vertex is outside its source terrain face")
        native = float(height_weights(source[owner], np.asarray([xy]))[0] @ source[owner, :, 1])
        if existing is not None:
            require(abs(native - vertices[existing, 1]) <= HEIGHT_TOLERANCE_M, "Source heights disagree at a shared vertex")
            native = float(vertices[existing, 1])
        distance = crest.distance(point)
        rise = 0.
        if inside_toe and toe_boundary.distance(point) > 2 * SNAP_M and distance < TOE_M:
            face = crest_tree.nearest(point)
            crest_point = nearest_points(verge_polygons[face], point)[0]
            shelf = height_weights(crest_triangles[face], np.asarray([crest_point.coords[0]]))[0] @ crest_triangles[face, :, 1]
            rise = min(MAX_RISE_M, max(0., shelf - SHELF_CLEARANCE_M - native)) * (1 - distance / TOE_M)
        maximum_rise = max(maximum_rise, rise)
        height = native + rise
        if coord in known:
            index = known[coord]
            require(abs(output[index][1] - height) <= HEIGHT_TOLERANCE_M, "Breakline heights disagree along a shared edge")
            return index
        index = len(output) if existing is None else existing
        row = [float(xy[0]), float(height), float(xy[1])]
        if existing is None:
            output.append(row)
        else:
            output[index] = row
        known[coord] = index
        return index

    for area in regions:
        point = area.representative_point()
        owners = [int(i) for i in source_tree.query(point, predicate='within') if i in affected]
        if not owners:
            continue
        require(len(owners) == 1, "A breakline cell has ambiguous source terrain")
        owner, = owners
        require(area.difference(source_polygons[owner]).area <= 1e-7, "A breakline cell crosses its source terrain face")
        inside_toe = toe.covers(point)
        area_totals[owner] += area.area
        for triangle in get_parts(constrained_delaunay_triangles(area)):
            require(triangle.area > 1e-14, "A breakline triangle collapsed during subdivision")
            coords = list(triangle.exterior.coords)[:3]
            if triangle.exterior.is_ccw:
                coords.reverse()
            faces.append([insert(xy, owner, inside_toe) for xy in coords])

    require(all(abs(area - source_polygons[i].area) <= 1e-7 for i, area in area_totals.items()),
            "The breakline subdivision does not cover its source terrain")
    result, triangles = np.asarray(output), np.asarray(faces)
    result_polygons = checked_polygons(result, triangles)
    domain_error = coverage_union_all(source_polygons).symmetric_difference(coverage_union_all(result_polygons)).area
    require(domain_error <= 1e-7, "The breakline changes the source terrain coverage")
    boundary = terrain_boundary(indices)
    require(terrain_boundary(triangles) == boundary and len(np.unique(triangles)) == len(result),
            "The breakline changes the terrain boundary or leaves unattached vertices")
    boundary_vertices = sorted({i for edge in boundary for i in edge})
    require(np.array_equal(result[boundary_vertices], vertices[boundary_vertices]) and 0 < maximum_rise <= MAX_RISE_M,
            "The breakline changes exterior heights or exceeds its estimated rise")
    return result, triangles, dict(method="constrained-breaklines", intervalMetres=[start, stations[-1]],
                                   toeOffsetMetres=TOE_M, estimatedCrestClearanceMetres=SHELF_CLEARANCE_M,
                                   maximumAllowedRiseMetres=MAX_RISE_M, maximumRiseMetres=maximum_rise,
                                   modelledAreaM2=crest.area, affectedSourceTriangles=len(affected),
                                   projectedDomainDifferenceM2=domain_error,
                                   terrainTriangles=len(triangles), preservedTerrainBoundaryVertices=len(boundary_vertices))
