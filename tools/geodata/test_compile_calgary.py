from contextlib import closing
import sqlite3
import struct
import unittest

import shapely
from shapely.geometry import LineString, box

from compile_calgary import (
    ROAD_FIELDS, TABLE, approach_blockers, boundary_operation, city_roads, official_junctions, release_checkpoints,
    station_approach,
)
from route_inputs import GEO


def road(fid, vertices, direction="Same direction", structure="None"):
    props = {"primaryindex": fid, "sourceId": f"road-{fid}", "TRAFFICDIR": direction, "ROADJURIS": "Public",
             "CLOSING": "Unknown", "NBRLANES": 2, "STRUCTTYPE": structure, "STRUCTID": "recorded"}
    return {"properties": props, "geometry": {"type": "LineString", "coordinates": vertices}}


class CalgaryCompilerTests(unittest.TestCase):
    def test_city_filter_preserves_crossing_road_and_excludes_bbox_only_false_positive(self):
        with closing(sqlite3.connect(":memory:")) as db:
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE gpkg_geometry_columns(table_name,column_name,geometry_type_name,srs_id,z,m)")
            db.execute("INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', 'LINESTRING', 4617, 0, 0)", (TABLE,))
            db.execute(f"CREATE TABLE {TABLE}(fid INTEGER PRIMARY KEY,geom BLOB,{','.join(ROAD_FIELDS)})")
            db.execute(f"CREATE VIRTUAL TABLE rtree_{TABLE}_geom USING rtree(id,minx,maxx,miny,maxy)")
            crossing = [(-1, .25), (.25, .25), (2, .25)]
            for fid, vertices in [(1, crossing), (2, [(-1, .9), (.9, 2)])]:
                line = LineString(vertices)
                xmin, ymin, xmax, ymax = line.bounds
                blob = b"GP\x00\x01" + struct.pack("<i", 4617) + shapely.to_wkb(line)
                db.execute(f"INSERT INTO {TABLE}(fid,NID,geom) VALUES(?,?,?)", (fid, f"nid-{fid}", blob))
                db.execute(f"INSERT INTO rtree_{TABLE}_geom VALUES(?,?,?,?,?)", (fid, xmin, xmax, ymin, ymax))
            feature, = city_roads(db, box(0, 0, 1, 1))
        self.assertEqual(feature["properties"]["sourceId"], f"{TABLE}:nid-1:1:0")
        self.assertEqual(feature["geometry"]["coordinates"], [list(xy) for xy in crossing])

    def test_city_binds_exact_official_junctions_and_keeps_road_nid_blockage(self):
        def point(lon, lat):
            return b"GP\x00\x01" + struct.pack("<iBIdd", 4617, 1, 1, lon, lat)

        roads = [{"sourceId": f"{TABLE}:a:{row}:0"} for row in (7, 9)]
        nodes = [{"xy": [-114., 51.]}, {"xy": [-114., 51.001]}]
        source = {"databaseSha256": "c" * 64, "license": "test licence"}
        junction, passage = "NRN_AB_17_0_JUNCTION", "NRN_AB_17_0_BLKPASSAGE"
        with closing(sqlite3.connect(":memory:")) as db:
            db.execute("CREATE TABLE gpkg_geometry_columns(table_name,column_name,geometry_type_name,srs_id,z,m)")
            db.executemany("INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', 'POINT', 4617, 0, 0)",
                           [(junction,), (passage,)])
            db.execute(f"CREATE TABLE {junction}(fid,NID,JUNCTYPE,EXITNBR,ACCURACY,REVDATE,geom)")
            db.execute(f"CREATE TABLE {passage}(fid,NID,ROADNID,BLKPASSTY,ACCURACY,REVDATE,geom)")
            db.executemany(f"INSERT INTO {junction} VALUES (?,?,?,?,?,?,?)", [
                (3, "intersection", "Intersection", "47", 4, 2020, point(-114, 51)),
                (1, "other", "Dead End", None, 4, 2020, point(-114, 51)),
                (2, "nearby", "Intersection", None, 4, 2020, point(-114.0000001, 51.001)),
            ])
            db.executemany(f"INSERT INTO {passage} VALUES (?,?,?,?,?,?,?)", [
                (5, "barrier-a", "a", "Unknown", 5, 2020, point(-114, 51.0005)),
                (6, "barrier-b", "b", "Unknown", 5, 2020, point(-114, 51)),
            ])
            result = official_junctions(db, nodes, roads, source)
            db.execute("UPDATE gpkg_geometry_columns SET srs_id=4326 WHERE table_name=?", (passage,))
            with self.assertRaisesRegex(ValueError, "junction or blockage layer"):
                official_junctions(db, nodes, roads, source)

        self.assertEqual(result["databaseSha256"], source["databaseSha256"])
        self.assertEqual([[item["nid"] for item in row["junctions"]] for row in result["nodeBindings"]],
                         [["other", "intersection"], []])
        blockage, = result["blockedPassages"]
        self.assertEqual(blockage["xy"], (-114., 51.0005))
        self.assertEqual(blockage["sourceRoads"], [road["sourceId"] for road in roads])

    def test_approach_keeps_geodesic_metres_and_requires_a_known_exact_directed_join(self):
        a, b, via, c = [-114, 51], [-114, 51.001], [-113.999, 51.0015], [-113.998, 51.002]
        records = [road(5, [a, b]), road(6, [c, via, b], "Opposite direction", "Bridge")]
        points, sections = station_approach([*a, 900], records, [5, 6])
        self.assertEqual([r[:2] for r in points], [a, b, via, c])
        self.assertTrue(sections[1]["reversed"])
        self.assertAlmostEqual(points[-1][2] - 900, GEO.line_length(*zip(a, b, via, c)), places=8)
        self.assertEqual(sections[0]["endChainage"], sections[1]["startChainage"])
        blockers = approach_blockers({"sourceId": "ottawa-through-calgary"}, sections)
        self.assertIn({"code": "unverified-road-seam", "sourceId": "ottawa-through-calgary",
                       "nextSourceId": "road-5", "startChainage": 900, "endChainage": 900, "chainageMetres": 900}, blockers)
        self.assertIn("missing-deck-or-covered-road-height", {r["code"] for r in blockers if r["sourceId"] == "road-6"})
        for direction in ("Unknown", "Same direction"):
            with self.subTest(direction=direction):
                records[1]["properties"]["TRAFFICDIR"] = direction
                with self.assertRaisesRegex(ValueError, "source direction"):
                    station_approach([*a, 900], records, [5, 6])
        records[1]["properties"]["TRAFFICDIR"] = "Opposite direction"
        records[1]["geometry"]["coordinates"][-1] = [-114.0000001, 51.001]
        with self.assertRaisesRegex(ValueError, "exact"):
            station_approach([*a, 900], records, [5, 6])

    def test_checkpoint_after_branch_uses_approach_not_the_ottawa_v2_eastward_station(self):
        a, b = [-114, 51.0], [-114, 51.01]
        base = {"checkpointSpacingMetres": 25_000, "checkpoints": [
            {"id": "chainage-0025000", "chainageMetres": 25_000, "longitude": -123, "latitude": 49},
            {"id": "chainage-0050000", "chainageMetres": 50_000, "longitude": -100, "latitude": 40},
        ]}
        points, _ = station_approach([*a, 49_500], [road(1, [a, b])], [1])
        previous, branch = release_checkpoints(base, points)
        self.assertEqual(previous, base["checkpoints"][0])
        self.assertEqual(branch["chainageMetres"], 50_000)
        self.assertFalse(branch["recoverySurfaceVerified"])
        self.assertFalse(branch["recoverySnapshotVerified"])
        lon, lat = boundary_operation().transform(branch["longitude"], branch["latitude"], errcheck=True)
        self.assertNotEqual(lon, branch["longitude"])
        self.assertAlmostEqual(GEO.inv(*a, lon, lat)[2], 500, places=5)


if __name__ == "__main__":
    unittest.main()
