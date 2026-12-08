import unittest

from shapely.geometry import LineString, MultiPolygon, Polygon, box

from plan_copc_acquisition import map_footprints, structure_windows, union_windows, window_points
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

    def test_groups_close_contacts_without_treating_footprint_near_contact_as_covering_it(self):
        def contact(source, start, end):
            kind = "crossing" if start == end else "overlap"
            return {"code": f"structure-{kind}-height-unverified", "startChainage": start, "endChainage": end,
                    "sourceId": "highway", "structureSourceId": source}

        jobs = structure_windows([contact("far", 390, 390), contact("span", 200, 211),
                                  contact("point", 140, 140), contact("outside", 0, 120)], [
            {"sourceId": "nrcan-copc:1", "centrelineWindowsMetres": [[120, 145], [201, 205]]},
            {"sourceId": "nrcan-copc:2", "centrelineWindowsMetres": [[205, 240]]},
        ], 120, 400)
        self.assertEqual([job["intervalMetres"] for job in jobs], [[120, 261], [340, 400]])
        self.assertEqual(jobs[0]["contacts"], [
            {"code": "structure-crossing-height-unverified", "sourceId": "highway", "structureSourceId": "point",
             "contactRangeMetres": [140, 140], "wholeContactRangeIndexed": True},
            {"code": "structure-overlap-height-unverified", "sourceId": "highway", "structureSourceId": "span",
             "contactRangeMetres": [200, 211], "wholeContactRangeIndexed": False},
        ])
        self.assertEqual(jobs[0]["unindexedWindowsMetres"], [[145, 201], [240, 261]])
        self.assertEqual(jobs[1]["footprints"], [])
        self.assertEqual(jobs[1]["unindexedWindowsMetres"], [[340, 400]])

    def test_preserves_contact_extent_outside_the_plan_window(self):
        contacts = [
            {"code": "structure-overlap-height-unverified", "sourceId": "highway", "structureSourceId": "span",
             "startChainage": 10, "endChainage": 60},
            {"code": "structure-crossing-height-unverified", "sourceId": "highway", "structureSourceId": "end",
             "startChainage": 65, "endChainage": 65},
        ]
        job, = structure_windows(contacts, [{"sourceId": "nrcan-copc:1", "centrelineWindowsMetres": [[55, 65]]}],
                                 55, 65)
        self.assertEqual(job["intervalMetres"], [55, 65])
        self.assertEqual(job["unindexedWindowsMetres"], [])
        self.assertEqual([row["contactRangeMetres"] for row in job["contacts"]], [[10, 60], [65, 65]])
        self.assertEqual([row["wholeContactRangeIndexed"] for row in job["contacts"]], [False, True])


if __name__ == '__main__':
    unittest.main()
