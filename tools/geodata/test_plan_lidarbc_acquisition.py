import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from shapely.geometry import LineString, box, mapping

from package_refined_overlays import encode, sha
from plan_lidarbc_acquisition import CRS, acquire, compare_copc, map_sources, plan


def row(fid, west, east, url=None):
    return {"type": "Feature", "geometry": mapping(box(west, 49, east, 50)),
            "properties": {"OBJECTID": fid, "s3Url": url or f"https://nrs.objectstore.gov.bc.ca/gdwuts/092/{fid}.laz",
                           "maptile": str(fid), "year": 2021, "contract": "test", "projection": "utm10",
                           "vert_datum": "CGVD2013", "s3RptUrl": None}}


class LidarBCPlanTests(unittest.TestCase):
    def setUp(self):
        self.legs = [LineString([(-123.2, 49.5), (-123.1, 49.5)])]
        self.scope = {"candidateContentSha256": "candidate", "sourceManifestSha256": "manifest",
                      "approachSha256": "approach", "intervalMetres": [100, 200],
                      "boundsEPSG4326": [-123.201, 49.499, -123.099, 49.501],
                      "coordinateOperation": "fixture", "densificationMaxMetres": 100}

    def test_pins_and_reuses_the_capture_offline(self):
        ids = encode({"objectIdFieldName": "OBJECTID", "objectIds": [7, 4]})
        raw = encode({"type": "FeatureCollection", "crs": CRS,
                      "features": [row(7, -123.15, -123.05), row(4, -123.25, -123.12)]})
        with tempfile.TemporaryDirectory() as temp, patch(
                "plan_lidarbc_acquisition.selection", return_value=(self.scope, self.legs, [100, 200])):
            folder = Path(temp) / "snapshot"
            with patch("plan_lidarbc_acquisition.fetch", side_effect=[ids, raw]) as fetch:
                info = acquire(Path("unused"), 100, 200, folder)
                self.assertIn("returnIdsOnly=true", fetch.call_args_list[0].args[0])
                self.assertIn("objectIds=4%2C7", fetch.call_args_list[1].args[0])
            with patch("plan_lidarbc_acquisition.urlopen", side_effect=AssertionError("offline network")):
                first = plan(Path("unused"), folder, info["manifestSha256"])
                self.assertEqual(encode(plan(Path("unused"), folder, info["manifestSha256"])), encode(first))
                self.assertEqual(first["indexedCentrelineMetres"], 100)
                self.assertEqual([entry["sourceId"] for entry in first["sources"]],
                                 ["lidarbc-point-cloud:4", "lidarbc-point-cloud:7"])
                self.assertFalse(first["productionReady"])
                self.assertFalse(first["roadSurfaceVerified"])
                (folder / "footprints.geojson").write_bytes(raw.replace(b"2021", b"2022"))
                with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                    plan(Path("unused"), folder, info["manifestSha256"])

    def test_rejects_missing_features_and_accepts_an_empty_selection(self):
        data = {"type": "FeatureCollection", "crs": CRS, "features": []}
        with tempfile.TemporaryDirectory() as temp, patch(
                "plan_lidarbc_acquisition.selection", return_value=(self.scope, self.legs, [100, 200])):
            folder = Path(temp) / "snapshot"
            inventory = {"objectIdFieldName": "OBJECTID", "objectIds": [7]}
            with patch("plan_lidarbc_acquisition.fetch", side_effect=[encode(inventory), encode(data)]):
                with self.assertRaisesRegex(ValueError, "does not match selected IDs"):
                    acquire(Path("unused"), 100, 200, folder)
                self.assertFalse(folder.exists())
            with patch("plan_lidarbc_acquisition.fetch", return_value=encode({**inventory, "objectIds": []})) as fetch:
                info = acquire(Path("unused"), 100, 200, folder)
                fetch.assert_called_once()
            self.assertEqual(plan(Path("unused"), folder, info["manifestSha256"])["unindexedWindowsMetres"], [[100, 200]])

    def test_excludes_noncanonical_urls_and_invalid_geometry(self):
        valid = row(4, -123.25, -123.1)
        bad_url = row(7, -123.25, -123.1, "https://example.invalid/gdwuts/092/7.laz")
        invalid = {**row(8, -123.25, -123.1), "geometry": {"type": "Polygon", "coordinates": [
            [(-123.19, 49.4), (-123.11, 49.6), (-123.19, 49.6), (-123.11, 49.4), (-123.19, 49.4)]]}}
        sources, excluded = map_sources([bad_url, invalid, valid], self.legs, [100, 200])
        self.assertEqual([s["sourceId"] for s in sources], ["lidarbc-point-cloud:4"])
        self.assertEqual([s["sourceId"] for s in excluded], ["lidarbc-point-cloud:7", "lidarbc-point-cloud:8"])

    def test_counts_only_new_intersections_and_checks_the_binding(self):
        base = {**self.scope, "intervalMetres": [0, 300], "unindexedWindowsMetres": [[20, 120], [140, 180], [240, 300]],
                "kind": "offline-copc-acquisition-plan", "schemaVersion": 1,
                "productionReady": False, "roadSurfaceVerified": False}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "copc.json"
            raw = encode(base)
            path.write_bytes(raw)
            comparison = compare_copc(path, sha(raw), self.scope, [[102, 110], [131, 151], [170, 195]])
            self.assertEqual(comparison["additionalLidarBCWindowsMetres"], [[102, 110], [140, 151], [170, 180]])
            self.assertEqual(comparison["additionalLidarBCIndexedMetres"], 29)
            self.assertEqual(comparison["unindexedByEitherWindowsMetres"], [[100, 102], [110, 120], [151, 170]])
            with self.assertRaisesRegex(ValueError, "same source route"):
                compare_copc(path, sha(raw), {**self.scope, "approachSha256": "wrong"}, [])


if __name__ == "__main__":
    unittest.main()
