import io
from pathlib import Path
import tempfile
import unittest

import numpy as np

from audit_lidar_returns import CGVD2013, audit
from package_refined_overlays import encode, sha
from sample_copc_road_window import NATIVE_FIELDS


def source(directory, number, rows, *, verified=False):
    stream = io.BytesIO()
    np.save(stream, np.array(rows, dtype="<f8").reshape((-1, 7)), allow_pickle=False)
    data = stream.getvalue()
    name = f"{number}.npy"
    (directory / name).write_bytes(data)
    return {"sourceId": f"nrcan-copc:{number}", "path": name, "sha256": sha(data),
            "retainedReturns": len(rows), "horizontalCRS": "EPSG:3157",
            "verticalCRS": "EPSG:6647" if verified else None,
            "heightDatum": CGVD2013 if verified else "Unverified; raw native Z only"}


def manifest(directory, sources):
    data = encode({"schemaVersion": 1, "kind": "offline-copc-road-window",
                   "candidateContentSha256": "a" * 64,
                   "endExclusive": True, "roadSurfaceVerified": False, "productionReady": False,
                   "intervalMetres": [100, 104], "halfWidthMetres": 3,
                   "fields": NATIVE_FIELDS, "sources": sources})
    (directory / "manifest.json").write_bytes(data)
    return sha(data)


class LidarReturnAuditTests(unittest.TestCase):
    def test_audits_exact_bins_without_mixing_vertical_datums(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            a = source(directory, 1, [[102, 0, 90, 2, 1, 1, 7],
                                      [101, -1, 100, 2, 1, 1, 7],
                                      [101, 1, 115, 17, 1, 1, 7],
                                      [100, -3, 98, 2, 1, 1, 7]], verified=True)
            b = source(directory, 2, [[101, 0, 302, 17, 1, 1, 8]])
            digest = manifest(directory, [a, b])
            result = audit(directory, digest, 100, 103.5, 2)
            self.assertFalse(result["roadSurfaceVerified"])
            self.assertEqual(result["continuouslyPlayableMetres"], 0)
            first, second = result["sources"]
            self.assertEqual(first["heightDatum"], CGVD2013)
            self.assertEqual(second["heightDatum"], "Unverified; raw native Z only")
            left, right = first["bands"]
            self.assertEqual(left["intervalMetres"], [100, 102])
            self.assertEqual(right["intervalMetres"], [102, 103.5])
            self.assertEqual(left["centre"]["groundClass"], {"returns": 1, "nativeZRange": [100, 100]})
            self.assertEqual(right["centre"]["groundClass"]["nativeZRange"], [90, 90])
            self.assertEqual(left["right"]["groundClass"]["nativeZRange"], [98, 98])
            self.assertEqual(left["left"]["otherClasses"]["nativeZRange"], [115, 115])
            self.assertEqual(second["bands"][0]["centre"]["groundClass"], {"returns": 0, "nativeZRange": None})
            self.assertEqual(second["bands"][0]["centre"]["otherClasses"]["nativeZRange"], [302, 302])

    def test_does_not_accept_changed_or_misbound_observations(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            a = source(directory, 1, [[100, 3, 98, 2, 1, 1, 7]])
            digest = manifest(directory, [a])
            self.assertEqual(audit(directory, digest, 100, 104, 2)["sources"][0]["bands"][0]["left"]["groundClass"]["returns"], 1)
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                audit(directory, "f" * 64, 100, 104, 2)
            with self.assertRaisesRegex(ValueError, "Unbound LiDAR source array"):
                audit(directory, manifest(directory, [{**a, "path": "../1.npy"}]), 100, 104, 2)
            with self.assertRaisesRegex(ValueError, "Invalid LiDAR array"):
                audit(directory, manifest(directory, [{**a, "retainedReturns": 2}]), 100, 104, 2)
            b = source(directory, 2, [[104, 0, 98, 2, 1, 1, 7]])
            with self.assertRaisesRegex(ValueError, "outside the declared window"):
                audit(directory, manifest(directory, [b]), 100, 104, 2)
            data = (directory / "1.npy").read_bytes() + b"extra"
            (directory / "1.npy").write_bytes(data)
            with self.assertRaisesRegex(ValueError, "Invalid LiDAR array"):
                audit(directory, manifest(directory, [{**a, "sha256": sha(data)}]), 100, 104, 2)


if __name__ == "__main__":
    unittest.main()
