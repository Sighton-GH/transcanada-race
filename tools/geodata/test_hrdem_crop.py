import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from acquire_hrdem_ground_crop import AFFINE, PRODUCTS, read_crop
from compare_calgary_centreline import bilinear
from package_refined_overlays import encode, sha


class HrdemCropTests(unittest.TestCase):
    def test_visible_surface_cannot_be_read_as_bare_earth(self):
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            url, etag, kind, name = PRODUCTS['dsm']
            pixels = np.array([[10., 12.], [16., 18.]], dtype='<f4')
            stream = io.BytesIO()
            np.save(stream, pixels, allow_pickle=False)
            raw = stream.getvalue()
            manifest = encode(dict(schemaVersion=1, kind=kind, productionReady=False,
                                   sourceUrl=url, sourceETag=etag, sourceCRS='EPSG:3979', sourceAffineTransform=AFFINE,
                                   verticalDatum='CGVD2013 orthometric metres', sourceWindow=[10, 20, 12, 22],
                                   path=name, bytes=len(raw), sha256=sha(raw), pixelArraySha256=sha(pixels.tobytes())))
            (folder / 'manifest.json').write_bytes(manifest)
            (folder / name).write_bytes(raw)
            _, heights = read_crop(folder, sha(manifest), product='dsm')
            np.testing.assert_allclose(bilinear(heights, np.array([.25]), np.array([.5])), [13.5])
            with self.assertRaisesRegex(ValueError, 'Mismatched 1 m DTM crop'):
                read_crop(folder, sha(manifest))
            with self.assertRaisesRegex(ValueError, 'all four surrounding pixels'):
                bilinear(heights, np.array([1.]), np.array([.5]))
            (folder / name).write_bytes(raw[:-1] + bytes([raw[-1] ^ 1]))
            with self.assertRaisesRegex(ValueError, 'Changed 1 m crop'):
                read_crop(folder, sha(manifest), product='dsm')
