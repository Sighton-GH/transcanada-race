import unittest

import numpy as np

from compile_hope_measured_extension import TAPER_METRES, taper_edges


class MeasuredExtensionTests(unittest.TestCase):
    def test_taper_preserves_retained_cap_and_tangent_and_reaches_the_measured_strip(self):
        axis = np.array([100., 100.00001, 108., 124., 128.])
        after = axis - axis[0]
        strip = np.array([[[-2., 1.2 + .02 * s, s], [2., .8 + .02 * s, s]] for s in after])
        cap = np.array([[-2., 1., 0.], [2., 1., 0.]])
        derivative = np.array([[0., .03, 1.], [0., .03, 1.]])
        shaped = taper_edges(axis, strip, cap, derivative)
        np.testing.assert_array_equal(shaped[0], cap)
        np.testing.assert_allclose((shaped[1] - shaped[0]) / (axis[1] - axis[0]), derivative, atol=1e-7)
        np.testing.assert_array_equal(shaped[after >= TAPER_METRES], strip[after >= TAPER_METRES])

    def test_taper_rejects_a_different_horizontal_cap(self):
        stations = np.array([10., 20., 30., 40.])
        strip = np.array([[[-2., 0., s], [2., 0., s]] for s in stations])
        with self.assertRaisesRegex(ValueError, "differs too far"):
            taper_edges(stations, strip, strip[0] + [.005, 0., 0.], np.array([[0, 0, 1.], [0, 0, 1.]]))
