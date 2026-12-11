import unittest
from unittest.mock import patch

import numpy as np

from hope_measured_road import checked_upper_returns, ground_cells, guarded_upper_cells, nominate_levels, separated_measurements, support_runs


class HopeMeasuredRoadTests(unittest.TestCase):
    def test_reuses_a_checksum_bound_lidar_window_and_clips_to_the_profile_interval(self):
        source = dict(sourceId='lidarbc-point-cloud:160295', cloudSha256='a' * 64, sha256='b' * 64, retainedReturns=5)
        manifest = dict(kind='offline-lidar-road-window', schemaVersion=1, candidateContentSha256='c' * 64,
                        roadSurfaceVerified=False, productionReady=False, intervalMetres=[10., 30.],
                        halfWidthMetres=18., sources=[source])
        evidence = dict(canonicalIntervalMetres=[15., 25.], canonicalRouteSha256='c' * 64,
                        lidarManifestSha256='d' * 64, lidarSources=[source])
        returns = np.array([[14., 0., 50., 1., 1., 1.], [15., 0., 51., 1., 1., 1.], [16., 0., 52., 2., 1., 1.],
                            [17., 0., 53., 1., 1., 2.], [25., 0., 54., 1., 1., 1.]])
        with patch('hope_measured_road.read_checked', return_value=manifest) as checked, \
                patch('hope_measured_road.read_returns', return_value=returns) as decoded:
            np.testing.assert_array_equal(checked_upper_returns('cloud', evidence)[0], [[15., 0., 51.]])
            checked.assert_called_once_with('cloud', 'manifest.json', 'd' * 64)
            decoded.assert_called_once_with('cloud', source, 10., 30., 18.)
            manifest['intervalMetres'] = [16., 30.]
            with self.assertRaisesRegex(ValueError, 'Raw returns do not bind'):
                checked_upper_returns('cloud', evidence)

    def test_road_keeps_canonical_cap_and_original_corner_without_near_duplicate(self):
        stations = [11898., 11914., 11914.00392433037, 11918.]
        profile = [dict(chainageMetres=s) for s in stations]
        preserved, omitted = separated_measurements(profile, [stations[2]], stations[0], stations[-1])
        self.assertEqual([p["chainageMetres"] for p in preserved], [stations[0], stations[2], stations[-1]])
        self.assertEqual(omitted, [11914.])
        preserved, omitted = separated_measurements(profile, [stations[2]], stations[1], stations[-1])
        self.assertEqual(preserved, profile)
        self.assertEqual(omitted, [])

    def test_interpolation_needs_ground_observations_on_both_sides_and_dsm(self):
        medians = np.array([[79.8, 73.], [np.nan, np.nan], [80.2, 80.], [np.nan, np.nan]])
        planned = np.full_like(medians, 80.)
        qualified = np.ones_like(medians, bool)
        want, method = nominate_levels(medians, planned, planned, qualified, np.array([1, 1, 3, 0]), np.array([0, 1, 0, 1]))
        np.testing.assert_equal(want, [80., np.nan, np.nan, 73.])
        np.testing.assert_array_equal(method, [2, 0, 0, 1])
        visible = planned.copy()
        visible[1, 0] += 7
        want, method = nominate_levels(medians, visible, planned, qualified, np.array([1]), np.array([0]))
        self.assertTrue(np.isnan(want[0]))
        self.assertEqual(method[0], 0)

    def test_interpolation_does_not_bridge_conflicting_or_layered_source_cells(self):
        medians = np.array([[80.], [np.nan], [np.nan], [72.], [80.]])
        planned = np.full_like(medians, 80.)
        qualified = np.ones_like(medians, bool)
        qualified[1, 0] = False
        want, method = nominate_levels(medians, planned, planned, qualified, np.array([1, 2]), np.array([0, 0]))
        np.testing.assert_equal(want, [np.nan, np.nan])
        np.testing.assert_array_equal(method, [0, 0])

    def test_lateral_lattice_preserves_unknown_terrain_without_synthesizing_a_median(self):
        doc = {"canonicalIntervalMetres": [12, 13], "cells": [
            {"chainageIntervalMetres": [12, 13], "cells": [
                {"lateralIntervalMetres": [-1, 0], "state": "observed", "lidarMedianCGVD2013Metres": 5.},
                {"lateralIntervalMetres": [0, 1], "state": "layered", "lidarMedianCGVD2013Metres": 5.},
            ]},
        ]}
        first, levels, qualified = ground_cells(doc)
        self.assertEqual(first, -1)
        np.testing.assert_equal(levels, [[5., np.nan]])
        np.testing.assert_equal(qualified, [[True, False]])
        doc["cells"][0]["cells"][0]["lateralIntervalMetres"] = [-2, 0]
        with self.assertRaisesRegex(ValueError, "Invalid lateral observation"):
            ground_cells(doc)

    def test_upper_layer_needs_continuity_dsm_and_inward_classified_ground(self):
        cloud = np.array([[row + .2, -2.1, 80. + z] for row in (101., 102.) for z in np.linspace(-.02, .02, 8)])
        plane = np.full((4, 4), 80.)
        dsm = plane.copy()
        ground = np.full_like(plane, np.nan)
        ground[1:3, 1] = 80.05
        good = np.ones_like(plane, bool)
        widths = np.full(4, 3.)
        s = np.arange(100.5, 104., 1.)

        def classify():
            return guarded_upper_cells([cloud], 100., -2.5, plane, ground, good, dsm, widths, s, plane[:, 0], np.zeros(4))

        values = classify()
        self.assertEqual(set(values), {(1, 0), (2, 0)})
        self.assertAlmostEqual(values[1, 0]["elevationCGVD2013Metres"], 80.)
        self.assertEqual(values[1, 0]["upperLayerReturns"], 8)
        dsm[2, 0] += .6
        self.assertEqual(classify(), {})
        dsm[2, 0] = 80.
        ground[2, 1] = 79.
        self.assertEqual(classify(), {})
        ground[2, 1] = 80.
        ground[2, 0] = 76.
        self.assertEqual(classify(), {})

    def test_support_review_runs_preserve_exact_adjacent_mesh_intervals(self):
        reports = support_runs([12., 14.5, 18., 20., 24.], {(0, 0): .6, (0, 3): .9, (0, 4): .1, (0, 7): .8, (1, 2): 1.5})
        self.assertEqual(reports, {"pavement": [dict(intervalMetres=[12., 18.], maximumGapMetres=.9),
                                               dict(intervalMetres=[20., 24.], maximumGapMetres=.8)],
                                   "verge": [dict(intervalMetres=[14.5, 18.], maximumGapMetres=1.5)]})
