import unittest

from shapely.geometry import LineString, MultiPolygon, Polygon, box

from plan_copc_acquisition import map_footprints, union_windows, window_points
from route_inputs import GEO


class CopcAcquisitionPlanTests(unittest.TestCase):
    def test_maps_overlaps_to_authoritative_chainage_without_counting_a_point_touch(self):
        legs = [LineString(((0, 0), (10, 0))), LineString(((10, 0), (20, 0)))]
        axis = [100, 110, 150]
        def entry(key, geometry):
            return key, 'BC', 'synthetic-fixture', str(key), (
                f'https://canelevation-lidar-point-clouds.s3.ca-central-1.amazonaws.com/'
                f'pointclouds_nuagespoints/BC/fixture/{key}.copc.laz'), geometry
        sources, invalid = map_footprints(legs, axis, [
            entry(1, MultiPolygon([box(4, -1, 12, 1), box(15, -1, 16, 1)])),
            entry(2, MultiPolygon([box(10, -1, 17, 1)])),
            entry(3, MultiPolygon([box(20, 0, 21, 1)])),
            entry(4, MultiPolygon([Polygon([(8, -1), (9, 1), (8, 1), (9, -1), (8, -1)])])),
        ])
        self.assertEqual([(s['sourceId'], s['centrelineWindowsMetres']) for s in sources],
                         [('nrcan-copc:1', [[104, 118], [130, 134]]), ('nrcan-copc:2', [[110, 138]])])
        self.assertEqual(union_windows(span for s in sources for span in s['centrelineWindowsMetres']), [[104, 138]])
        self.assertEqual([row['sourceId'] for row in invalid], ['nrcan-copc:4'])

    def test_clips_subwindow_without_relocating_a_chainage_boundary(self):
        a, b, c = [-123.2, 49.34], [-123.199, 49.34], [-123.199, 49.341]
        points = [[*a, 0], [*b, 100], [*c, 200]]
        start, middle, end = window_points(points, 50, 150)
        self.assertEqual([start[2], middle[2], end[2]], [50, 100, 150])
        self.assertEqual(middle, points[1])
        self.assertAlmostEqual(GEO.inv(*a, *start[:2])[2], GEO.inv(*a, *b)[2] / 2, places=5)
        self.assertAlmostEqual(GEO.inv(*b, *end[:2])[2], GEO.inv(*b, *c)[2] / 2, places=5)


if __name__ == '__main__':
    unittest.main()
