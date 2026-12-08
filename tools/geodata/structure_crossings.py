"""Find source bridge/tunnel contacts that a highway-only height audit misses."""

import numpy as np
from shapely import STRtree, linestrings
from shapely.geometry import Point, shape


def collect_structures(collection, boundary_id, structures):
    """Deduplicate whole NRN road records shared by neighbouring polygons."""
    for feature in collection["features"]:
        props = feature["properties"]
        kind = props["STRUCTTYPE"]
        if kind not in ("Bridge", "Tunnel"):
            continue
        source_id = props["sourceId"]
        identity = (props["STRUCTID"], kind, feature["geometry"])
        if source_id in structures:
            previous, boundaries = structures[source_id]
            if identity != previous:
                raise ValueError(f"Municipal structure records disagree: {source_id}")
        else:
            boundaries = set()
            structures[source_id] = (identity, boundaries)
        boundaries.add(boundary_id)


def point_contacts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "Point":
        yield geometry
    elif geometry.geom_type in ("MultiPoint", "GeometryCollection"):
        for item in geometry.geoms:
            yield from point_contacts(item)


def line_contacts(geometry):
    if geometry.is_empty:
        return
    if geometry.geom_type == "LineString" and geometry.length > 0:
        yield geometry
    elif geometry.geom_type in ("MultiLineString", "GeometryCollection"):
        for item in geometry.geoms:
            yield from line_contacts(item)


def leg_station(points, index, fraction):
    a, b = points[index][2], points[index + 1][2]
    return a if fraction == 0 else b if fraction == 1 else a + (b - a) * fraction


def is_canonical_structure(sections, source_id, structure_id, exclude_shared_structure_id):
    return any(s["sourceId"] == source_id or
               (exclude_shared_structure_id and structure_id not in (None, "None", "Unknown", "")
                and s.get("structureId") == structure_id)
               for s in sections)


def merge_intervals(intervals):
    start, end = None, None
    for lo, hi in sorted(intervals):
        if start is None:
            start, end = lo, hi
        elif lo <= end:
            end = max(end, hi)
        else:
            yield start, end
            start, end = lo, hi
    if start is not None:
        yield start, end


def crossing_blockers(route, structures, *, exclude_shared_structure_id=True, include_overlaps=False):
    """Locate point intersections and optional exact line overlaps on original EPSG:4617 chords.

    Interpolate the existing geodesic chainage between the bracketing source
    vertices. The crossing station is an estimate, not a surveyed separation,
    height measurement, legal-turn decision or same-grade join.
    """
    points = route["points"]
    xy = np.asarray([point[:2] for point in points])
    legs = linestrings(np.stack((xy[:-1], xy[1:]), axis=1))
    tree = STRtree(legs)
    owners = []
    for section in route["sourceSections"]:
        start, end = section["startVertex"], section["endVertex"]
        if start != len(owners) or not start < end <= len(legs):
            raise ValueError("Canonical sections must cover every source leg exactly once")
        owners.extend([section] * (end - start))
    if len(owners) != len(legs):
        raise ValueError("Canonical sections do not reach the end of the route")

    results = []
    for source_id, ((structure_id, kind, geometry), boundaries) in sorted(structures.items()):
        line = shape(geometry)
        if line.geom_type != "LineString" or not line.is_valid or line.length == 0:
            raise ValueError(f"Invalid municipal structure line: {source_id}")
        shared = {"structureSourceId": source_id, "structureId": structure_id, "structureType": kind,
                  "municipalBoundaryIds": sorted(boundaries)}
        contacts, spans = {}, {}
        for index in sorted(tree.query(line, predicate="intersects")):
            leg = legs[index]
            hit = leg.intersection(line)
            for point in point_contacts(hit):
                fraction = leg.project(point, normalized=True)
                owner = owners[index]
                if fraction in (0, 1):
                    vertex = index + int(fraction)
                    # Prefer the outgoing source at an exact retained vertex.
                    neighbours = owners[max(0, vertex - 1):vertex + 1]
                    owner = neighbours[-1]
                else:
                    neighbours = [owner]
                if is_canonical_structure(neighbours, source_id, structure_id, exclude_shared_structure_id):
                    continue
                station = leg_station(points, index, fraction)
                contacts[station] = {
                    "code": "structure-crossing-height-unverified", "sourceId": owner["sourceId"],
                    "startChainage": station, "endChainage": station, "chainageMetres": station,
                    "longitude": point.x, "latitude": point.y, **shared,
                }
            if include_overlaps and not is_canonical_structure(
                [owners[index]], source_id, structure_id, exclude_shared_structure_id
            ):
                for segment in line_contacts(hit):
                    a, b = sorted(leg_station(points, index, leg.project(Point(segment.coords[i]), normalized=True))
                                  for i in (0, -1))
                    if a < b:
                        spans.setdefault(owners[index]["startVertex"], []).append((a, b))
        reported_spans = []
        for first_vertex, intervals in spans.items():
            for start, end in merge_intervals(intervals):
                reported_spans.append((start, end))
                results.append({
                    "code": "structure-overlap-height-unverified", "sourceId": owners[first_vertex]["sourceId"],
                    "startChainage": start, "endChainage": end, **shared,
                })
        results.extend(row for station, row in contacts.items()
                       if not any(a <= station <= b for a, b in reported_spans))
    return sorted(results, key=lambda row: (row["startChainage"], row["structureSourceId"], row["endChainage"]))
