"""Regression checks for the offline water/pavement risk diagnostic."""
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/water'))
from audit import pavement_risk, road_elevations

class WaterAudit(unittest.TestCase):
    def test_height_file_matches_horizontal_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'test.heights.bin'
            np.array([42.0, 82.0], dtype='<f8').tofile(path)
            np.testing.assert_array_equal(road_elevations(directory, 'test', 2), [42, 82])
            with self.assertRaises(ValueError):
                road_elevations(directory, 'test', 3)
            with path.open('ab') as f:
                f.write(b'\x00')
            with self.assertRaises(ValueError):
                road_elevations(directory, 'test', 2)
            np.array([42.0, np.nan], dtype='<f8').tofile(path)
            with self.assertRaises(ValueError):
                road_elevations(directory, 'test', 2)

    def test_bridge_height_and_distance_are_separate(self):
        pavement = cKDTree([[0, 0], [50, 0]])
        xy = np.array([[2, 0], [52, 0], [90, 0]])
        risk, distance = pavement_risk(pavement, np.array([20., 50.]), xy,
                                       np.array([10., 10., 10.]), np.array([25., 25., 60.]))
        self.assertEqual(risk, 1)
        np.testing.assert_allclose(distance, [2, 2, 40])

if __name__ == '__main__':
    unittest.main()
