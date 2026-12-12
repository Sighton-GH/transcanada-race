"""G02/G03/G06 checks for terrain interpolation and input integrity."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

from build_horseshoe import local_frame
from compile_terrain import PATCH
import hope_preview_terrain as terrain


class HopePreviewTerrainTests(unittest.TestCase):
    def test_inverse_frame_preserves_relief_and_corrects_row_direction(self):
        # Synthetic east/up/north mesh with distinct gradients in each direction.
        origin = {"lon": -123., "lat": 49., "height": 122.5}
        rows, cols = np.indices((PATCH + 1, PATCH + 1))
        h = 140 + rows * .2 + cols * .05
        positions = local_frame(origin)(-123 + cols.ravel() * .0004,
                                        49 + rows.ravel() * .0003, h.ravel()).T
        mesh = dict(kind="terrain", positions=positions.ravel().tolist())
        actual = terrain._heights_from_patch(dict(origin=origin, surface=mesh))
        np.testing.assert_allclose(actual, h[::-1], rtol=0, atol=1e-6)
        mesh["positions"].pop()
        with self.assertRaisesRegex(ValueError, "vertices"):
            terrain._heights_from_patch(dict(origin=origin, surface=mesh))

    def test_interleaved_patch_seams_and_fractional_cells_keep_the_input_shape(self):
        def grid(build, row, col):
            r, c = np.indices((PATCH + 1, PATCH + 1))
            return (r + row * PATCH) * (c + col * PATCH)

        y = np.array([[64.1, 63.95, 4.125], [64., 63.5, 0.]])
        x = np.array([[63.99, 64.01, 64.], [64., 63.5, 0.]])
        with patch.object(terrain, "_grid", side_effect=grid) as fetch, \
             patch.object(terrain, "_inputs", return_value=({}, (0, 0), {})), \
             patch.object(terrain, "TO_GRID") as projection:
            projection.transform.return_value = x.ravel() * 30, -y.ravel() * 30
            result = terrain.terrain_heights(Path("test"), x, y)
        self.assertEqual(fetch.call_count, 4)
        np.testing.assert_allclose(result, x * y, rtol=0, atol=1e-10)

    def test_invalid_coordinates_or_missing_coverage_cannot_supply_ground(self):
        for x, y in (([0], [0, 0]), ([], []), ([0], [91]), ([np.nan], [0])):
            with self.assertRaisesRegex(ValueError, "coordinates"):
                terrain.terrain_heights(Path("test"), x, y)
        with patch.object(terrain, "_inputs", return_value=({}, (0, 0), {})):
            with self.assertRaisesRegex(ValueError, "Outside pinned"):
                terrain.terrain_heights(Path("test"), [-122., -123.], [49., 49.])

    def test_changed_terrain_manifest_fails_before_sampling(self):
        with TemporaryDirectory() as directory:
            build = Path(directory)
            terrain_dir = build / "first-release/terrain"
            terrain_dir.mkdir(parents=True)
            (terrain_dir / "manifest.json").write_text("{}")
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                terrain.terrain_heights(build, [-123.], [49.])


if __name__ == "__main__":
    unittest.main()
