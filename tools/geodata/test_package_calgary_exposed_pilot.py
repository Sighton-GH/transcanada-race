import unittest
from unittest.mock import patch

from package_calgary_exposed_pilot import pilot_source_span


class CalgaryPilotSourceTests(unittest.TestCase):
    def test_shared_boundary_is_kept_once_and_both_source_sections_remain(self):
        refs = [dict(startChainage=lo, endChainage=hi) for lo, hi in ((0, 25), (25, 50))]
        tiles = [dict(samples=[[lo], [hi]], sourceSections=[dict(startChainage=lo, endChainage=hi)])
                 for lo, hi in ((0, 25), (25, 50))]
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles):
            sources, merged = pilot_source_span({"tiles": refs}, 12, 30)
        self.assertEqual(sources, refs)
        self.assertEqual(merged["samples"], [[0], [25], [50]])
        self.assertEqual(merged["sourceSections"], [*tiles[0]["sourceSections"], *tiles[1]["sourceSections"]])
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles) as read:
            sources, _ = pilot_source_span({"tiles": refs}, 12, 25)
        self.assertEqual(sources, refs[:1])
        self.assertEqual(read.call_count, 1)
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=[tiles[0], {**tiles[1], "samples": [[26], [50]]}]):
            with self.assertRaisesRegex(ValueError, "disagree at their boundary"):
                pilot_source_span({"tiles": refs}, 12, 30)
        with patch("package_calgary_exposed_pilot.checked_tile", side_effect=tiles):
            with self.assertRaisesRegex(ValueError, "not contiguous"):
                pilot_source_span({"tiles": [refs[0], {**refs[1], "startChainage": 26}]}, 12, 30)
