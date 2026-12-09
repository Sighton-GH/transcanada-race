import gzip
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from audit_calgary_road_batch import join_report, mesh_edge, partition_windows, summarize_window
from compile_calgary_road_window import FLAGS
from package_refined_overlays import encode, sha


class CalgaryRoadBatchTests(unittest.TestCase):
    def test_keeps_checkpoint_exact_and_every_window_within_the_mesh_bound(self):
        windows = partition_windows(7900, 27500, [25000])
        self.assertEqual((windows[0][0], windows[-1][-1]), (7900, 27500))
        self.assertIn(25000, [start for start, _, _ in windows])
        for start, seam, end in windows:
            self.assertTrue(start < seam < end <= start + 2000)
        self.assertEqual([end for _, _, end in windows[:-1]], [start for start, _, _ in windows[1:]])

    def test_measures_exported_edges_in_the_same_frame_and_marks_missing_joins(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)

            def add_tile(height, start, end, east):
                tile = {**FLAGS, "kind": "offline-estimated-road-mesh-tile", "startChainage": start, "endChainage": end,
                        "origin": {"lat": 0, "lon": 0, "height": height},
                        "surface": {"kind": "road", "positions": [east, 20-height, -4, east, 20-height, 4] * 2}}
                blob = gzip.compress(encode(tile), mtime=0)
                checksum = sha(blob)
                name = f"road-{checksum}.json.gz"
                (folder / name).write_bytes(blob)
                return {"path": name, "sha256": checksum, "bytes": len(blob), "startChainage": start, "endChainage": end}

            def edge(ref, start):
                result = mesh_edge(folder, ref, 20, start)
                return result, result

            left = edge(add_tile(20, 10, 20, 0), False)
            matching = edge(add_tile(25, 20, 30, 0), True)
            right = edge(add_tile(25, 20, 30, .01), True)
            before = {"id": "left", "intervalMetres": [0, 20], "edgeSourceIds": ["approach", "approach"]}
            after = {"id": "right", "intervalMetres": [20, 40], "edgeSourceIds": ["exit", "exit"]}
            self.assertEqual(join_report(before, after, left, matching)["status"], "PASS")
            mismatch = join_report(before, after, left, right)
            self.assertEqual(mismatch["status"], "FAIL")
            self.assertAlmostEqual(mismatch["maximumEdgeGapMetres"], .01)
            self.assertEqual(mismatch["sourceIds"], ["approach", "exit"])
            self.assertEqual(join_report(before, after, left, None)["status"], "NOT RUN")

    def test_missing_source_file_is_recorded_against_the_window(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory)
            with patch("audit_calgary_road_batch.compile_window",
                       side_effect=FileNotFoundError(2, "missing", str(folder / "ground-missing.json.gz"))):
                structure = {"sourceId": "bridge", "structure": "Bridge", "startChainage": 22, "endChainage": 35}
                row, edges, hit = summarize_window(1, (20, 30, 40), [structure],
                                                   folder / "build", folder / "out", folder / "cache")
            self.assertEqual(row, {"id": "window-0001", "intervalMetres": [20, 40], "sourceIds": ["bridge"],
                                   "edgeSourceIds": ["bridge", "bridge"],
                                   "structureIntervals": [{"sourceId": "bridge", "structure": "Bridge", "intervalMetres": [22, 35]}],
                                   "meshStatus": "FAILED", "error": "Missing input: ground-missing.json.gz"})
            self.assertIsNone(edges)
            self.assertFalse(hit)
