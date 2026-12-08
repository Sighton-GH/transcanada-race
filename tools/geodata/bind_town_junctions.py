"""Join municipal road ends to exact official NRN junctions and blocked passages."""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import io
import json
import math
from pathlib import Path
import sqlite3
import struct

from build_town_incidence import DATA, ROOT, check, sha


INCIDENCE = DATA / "town-incidence-bc-municipality-121-ef83e963a04bb8a3.json.gz"
INCIDENCE_SHA = "ef83e963a04bb8a36dab330ea0bec7a99291c28803a669a6f2b1870bdbeaaba1"
DATABASE_SHA = "4ffe4d6b719bdc32abda697fab8ccb2773b2958b80436a46cee929a0e2aef730"


def point(blob):
    # This pinned edition stores little-endian 2D WKB points without an envelope.
    check(len(blob) == 29 and blob[:13] == b"GP\x00\x01" + struct.pack("<iBI", 4617, 1, 1),
          "Unexpected source point encoding or CRS")
    lon, lat = struct.unpack_from("<dd", blob, 13)
    check(math.isfinite(lon) and math.isfinite(lat) and abs(lon) <= 180 and abs(lat) <= 90,
          "Invalid junction or blockage geometry")
    return lon, lat


def bind(incidence, junctions, blockages, *, road_layer="NRN_BC_14_0_ROADSEG"):
    positions = {tuple(n["xy"]): i for i, n in enumerate(incidence["nodes"])}
    check(len(positions) == len(incidence["nodes"]), "Duplicate incidence position")
    matches = defaultdict(list)
    for row, nid, kind, exit_number, accuracy, revision, geometry in junctions:
        index = positions.get(point(geometry))
        if index is not None:
            matches[index].append(dict(row=row, nid=nid, junctionType=kind, exitNumber=exit_number,
                                       accuracyMetres=accuracy, revision=revision))
    by_nid = defaultdict(list)
    for road in incidence["sourceRoads"]:
        layer, nid, _, _ = road["sourceId"].split(":")
        check(layer == road_layer and nid, "Unexpected road layer or missing road NID")
        by_nid[nid].append(road["sourceId"])
    barriers = []
    for row, nid, road_nid, kind, accuracy, revision, geometry in blockages:
        if road_nid in by_nid:
            barriers.append(dict(row=row, nid=nid, roadNid=road_nid, sourceRoads=by_nid[road_nid],
                                 type=kind, xy=point(geometry), accuracyMetres=accuracy, revision=revision))
    return ([dict(node=i, junctions=matches[i]) for i in range(len(positions))], barriers)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path, help="English GeoPackage from the pinned BC edition 14 ZIP")
    args = parser.parse_args()
    with args.database.open("rb") as source:
        check(hashlib.file_digest(source, "sha256").hexdigest() == DATABASE_SHA, "Changed BC GeoPackage")
    raw = INCIDENCE.read_bytes()
    check(sha(raw) == INCIDENCE_SHA, "Changed municipal road index")
    incidence = json.loads(gzip.decompress(raw))
    source, = (row for row in json.loads((DATA / "national-source-report.json").read_bytes())["sources"]
               if row["province"] == "bc")
    with sqlite3.connect(args.database.resolve().as_uri() + "?mode=ro&immutable=1", uri=True) as db:
        nodes, barriers = bind(incidence, db.execute(
            "SELECT primaryindex,NID,JUNCTYPE,EXITNBR,ACCURACY,REVDATE,geom FROM NRN_BC_14_0_JUNCTION ORDER BY primaryindex"
        ), db.execute(
            "SELECT primaryindex,NID,ROADNID,BLKPASSTY,ACCURACY,REVDATE,geom FROM NRN_BC_14_0_BLKPASSAGE ORDER BY primaryindex"
        ))
    result = dict(schemaVersion=1, kind="offline-nrn-junction-bindings", townId=incidence["townId"],
                  archiveUrl=source["url"], archiveSha256=source["archiveSha256"], databaseSha256=DATABASE_SHA,
                  sourceCRS=incidence["sourceCRS"], incidencePath=str(INCIDENCE.relative_to(ROOT)),
                  incidenceSha256=INCIDENCE_SHA, attribution=incidence["attribution"], license=source["license"],
                  nodeBindings=nodes, blockedPassages=barriers, accessVerified=False,
                  turnRestrictionsVerified=False, collisionReady=False, fullTownPlayable=False)
    stream = io.BytesIO()
    with gzip.GzipFile(fileobj=stream, mode="wb", filename="", mtime=0, compresslevel=9) as out:
        out.write((json.dumps(result, allow_nan=False, separators=(",", ":")) + "\n").encode())
    packed = stream.getvalue()
    target = DATA / f"town-junctions-bc-municipality-121-{sha(packed)[:16]}.json.gz"
    if target.exists():
        check(target.read_bytes() == packed, "Artifact identity mismatch")
    else:
        with target.open("xb") as out:
            out.write(packed)
    print(json.dumps(dict(path=str(target.relative_to(ROOT)), sha256=sha(packed),
                          matchedNodes=sum(bool(n["junctions"]) for n in nodes),
                          unmatchedNodes=sum(not n["junctions"] for n in nodes),
                          sourceTypes=Counter(j["junctionType"] for n in nodes for j in n["junctions"]),
                          blockedPassages=len(barriers), fullTownPlayable=False), indent=2))


if __name__ == "__main__":
    main()
