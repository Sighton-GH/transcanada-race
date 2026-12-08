import unittest

import numpy as np

from sample_lidar_road_window import project_returns, source_legs


class LidarRoadWindowTests(unittest.TestCase):
    def test_projection_keeps_source_station_scale_and_half_open_window(self):
        # Canonical station increments deliberately differ from projected chord lengths.
        axis = np.array([10.0, 110.0, 210.0])
        nodes = np.array([[0.0, 0.0], [50.0, 0.0], [50.0, 100.0]])
        points = np.array([[10.0, 2.0], [15.0, -2.0], [48.0, 6.0],
                           [52.0, 5.0], [50.0, 10.0], [9.0, 0.0], [16.0, 2.01]])
        keep, along, across = project_returns(points, axis, nodes, 30, 120, 2)
        np.testing.assert_array_equal(keep, [True, True, True, True, False, False, False])
        np.testing.assert_allclose(along, [30, 40, 116, 115])
        np.testing.assert_allclose(across, [2, -2, 2, -2])

    def test_exact_route_vertices_keep_the_adjacent_legs(self):
        route = {
            "coordinateReferenceSystem": "EPSG:4617",
            "points": [
                [-123.01, 49.0, 0],
                [-123.0, 49.0, 100],
                [-122.999, 49.001, 200],
                [-122.998, 49.002, 300],
            ],
        }
        axis, nodes = source_legs(route, 100, 200)
        np.testing.assert_array_equal(axis, [0, 100, 200, 300])
        self.assertEqual(nodes.shape, (4, 2))
        with self.assertRaisesRegex(ValueError, "outside"):
            source_legs(route, 150, 350)
        with self.assertRaisesRegex(ValueError, "NAD83"):
            source_legs({**route, "coordinateReferenceSystem": "EPSG:4326"}, 100, 200)

    def test_collapsed_source_segment_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "collapsed"):
            project_returns(np.array([[1.0, 1.0]]), np.array([0.0, 1.0]), np.zeros((2, 2)), 0, 1, 2)


if __name__ == "__main__":
    unittest.main()
