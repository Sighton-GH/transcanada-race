"""Find source bridge/tunnel contacts that a highway-only height audit misses."""

import numpy as np
from shapely import STRtree, linestrings
from shapely.geometry import shape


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


def crossing_blockers(route, structures, *, exclude_shared_structure_id=True):
    """Locate point intersections on original EPSG:4617 chords, not road joins.

    Interpolate the existing geodesic chainage between the bracketing source
    vertices. The crossing station is an estimate, not a surveyed separation.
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

    results = {}
    for source_id, ((structure_id, kind, geometry), boundaries) in sorted(structures.items()):
        line = shape(geometry)
        if line.geom_type != "LineString" or not line.is_valid or line.length == 0:
            raise ValueError(f"Invalid municipal structure line: {source_id}")
        for index in sorted(tree.query(line, predicate="intersects")):
            leg = legs[index]
            for point in point_contacts(leg.intersection(line)):
                fraction = leg.project(point, normalized=True)
                if fraction in (0, 1):
                    vertex = index + int(fraction)
                    # A contact on a retained vertex belongs to both incident
                    # legs. Use the outgoing source ID, except at the route end.
                    neighbours = owners[max(0, vertex - 1):vertex + 1]
                    owner = neighbours[-1]
                    station = points[vertex][2]
                else:
                    owner = owners[index]
                    neighbours = [owner]
                    a, b = points[index][2], points[index + 1][2]
                    station = a + (b - a) * fraction
                if any(s["sourceId"] == source_id or
                       (exclude_shared_structure_id and structure_id not in (None, "None", "Unknown", "")
                        and s.get("structureId") == structure_id)
                       for s in neighbours):
                    continue  # Existing canonical structure, not a separate crossing.
                results[source_id, station] = {
                    "code": "structure-crossing-height-unverified", "sourceId": owner["sourceId"],
                    "startChainage": station, "endChainage": station, "chainageMetres": station,
                    "longitude": point.x, "latitude": point.y, "structureSourceId": source_id,
                    "structureId": structure_id, "structureType": kind,
                    "municipalBoundaryIds": sorted(boundaries),
                }
    return sorted(results.values(), key=lambda row: (row["chainageMetres"], row["structureSourceId"]))
