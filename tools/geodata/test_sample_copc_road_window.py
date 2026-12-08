import unittest

import numpy as np
from pyproj import CRS
from pyproj.crs import CompoundCRS

from sample_copc_road_window import query_bounds, source_reference


class CopcRoadWindowTests(unittest.TestCase):
    def test_preserves_the_bend_and_clips_the_bounds_to_the_cloud(self):
        axis = np.array([0, 10, 20])
        nodes = np.array([[0, 0], [10, 9], [20, 0]])
        low, high = query_bounds(axis, nodes, 4, 16, 2, [3, 0, -50], [12, 9, 200])
        np.testing.assert_allclose(low, [3, 1.6])
        np.testing.assert_array_equal(high, [12, 9])
        self.assertIsNone(query_bounds(axis, nodes, 4, 16, 2, [99, 99, 0], [104, 104, 200]))

    def test_distinguishes_attested_and_unknown_vertical_crs(self):
        xy = CRS.from_epsg(2955)
        known = CompoundCRS("Projected + CGVD2013", [xy, CRS.from_epsg(6647)])
        unidentified = CRS.from_wkt('VERT_CS["Unknown",VERT_DATUM["Unknown",2005],UNIT["metre",1],AXIS["Up",UP]]')
        unknown = CompoundCRS("Projected + unknown", [xy, unidentified])
        epsg, reference = source_reference(known)
        self.assertEqual(epsg, 2955)
        self.assertEqual(reference["verticalCRS"], "EPSG:6647")
        self.assertEqual(reference["heightDatum"], "CGVD2013 orthometric metres")
        for crs in (xy, unknown):
            _, reference = source_reference(crs)
            self.assertIsNone(reference["verticalCRS"])
            self.assertEqual(reference["heightDatum"], "Unverified; raw native Z only")

    def test_rejects_degrees_or_uncorroborated_horizontal_frames(self):
        for crs in (CRS.from_epsg(4617), CRS.from_epsg(32610)):
            with self.assertRaisesRegex(ValueError, "Unsupported COPC horizontal CRS"):
                source_reference(crs)
