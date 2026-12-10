import unittest

import numpy as np

from hope_cut_profile import anchor_diagnostic, centre_profile, contiguous_gaps, ground_coverage, local_plane


def layer(station, height):
    along, lateral = np.meshgrid(np.linspace(station - 1.9, station + 1.9, 12),
                                  np.linspace(-2.4, 2.4, 25))
    return np.column_stack((along.ravel(), lateral.ravel(),
                            (height - .04 * (along - station) + .02 * lateral).ravel()))


class ExposedProfileTests(unittest.TestCase):
    def test_local_plane_keeps_grade_orientation_and_rejects_an_unresolved_layer(self):
        clean = layer(10., 80.)
        with_outlier = np.vstack((clean, [10.1, .1, 88.]))
        result = local_plane(with_outlier, 10.)
        np.testing.assert_allclose(result, [80., -.04, .02, 0.], atol=1e-10)
        self.assertIsNone(local_plane(np.vstack((clean, clean + [0, 0, 2])), 10.))

    def test_two_cloud_profile_proves_agreement_before_using_overlap(self):
        cloud = np.vstack((layer(102., 130.), layer(106., 129.84)))
        cloud = cloud[np.argsort(cloud[:, 0], kind="stable")]
        fit = centre_profile([cloud, cloud.copy()], 100., 108.)
        self.assertEqual([p["chainageMetres"] for p in fit], [102., 106.])
        self.assertAlmostEqual(fit[-1]["estimatedCentreCGVD2013Metres"], 129.84)
        with self.assertRaisesRegex(ValueError, "LiDAR clouds disagree"):
            centre_profile([cloud, cloud + [0, 0, .21]], 100., 108.)
        with self.assertRaisesRegex(ValueError, "Missing road-aligned ground returns"):
            centre_profile([cloud[cloud[:, 0] < 104]], 100., 108.)

    def test_lateral_map_tracks_empty_sparse_and_layered_cells_without_infill(self):
        observed = [[.2, -.5, z] for z in [5.1, 5., 4.9, 5.]]
        layered = [[1.2, .5, z] for z in [5., 5.1, 6.9, 7.]]
        sparse = [[1.3, -.5, 6.]]
        bounds = [[2., -.5, 99.], [1.3, 1., 99.], [-.1, -.5, 99.]]
        cells = ground_coverage([np.array([*observed, *layered, *sparse, *bounds])], 0., 2., -1., 1.)
        self.assertEqual([cell[-1] for cell in cells], ["observed", "missing", "sparse", "layered"])
        self.assertEqual([cell[0] for cell in cells], [4, 0, 1, 4])
        self.assertEqual(cells[0][1], 5.)
        self.assertEqual(cells[1][1:3], (None, None))

    def test_reported_cap_difference_is_preserved_instead_of_forcing_old_grade(self):
        profile = [dict(chainageMetres=2., estimatedCentreCGVD2013Metres=99.8),
                   dict(chainageMetres=6., estimatedCentreCGVD2013Metres=99.4)]
        baseline = [[0., 0., 0., 0., 98.], [0., 0., 8., 0., 97.6]]
        west = anchor_diagnostic(profile, baseline, 0., 0., 8.)
        self.assertAlmostEqual(west["estimatedCGVD2013Metres"], 100.)
        self.assertAlmostEqual(west["heightDifferenceFromEarlierMetres"], 2.)
        self.assertAlmostEqual(west["estimatedGrade"], -.1)
        self.assertAlmostEqual(west["earlierGrade"], -.05)
        with self.assertRaisesRegex(ValueError, "outside observed support"):
            anchor_diagnostic(profile, baseline, -1., 0., 8.)

    def test_adjacent_gap_cells_keep_lateral_bands_and_absence_classes(self):
        gaps = contiguous_gaps([[104., -5, -4, "missing"], [100., -5, -4, "missing"],
                                [101., -5, -4, "missing"], [100., -4, -3, "missing"],
                                [102., -5, -4, "sparse"]])
        self.assertEqual(gaps, [
            dict(chainageIntervalMetres=[100., 102.], lateralIntervalMetres=[-5, -4], state="missing"),
            dict(chainageIntervalMetres=[104., 105.], lateralIntervalMetres=[-5, -4], state="missing"),
            dict(chainageIntervalMetres=[102., 103.], lateralIntervalMetres=[-5, -4], state="sparse"),
            dict(chainageIntervalMetres=[100., 101.], lateralIntervalMetres=[-4, -3], state="missing"),
        ])
