"""G02/G03/G06/G22 development reconstruction checks."""
import unittest
from unittest.mock import patch

import numpy as np

from build_horseshoe import local_frame
from compile_hope_preview import aligned_ground, route_input, strips, vertical_curves


class HopeDriveTests(unittest.TestCase):
    def test_vertical_curve_reduces_a_sharp_crest_without_moving_endpoints(self):
        rows = [dict(chainage=s, height=6 - abs(s - 50) * .12) for s in range(0, 101, 5)]
        adjusted, info = vertical_curves(rows)
        self.assertEqual(adjusted[0], rows[0])
        self.assertEqual(adjusted[-1], rows[-1])
        self.assertLess(info['maximumHeightAdjustmentMetres'], 2)
        self.assertLess(info['maximumGradeChange'], .035)
        self.assertGreater(info['maximumHeightAdjustmentMetres'], 0)

    def test_terrain_lookup_intersects_vertical_in_the_opening_frame(self):
        origin = dict(lon=-123.27204873213584, lat=49.37332865898518, height=-5.721105338074267)
        lon, lat = np.array([-123.27, -121.44609833]), np.array([49.3733, 49.380849])
        x, y, z = local_frame(origin)(lon, lat, [10., 10.])
        with patch('compile_hope_preview.terrain_heights', return_value=np.array([10., 10.])) as query:
            np.testing.assert_allclose(aligned_ground(None, origin, x, z), y, atol=.001, rtol=0)
            np.testing.assert_allclose(query.call_args.args[1], lon, atol=1e-8, rtol=0)
            np.testing.assert_allclose(query.call_args.args[2], lat, atol=1e-8, rtol=0)

    def test_compiled_strips_cover_every_checkpoint_and_keep_signed_approach(self):
        route, reference, report, _, curves = route_input()
        stations, road, shoulder = strips(route)
        self.assertTrue(set(report['checkpointMetres']).issubset(stations))
        self.assertEqual(stations[0], -16)
        self.assertEqual(stations[-1], report['scoringLine']['chainageMetres'] + 90)
        self.assertTrue(np.all((np.diff(stations) > 0) & (np.diff(stations) <= 12)))
        self.assertLess(curves['maximumGradeChange'], .035)
        self.assertNotIn('chapterFinish', route)
        self.assertFalse(reference['productionReady'])
        np.testing.assert_allclose(road[:, :, 1] - shoulder[:, :, 1], .08)
        self.assertLess(np.max(np.abs(np.diff(road[:, 0, 1]) / np.diff(stations))), .15)
