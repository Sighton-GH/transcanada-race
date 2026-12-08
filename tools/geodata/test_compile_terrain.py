"""Synthetic grid fixtures: these tests do not certify any production terrain."""

import unittest

import numpy as np
from pyproj import Transformer

from build_horseshoe import local_frame
from compile_terrain import BLOCK, PATCH, patch_pixels, terrain_input, terrain_plan


class TerrainInputs(unittest.TestCase):
    def test_each_patch_uses_the_same_native_edge_even_at_four_blocks(self):
        def read_block(r, c):
            row, col = np.ogrid[r * BLOCK:(r + 1) * BLOCK, c * BLOCK:(c + 1) * BLOCK]
            return (row * 2000 + col).astype("<f4")

        northwest = patch_pixels(7, 7, read_block)
        northeast = patch_pixels(7, 8, read_block)
        southwest = patch_pixels(8, 7, read_block)
        self.assertEqual(northwest[0, 0], 448 * 2000 + 448)
        self.assertEqual(northwest[-1, -1], 512 * 2000 + 512)
        np.testing.assert_array_equal(northwest[:, -1], northeast[:, 0])
        np.testing.assert_array_equal(northwest[-1, :], southwest[0, :])

    def test_native_rows_are_flipped_to_north_up_and_keep_terrain_only(self):
        transformer = Transformer.from_crs(3979, 4979, always_xy=True)

        class IdentityDatumFixture:
            @staticmethod
            def convert(lon, lat, height):
                shape = np.broadcast_arrays(lon, lat, height)[0].shape
                return lon, lat, np.broadcast_to(height, shape)

        pixels = np.broadcast_to(np.arange(PATCH + 1, dtype="<f4")[:, None], (PATCH + 1, PATCH + 1)).copy()
        source = {"sourceNoData": -32767, "sourceBandScaleApplied": 2, "sourceBandOffsetApplied": 3}
        x0, y0 = -1000000, 1250000
        terrain, uv = terrain_input(0, 0, x0, y0, pixels, source, transformer, IdentityDatumFixture())
        self.assertEqual(uv, [x0, y0 - 1920])
        self.assertEqual(terrain["origin"]["height"], 67)
        first = local_frame(terrain["origin"])(*transformer.transform(*uv), 131)
        np.testing.assert_allclose(terrain["positions"][:3], first, atol=1e-8, rtol=0)
        self.assertGreater(terrain["positions"][-1], terrain["positions"][2])
        pixels[1, 1] = -32767
        with self.assertRaisesRegex(ValueError, "Missing native ground pixels"):
            terrain_input(0, 0, x0, y0, pixels, source, transformer, IdentityDatumFixture())

    def test_plan_uses_the_calgary_branch_and_rejects_a_mismatched_seam(self):
        crs = "EPSG:4617"
        route = {"coordinateReferenceSystem": crs, "points": [[-123.3, 49.37, 0], [-123.29, 49.37, 720],
                                                              [-63.13, 46.23, 5700000]]}
        approach = {"sourceCRS": crs, "productionReady": False,
                    "points": [route["points"][1], [-123.29, 49.38, 1840]]}
        release = {"productionReady": False, "highwayEndChainageMetres": 720, "sourceLengthMetres": 1840,
                   "candidateContentSha256": "synthetic", "approach": {"sha256": "synthetic"}}
        source = {"sourceRasterWidth": 185220, "sourceRasterHeight": 166668,
                  "sourceAffineTransform": [30, 0, -2500020, 0, -30, 4000020], "nativeResolutionMetres": 30,
                  "sourceCRS": "EPSG:3979", "verticalDatum": "CGVD2013 orthometric metres",
                  "sourceUrl": "https://example.invalid", "sourceETag": '"synthetic"', "license": "Synthetic fixture"}
        plan = terrain_plan(route, approach, release, source)
        self.assertTrue(0 < len(plan["patches"]) < 10)
        self.assertEqual(plan["blocks"], [{"row": 228, "column": 33}])
        with self.assertRaisesRegex(ValueError, "Unbound Calgary branch"):
            terrain_plan(route, {**approach, "points": [[-123.28, 49.37, 720], approach["points"][1]]}, release, source)
