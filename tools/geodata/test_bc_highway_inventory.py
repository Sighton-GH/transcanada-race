import collections
import gzip
import hashlib
import json
import unittest

from acquire_bc_highway_inventory import LICENCE, ROOT, validate


class ProvincialHighwayInventoryTests(unittest.TestCase):
    def test_acquired_records_retain_source_geometry_and_separate_carriageways(self):
        data = ROOT / "assets/geodata"
        manifest = json.loads((data / "bc-mot-horseshoe-inventory-2861b32abd46a157.json").read_bytes())
        layers = {}
        for name, meta in manifest["records"].items():
            packed = (data / meta["file"]).read_bytes()
            raw = gzip.decompress(packed)
            self.assertEqual(hashlib.sha256(packed).hexdigest(), meta["gzipSha256"])
            self.assertEqual(hashlib.sha256(raw).hexdigest(), meta["sourceSha256"])
            self.assertEqual(meta["licence"], LICENCE)
            source = json.loads(raw)
            ids = [f["attributes"]["OBJECTID"] for f in source["features"]]
            self.assertEqual(len(ids), meta["count"])
            validate(source, ids, meta["recordKey"])
            self.assertTrue(source["hasM"])  # Route measure, not an elevation.
            layers[name] = source["features"]
        directions = {f["attributes"]["HIGHWAY_NUMBER"]: f["attributes"]["RFI_HIGHWAY_DIRECTION"]
                      for f in layers["road-features"] if f["attributes"]["HIGHWAY_NUMBER"] in ("H1", "H1R")}
        self.assertEqual(directions, {"H1": "Eastbound", "H1R": "Westbound"})
        marked = collections.Counter(f["attributes"]["DIVIDED_HIGHWAY_IND"] for f in layers["highway-profile"]
                                     if f["attributes"]["HIGHWAY_NUMBER"] == "1")
        self.assertEqual(marked, {"Yes": 21})
        self.assertFalse(manifest["productionReady"])

    def test_rejects_transfer_truncation_and_wrong_objects_even_with_same_count(self):
        f = {"attributes": {"OBJECTID": 2, "ID": 3}, "geometry": {"paths": [[[0, 0], [1, 1]]]}}
        data = {"geometryType": "esriGeometryPolyline", "spatialReference": {"wkid": 3005}, "features": [f]}
        with self.assertRaisesRegex(ValueError, "selection"):
            validate(data, [7], "ID")
        with self.assertRaisesRegex(ValueError, "truncated"):
            validate(dict(data, exceededTransferLimit=True), [2], "ID")
