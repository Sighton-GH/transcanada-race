"""Compile offline first-release source inputs, not a runtime route package."""

import bisect
from contextlib import closing
import gzip
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import struct

from pyproj import CRS
from pyproj.enums import TransformDirection
from pyproj.transformer import TransformerGroup
import shapely
from shapely.geometry import mapping, shape
from shapely.ops import transform
from shapely.prepared import prep

from bind_town_junctions import bind as bind_junctions
from build_town_incidence import build as build_source_incidence
from package_refined_overlays import ROOT, encode, require, sha
from route_inputs import GEO


PROVENANCE = ROOT / "assets/geodata/calgary-first-release-source.json"
TABLE = "NRN_AB_17_0_ROADSEG"
ROAD_FIELDS = (
    "NID", "ROADSEGID", "ROADCLASS", "ROADJURIS", "TRAFFICDIR", "CLOSING", "STRUCTID", "STRUCTTYPE",
    "NBRLANES", "L_STNAME_C", "R_STNAME_C", "L_PLACENAM", "R_PLACENAM", "RTNUMBER1", "PAVSTATUS",
    "ACCURACY", "ACQTECH", "PROVIDER", "CREDATE", "REVDATE",
)


def road_geometry(blob):
    require(blob is not None and blob[:3] == b"GP\x00", "Invalid Alberta GeoPackage geometry")
    flags = blob[3]
    envelope = (flags >> 1) & 7
    order = "<" if flags & 1 else ">"
    require(envelope < 5 and not flags & 0xf0 and struct.unpack_from(order + "i", blob, 4)[0] == 4617,
            "Invalid Alberta road CRS or GeoPackage envelope")
    geom = shapely.from_wkb(blob[8 + (0, 32, 48, 48, 64)[envelope]:])
    require(geom.geom_type == "LineString" and geom.is_valid and not geom.has_z and not geom.has_m,
            "Expected an intact 2D line from Alberta NRN 17")
    return geom


def boundary_operation():
    group = TransformerGroup(CRS.from_user_input("OGC:CRS84"), CRS.from_epsg(4617), always_xy=True)
    operation, = [candidate for candidate in group.transformers
                  if "Inverse of NAD83(CSRS) to WGS 84 (2)" in candidate.description]
    return operation


def calgary_boundary(source):
    packed = (ROOT / source["sourcePath"]).read_bytes()
    require(sha(packed) == source["sha256"], "Wrong Calgary boundary archive")
    raw = gzip.decompress(packed)
    require(sha(raw) == source["contentSha256"], "Wrong Calgary boundary payload")
    collection = json.loads(raw)
    require(collection["type"] == "FeatureCollection"
            and collection["crs"]["properties"]["name"] == "urn:ogc:def:crs:OGC:1.3:CRS84"
            and len(collection["features"]) == 1, "Unexpected Calgary boundary snapshot")
    feature = collection["features"][0]
    original = shape(feature["geometry"])
    require(feature["properties"]["city"] == "CALGARY" and original.geom_type in ("Polygon", "MultiPolygon")
            and original.is_valid and not original.is_empty, "Invalid City of Calgary polygon")
    # Use the inverse of the named datum operation, not a silent identity transform.
    require(source["sourceCRS"] == "OGC:CRS84", "Unexpected Calgary boundary CRS")
    operation = boundary_operation()
    polygon = transform(operation.transform, original)
    require(polygon.is_valid and not polygon.is_empty and all(map(math.isfinite, polygon.bounds)),
            "Transformed Calgary polygon is invalid")
    return feature, polygon, {"operation": operation.description, "accuracyMetres": operation.accuracy}


def city_roads(db, polygon):
    expected = db.execute("SELECT geometry_type_name,srs_id,z,m FROM gpkg_geometry_columns "
                          "WHERE table_name=? AND column_name='geom'", (TABLE,)).fetchone()
    require(tuple(expected or ()) == ("LINESTRING", 4617, 0, 0), "Wrong Alberta GeoPackage road layer")
    xmin, ymin, xmax, ymax = polygon.bounds
    rows = db.execute(f"""
        SELECT r.fid, r.geom, {", ".join("r." + field for field in ROAD_FIELDS)}
        FROM rtree_{TABLE}_geom AS x JOIN {TABLE} AS r ON x.id=r.fid
        WHERE x.maxx>=? AND x.minx<=? AND x.maxy>=? AND x.miny<=? ORDER BY r.fid
    """, (xmin, xmax, ymin, ymax))
    prepared = prep(polygon)
    result = []
    for row in rows:
        line = road_geometry(row["geom"])
        if not prepared.intersects(line):
            continue
        fields = {key: row[key] for key in ROAD_FIELDS}
        fields.update(primaryindex=row["fid"], province="ab", sourceId=f"{TABLE}:{row['NID']}:{row['fid']}:0")
        result.append({"type": "Feature", "properties": fields,
                       "geometry": {"type": "LineString", "coordinates": [list(xy) for xy in line.coords]}})
    require(result, "No Alberta source roads intersect the official Calgary polygon")
    return result


def station_approach(anchor, features, ordered_rows):
    require(ordered_rows and len(set(ordered_rows)) == len(ordered_rows), "Missing or duplicate approach source rows")
    by_row = {f["properties"]["primaryindex"]: f for f in features
              if f["properties"]["primaryindex"] in ordered_rows}
    require(set(by_row) == set(ordered_rows), "Approach references a road missing from the whole-city input")
    points = [list(anchor)]
    sections = []
    for fid in ordered_rows:
        source = by_row[fid]
        props = source["properties"]
        coordinates = source["geometry"]["coordinates"]
        previous = tuple(points[-1][:2])
        sid = props["sourceId"]
        require(props["ROADJURIS"] == "Public" and props["CLOSING"] in ("No", "Unknown"),
                f"Approach source is not a public, non-confirmed-closed road: {sid}")
        require((previous == tuple(coordinates[0])) != (previous == tuple(coordinates[-1])),
                f"Approach cannot bind an exact, unambiguous end: {sid}")
        reverse = previous == tuple(coordinates[-1])
        direction = props["TRAFFICDIR"]
        require(direction in ("Both directions", "Opposite direction" if reverse else "Same direction"),
                f"Approach contradicts or lacks source direction: {sid}")
        start = len(points) - 1
        travelled = coordinates[::-1] if reverse else coordinates
        for a, b in zip(travelled, travelled[1:]):
            distance = GEO.inv(*a, *b)[2]
            require(math.isfinite(distance) and distance > 0, f"Invalid geodesic edge: {sid}")
            points.append([*b, points[-1][2] + distance])
        sections.append({"sourceId": sid, "startVertex": start, "endVertex": len(points) - 1,
                         "startChainage": points[start][2], "endChainage": points[-1][2], "reversed": reverse,
                         "direction": direction, "sourceLaneCount": props["NBRLANES"],
                         "structure": props["STRUCTTYPE"], "structureId": props["STRUCTID"]})
    require(len({tuple(point[:2]) for point in points}) == len(points), "Approach repeats a source point")
    return points, sections


def approach_blockers(upstream, sections):
    blockers = []
    for left, section in zip([upstream, *sections[:-1]], sections, strict=True):
        sid, start, end = section["sourceId"], section["startChainage"], section["endChainage"]
        structure = section["structure"] not in (None, "None", "Unknown", "Road")
        blockers.append({"code": "missing-deck-or-covered-road-height" if structure else "missing-road-height",
                         "sourceId": sid, "startChainage": start, "endChainage": end,
                         "structureId": section["structureId"], "structureType": section["structure"]})
        for code in ("permitted-turns-unverified", "unverified-road-seam"):
            blockers.append({"code": code, "sourceId": left["sourceId"], "nextSourceId": sid,
                             "startChainage": start, "endChainage": start, "chainageMetres": start})
    return blockers


def official_junctions(db, nodes, roads, source):
    junction, passage = "NRN_AB_17_0_JUNCTION", "NRN_AB_17_0_BLKPASSAGE"
    layers = db.execute(
        "SELECT table_name, geometry_type_name, srs_id, z, m FROM gpkg_geometry_columns "
        "WHERE column_name='geom' AND table_name IN (?, ?) ORDER BY table_name", (junction, passage),
    ).fetchall()
    require([tuple(row) for row in layers] == [(name, "POINT", 4617, 0, 0) for name in (passage, junction)],
            "Wrong Alberta GeoPackage junction or blockage layer")
    bindings, blockages = bind_junctions(
        {"nodes": nodes, "sourceRoads": roads},
        db.execute("SELECT fid,NID,JUNCTYPE,EXITNBR,ACCURACY,REVDATE,geom "
                   "FROM NRN_AB_17_0_JUNCTION ORDER BY fid"),
        db.execute("SELECT fid,NID,ROADNID,BLKPASSTY,ACCURACY,REVDATE,geom "
                   "FROM NRN_AB_17_0_BLKPASSAGE ORDER BY fid"),
        road_layer=TABLE,
    )
    return {"sourceCRS": "EPSG:4617", "databaseSha256": source["databaseSha256"],
            "license": source["license"], "nodeBindings": bindings, "blockedPassages": blockages}


def release_checkpoints(base, points):
    branch = points[0][2]
    step = base["checkpointSpacingMetres"]
    require(step == 25_000, "Unexpected checkpoint spacing")
    result = [row for row in base["checkpoints"] if row["chainageMetres"] <= branch]
    stations = [p[2] for p in points]
    to_nrn = boundary_operation()
    for s in range((math.floor(branch / step) + 1) * step, math.floor(stations[-1] / step) * step + 1, step):
        index = bisect.bisect_left(stations, s)
        if stations[index] == s:
            lon, lat = points[index][:2]
        else:
            a, b = points[index - 1], points[index]
            heading = GEO.inv(*a[:2], *b[:2])[0]
            lon, lat, _ = GEO.fwd(*a[:2], heading, s - a[2])
        # Ottawa-v2 checkpoints are already WGS84; keep both sides in that CRS.
        lon, lat = to_nrn.transform(lon, lat, direction=TransformDirection.INVERSE, errcheck=True)
        result.append({"id": f"chainage-{s:07d}", "chainageMetres": s,
                       "longitude": lon, "latitude": lat,
                       "recoverySurfaceVerified": False, "recoverySnapshotVerified": False})
    require([r["chainageMetres"] for r in result] == list(range(step, math.floor(stations[-1] / step) * step + 1, step)),
            "First-release checkpoint gap")
    return result


def build_release_inputs(provenance, route, database):
    boundary, polygon, conversion = calgary_boundary(provenance["boundary"])
    with closing(sqlite3.connect(database.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
        db.row_factory = sqlite3.Row
        features = city_roads(db, polygon)
        nodes, roads = build_source_incidence(features, route)
        selection = provenance["approach"]
        upstream, = [s for s in route["sourceSections"] if s["sourceId"] == selection["upstreamSourceId"]]
        anchor = route["points"][upstream["endVertex"]]
        require(anchor[2] == upstream["endChainage"] and any(
            r["sourceId"] == upstream["sourceId"] and r["nationalSourceMatches"] for r in roads
        ), "Calgary branch is not bound to the Ottawa-v2 geometry")
        points, sections = station_approach(anchor, features, selection["orderedSourceRows"])
        junctions = official_junctions(db, nodes, roads, provenance["roads"])
        approach_ids = {s["sourceId"] for s in [upstream, *sections]}
        require(not any(approach_ids.intersection(record["sourceRoads"]) for record in junctions["blockedPassages"]),
                "A source blocked passage is linked to the approach")
    require(next(
        f["properties"]["L_STNAME_C"] for f in features if f["properties"]["sourceId"] == sections[-1]["sourceId"]
    ) == "Airport Road", "Approach does not end on the intended landside road")
    approach = {"schemaVersion": 1, "kind": "offline-calgary-approach",
                "sourceCRS": "EPSG:4617", "coordinates": "longitude, latitude, cumulative GRS80 metres",
                "upstreamSourceId": upstream["sourceId"], "points": points, "sourceSections": sections,
                "blockers": approach_blockers(upstream, sections),
                "turnsVerified": False, "publicAccessVerified": False,
                "roadSurfaceVerified": False, "productionReady": False}
    town = {"schemaVersion": 1, "kind": "offline-town-topology", "boundaryId": provenance["boundary"]["id"],
            "sourceCRS": "EPSG:4617", "originalBoundary": boundary, "boundaryGeometry": mapping(polygon),
            "boundaryTransformation": conversion, "fullSourcePolygonExtraction": True,
            "roadCollection": {"type": "FeatureCollection", "features": features,
                               "crs": {"type": "name", "properties": {"name": "EPSG:4617"}}},
            "sourceRoads": roads, "nodes": nodes, "officialJunctionEvidence": junctions,
            "junctionsVerified": False, "publicAccessVerified": False, "collisionReady": False, "productionReady": False}
    return approach, town


def compile_calgary(base, national, output, cache, database, compiler_hash, *, cached, atomic_write, pack, bc_database=None):
    provenance_bytes = PROVENANCE.read_bytes()
    provenance = json.loads(provenance_bytes)
    require(provenance["schemaVersion"] == 1, "Unknown Calgary source version")
    database = Path(database).resolve()
    with database.open("rb") as stream:
        database_hash = hashlib.file_digest(stream, "sha256").hexdigest()
    require(database_hash == provenance["roads"]["databaseSha256"], "Wrong Alberta NRN 17 source database")
    # Verify the municipal snapshot even when using a warm derived cache.
    boundary = provenance["boundary"]
    require(sha((ROOT / boundary["sourcePath"]).read_bytes()) == boundary["sha256"], "Wrong Calgary boundary archive")
    route_raw = gzip.decompress((ROOT / "assets/geodata/national-route-candidate-ottawa-v2.json.gz").read_bytes())
    require(sha(route_raw) == base["candidateContentSha256"], "Wrong Ottawa-v2 source for Calgary")

    def build():
        approach, town = build_release_inputs(provenance, json.loads(route_raw), database)
        return pack(encode({"approach": approach, "town": town}))

    raw, hit = cached(cache, [compiler_hash, "calgary-first-release", sha(provenance_bytes),
                              database_hash, base["candidateContentSha256"]], build)
    payload = json.loads(gzip.decompress(raw))
    approach, town = payload["approach"], payload["town"]
    branch, end = approach["points"][0][2], approach["points"][-1][2]
    highway = [{"id": work["source"]["id"], "worklist": f"../national/{work['worklist']}",
                "worklistSha256": work["worklistSha256"],
                "startChainage": work["source"]["startChainage"],
                "endChainage": min(branch, work["source"]["endChainage"])}
               for work in national["tiles"] if work["source"]["startChainage"] < branch]
    require(highway and highway[-1]["endChainage"] == branch, "Calgary branch has no matching highway worklist")

    def write_blob(kind, payload):
        packed = pack(encode(payload))
        digest = sha(packed)
        name = f"{kind}-{digest}.json.gz"
        atomic_write(output / name, packed)
        return {"path": name, "sha256": digest, "bytes": len(packed)}

    approach_input = write_blob("approach", approach)
    town_input = write_blob("topology", town)
    junctions = town["officialJunctionEvidence"]
    result = {"schemaVersion": 1, "kind": "offline-first-release-source-manifest",
              "id": "horseshoe-bay-to-calgary-airport-v1",
              "candidateContentSha256": base["candidateContentSha256"], "inputProvenanceSha256": sha(provenance_bytes),
              "highwayPrefix": highway, "highwayEndChainageMetres": branch,
              "highwayWorklistPolicy": "Read referenced worklists only within each listed chainage window.",
              "approach": {**approach_input, "lengthMetres": end - branch, "sourceSections": len(approach["sourceSections"])},
              "town": {**town_input, "id": town["boundaryId"], "roadCount": len(town["sourceRoads"]),
                       "nodeCount": len(town["nodes"]),
                       "nodesWithOfficialJunctions": sum(bool(row["junctions"]) for row in junctions["nodeBindings"]),
                       "sourceBlockedPassages": len(junctions["blockedPassages"])},
              "sourceLengthMetres": end, "checkpointSpacingMetres": base["checkpointSpacingMetres"],
              "checkpointCoordinateReferenceSystem": "OGC:CRS84",
              "checkpoints": release_checkpoints(base, approach["points"]),
              "attribution": [*base["attribution"], boundary["attribution"]],
              "roadApproachOnly": True, "fictionalBoardingImplemented": False,
              "generatedMeshMetres": 0, "collisionVerifiedMetres": 0, "continuouslyPlayableMetres": 0,
              "productionReady": False}
    if bc_database is not None:
        from compile_release_crossings import compile_release_crossings

        result["structureCrossings"] = compile_release_crossings(
            json.loads(route_raw), base["candidateContentSha256"], approach, approach_input["sha256"], bc_database,
            database, provenance["roads"], output, cache, cached=cached, atomic_write=atomic_write,
        )
    atomic_write(output / "manifest.json", encode(result))
    return result, hit
