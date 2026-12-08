import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile

import numpy as np

from audit_lidar_returns import audit
from package_refined_overlays import sha
from sample_metro_vancouver_road_window import HEIGHT_DATUM, METADATA, collect


def archive():
    import laspy
    from pyproj import CRS

    header = laspy.LasHeader(point_format=6, version="1.4")
    header.scales = [0.001] * 3
    header.offsets = [485000, 5466000, 0]
    header.add_crs(CRS.from_epsg(3157))
    cloud = laspy.LasData(header)
    cloud.x = np.array([484995, 485015, 485002, 485007, 485004, 485009])
    cloud.y = np.array([5465992, 5466008, 5465999, 5466001, 5466004, 5466000])
    cloud.z = np.array([99, 99, 101, 109, 123, 125])
    cloud.classification = [2, 2, 2, 17, 2, 2]
    out, raw = io.BytesIO(), io.BytesIO()
    cloud.write(raw)
    with ZipFile(out, "w", compression=ZIP_DEFLATED) as zip_file:
        zip_file.writestr(METADATA, b"synthetic vertical metadata")
        zip_file.writestr("484500_5466000.las", raw.getvalue())
    return out.getvalue()


class SyntheticRange(io.BytesIO):
    acquired_bytes = 0


class MetroVancouverWindowTests(unittest.TestCase):
    def test_streams_and_audits_only_requested_las_returns_in_native_frame(self):
        axes = np.array([100, 110])
        xy = np.array([[485000, 5466000], [485010, 5466000]])
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp) / "window"
            with patch("sample_metro_vancouver_road_window.RangeArchive", return_value=SyntheticRange(archive())), \
                    patch("sample_metro_vancouver_road_window.METADATA_SHA256", sha(b"synthetic vertical metadata")), \
                    patch("sample_metro_vancouver_road_window.candidate", return_value=({}, "a" * 64)), \
                    patch("sample_metro_vancouver_road_window.source_legs", return_value=(axes, xy)):
                result = collect("484500_5466000.las", 101, 109, 3, target, Path(temp) / "cache")
            self.assertEqual(result["retainedReturns"], 2)
            record = json.loads((target / "manifest.json").read_bytes())
            self.assertFalse(record["productionReady"])
            returned, = record["sources"]
            self.assertEqual(returned["nativePointsRead"], 6)
            self.assertEqual(returned["heightDatum"], HEIGHT_DATUM)
            bands = audit(target, result["manifestSha256"], 101, 109, 4)["sources"][0]["bands"]
            self.assertEqual(bands[0]["centre"]["groundClass"]["nativeZRange"], [101, 101])
            self.assertEqual(bands[1]["left"]["otherClasses"]["nativeZRange"], [109, 109])

    def test_rejects_an_unsupported_member_before_network_access(self):
        with tempfile.TemporaryDirectory() as temp, patch("sample_metro_vancouver_road_window.RangeArchive") as network:
            with self.assertRaisesRegex(ValueError, "Invalid LAS member name"):
                collect("../484500_5466000.las", 101, 109, 3, Path(temp) / "window", Path(temp) / "cache")
            network.assert_not_called()


if __name__ == "__main__":
    unittest.main()
