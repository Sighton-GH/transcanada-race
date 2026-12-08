import sqlite3
import struct
import unittest

import shapely
from shapely.geometry import LineString

from compile_release_crossings import LAYERS, provincial_structures, release_route
from structure_crossings import crossing_blockers


class ReleaseCrossingsTest(unittest.TestCase):
    def test_contact_after_turnoff_belongs_to_calgary_not_ottawa(self):
        def section(source_id, start, end):
            return {"sourceId": source_id, "startVertex": start, "endVertex": end, "structureId": "shared-deck"}

        anchor = [-114., 51., 100]
        prefix = section("highway", 0, 1)
        national = {"points": [[-114.01, 51., 0], anchor, [-113.99, 51., 200]],
                    "sourceSections": [prefix, section("ottawa", 1, 2)]}
        approach = {"upstreamSourceId": "highway", "points": [anchor, [-114., 51.01, 200]],
                    "sourceSections": [section("airport-road", 0, 1)]}
        cross = {"type": "LineString", "coordinates": [(-114.001, 51.005), (-113.999, 51.005)]}
        abandoned = {"type": "LineString", "coordinates": [(-113.995, 50.999), (-113.995, 51.001)]}
        structures = {"crossing": (("shared-deck", "Bridge", cross), set()),
                      "airport-road": (("shared-deck", "Bridge", cross), set()),
                      "old-branch-cross": (("other", "Bridge", abandoned), set())}
        route = release_route(national, approach)
        contact, = crossing_blockers(route, structures, exclude_shared_structure_id=False)
        self.assertEqual(contact["sourceId"], "airport-road")
        self.assertEqual(contact["structureSourceId"], "crossing")
        self.assertAlmostEqual(contact["chainageMetres"], 150)
        self.assertEqual(route["points"][1], anchor)
        self.assertEqual(approach["sourceSections"][0]["startVertex"], 0)
        with self.assertRaisesRegex(ValueError, "prefix endpoint"):
            release_route(national, {**approach, "points": [[-114.00001, 51., 100], approach["points"][1]]})

    def test_scan_uses_exact_provincial_layer_and_keeps_distinct_source_rows(self):
        layer, pk, schema = LAYERS["ab"]
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        db.execute("CREATE TABLE gpkg_geometry_columns(table_name,column_name,geometry_type_name,srs_id,z,m)")
        db.execute("INSERT INTO gpkg_geometry_columns VALUES (?, 'geom', ?, ?, ?, ?)", (layer, *schema))
        db.execute(f"CREATE TABLE {layer}({pk} INTEGER PRIMARY KEY,NID,STRUCTID,STRUCTTYPE,geom)")
        line = LineString([(-114., 51.), (-114., 51.01)])
        blob = b"GP\x00\x01" + struct.pack("<i", 4617) + shapely.to_wkb(line)
        db.executemany(f"INSERT INTO {layer} VALUES (?, 'same-nid', 'same-deck', ?, ?)",
                       [(3, "Bridge covered", blob), (2, "None", None), (1, "Bridge", blob)])
        result = provincial_structures(db, "ab")
        self.assertEqual(list(result), [f"{layer}:same-nid:{i}:0" for i in (1, 3)])
        self.assertEqual([value[0][1] for value in result.values()], ["Bridge", "Bridge covered"])
        db.execute("UPDATE gpkg_geometry_columns SET srs_id=4326")
        with self.assertRaisesRegex(ValueError, "Wrong pinned NRN structure layer"):
            provincial_structures(db, "ab")
