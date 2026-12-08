"""Scan pinned provincial NRN structure lines against the entire first-release route."""

from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import struct

import shapely
from shapely.geometry import mapping

from bind_town_junctions import DATABASE_SHA as BC_DATABASE_SHA
from package_refined_overlays import ROOT, encode, require, sha
from structure_crossings import crossing_blockers


STRUCTURE_TYPES = ("Bridge", "Bridge covered", "Dam", "Snowshed", "Tunnel")
LAYERS = {
    "bc": ("NRN_BC_14_0_ROADSEG", "primaryindex", ("GEOMETRY", 4617, 2, 2)),
    "ab": ("NRN_AB_17_0_ROADSEG", "fid", ("LINESTRING", 4617, 0, 0)),
}


def release_route(national, approach):
    anchor, = (section for section in national["sourceSections"] if section["sourceId"] == approach["upstreamSourceId"])
    end = anchor["endVertex"]
    require(national["points"][end] == approach["points"][0], "Calgary approach does not bind the prefix endpoint")
    return {
        "points": national["points"][:end] + approach["points"],
        "sourceSections": [s for s in national["sourceSections"] if s["endVertex"] <= end]
        + [{**s, "startVertex": s["startVertex"] + end, "endVertex": s["endVertex"] + end}
           for s in approach["sourceSections"]],
    }


def provincial_structures(db, province):
    layer, pk, schema = LAYERS[province]
    found = db.execute("SELECT geometry_type_name,srs_id,z,m FROM gpkg_geometry_columns "
                       "WHERE table_name=? AND column_name='geom'", (layer,)).fetchone()
    require(found == schema, f"Wrong pinned NRN structure layer: {layer}")
    rows = db.execute(
        f"SELECT {pk},NID,STRUCTID,STRUCTTYPE,geom FROM {layer} "
        "WHERE STRUCTTYPE IN (?,?,?,?,?) ORDER BY 1", STRUCTURE_TYPES,
    )
    result = {}
    for index, nid, structure_id, kind, blob in rows:
        sid = f"{layer}:{nid}:{index}:0"
        require(nid and sid not in result and blob and len(blob) >= 8 and blob[:3] == b"GP\x00",
                f"Invalid NRN structure source row: {sid}")
        flags = blob[3]
        envelope = (flags >> 1) & 7
        endian = "<" if flags & 1 else ">"
        require(envelope < 5 and not flags & 0xf0 and struct.unpack_from(endian + "i", blob, 4)[0] == 4617,
                f"Invalid NRN structure GeoPackage header: {sid}")
        line = shapely.from_wkb(blob[8 + (0, 32, 48, 48, 64)[envelope]:])
        require(line.geom_type == "LineString" and line.is_valid and not line.is_empty and line.length > 0
                and not line.has_z and not line.has_m, f"Expected an intact 2D structure line: {sid}")
        result[sid] = ((structure_id, kind, mapping(line)), set())
    require(result, f"No structure lines in {layer}")
    return result


def compile_release_crossings(national, candidate_hash, approach, approach_hash, bc_database, ab_database, ab_source,
                              output, cache, *, cached, atomic_write):
    bc_database = bc_database.resolve()
    with bc_database.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == BC_DATABASE_SHA, "Wrong BC NRN 14 source database")
    ledger = json.loads((ROOT / "assets/geodata/national-source-report.json").read_bytes())
    bc, = (row for row in ledger["sources"] if row["province"] == "bc")
    sources = [
        {"province": province, "layer": LAYERS[province][0], "archiveUrl": row["url"],
         "archiveSha256": row["archiveSha256"], "databaseSha256": digest, "sourceCRS": "EPSG:4617",
         "license": row["license"]}
        for province, row, digest in (("bc", bc, BC_DATABASE_SHA), ("ab", ab_source, ab_source["databaseSha256"]))
    ]
    here = Path(__file__).parent
    inputs = [sha((here / name).read_bytes()) for name in
              ("compile_release_crossings.py", "structure_crossings.py", "requirements.txt")]

    def build():
        route = release_route(national, approach)
        structures = {}
        scanned = {}
        for source, path in zip(sources, (bc_database, ab_database), strict=True):
            province = source["province"]
            with closing(sqlite3.connect(path.as_uri() + "?mode=ro&immutable=1", uri=True)) as db:
                found = provincial_structures(db, province)
            structures.update(found)
            scanned[province] = len(found)
        # NIDs and structure IDs can be shared by distinct fragments, approaches or decks.
        # On the provincial scan only the exact canonical row is a confirmed self-contact.
        blockers = crossing_blockers(route, structures, exclude_shared_structure_id=False, include_overlaps=True)
        point_count = sum(row["code"] == "structure-crossing-height-unverified" for row in blockers)
        return encode({
            "schemaVersion": 2, "kind": "offline-first-release-structure-crossings",
            "candidateContentSha256": candidate_hash, "approachSha256": approach_hash,
            "highwayEndChainageMetres": approach["points"][0][2], "sourceLengthMetres": route["points"][-1][2],
            "sources": sources, "structureTypes": list(STRUCTURE_TYPES), "sourceLinesScanned": scanned,
            "pointContacts": point_count, "overlapSpans": len(blockers) - point_count,
            "blockers": blockers, "productionReady": False,
            "limitations": "Point and exact 2D line contacts against source chords in EPSG:4617, not verified "
                           "elevations, turns or access. Structures missing from the source layers and near "
                           "misses are not measured.",
        })

    raw, _ = cached(cache, [inputs, sources, candidate_hash, approach_hash], build)
    digest = sha(raw)
    name = f"crossings-{digest}.json"
    atomic_write(output / name, raw)
    result = json.loads(raw)
    return {"path": name, "sha256": digest, "bytes": len(raw),
            "pointContacts": result["pointContacts"], "overlapSpans": result["overlapSpans"]}
