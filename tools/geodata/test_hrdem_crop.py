import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

from acquire_hrdem_ground_crop import AFFINE, PRODUCTS, read_crop
from compare_calgary_centreline import band_samples, bilinear, read_metro_window
from package_refined_overlays import encode, sha
import sample_metro_vancouver_road_window as metro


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

    def test_lateral_bands_use_the_left_normal_and_keep_native_classes_separate(self):
        returns = np.array([[2., -.5, 10., 2, 1, 1], [2., .5, 40., 1, 1, 1],
                            [2., .5, 70., 2, 1, 2], [4., .5, 80., 2, 1, 1]])
        edges, stations, axis, nodes, centre = (
            np.array([0., 4.]), np.array([2.]), np.array([0., 4.]),
            np.array([[0., 0.], [4., 0.]]), np.array([[2., 0.]]))
        arrays = np.zeros((2, 2))
        args = (2., edges, stations, axis, nodes, centre, arrays, arrays, [0, 0, 2, 2])
        with patch('compare_calgary_centreline.sample_rasters',
                   side_effect=lambda _g, _v, _bounds, e, n: (n, e + n)):
            result = band_samples(returns, [0., 1.], *args)
        centre_row, left_row = [band['samples'][0] for band in result['bands']]
        self.assertEqual(centre_row['groundClass'], {'count': 1, 'p10MedianP90M': [10., 10., 10.]})
        self.assertEqual(left_row['unclassified'], {'count': 1, 'p10MedianP90M': [40., 40., 40.]})
        self.assertEqual(left_row['groundClass'], {'count': 0, 'p10MedianP90M': None})
        self.assertEqual((left_row['dtmM'], left_row['dsmM']), (1., 3.))
        for offsets in ([0., .9], [1.6]):
            with self.subTest(offsets=offsets), self.assertRaisesRegex(ValueError, 'non-overlapping 1 m bands'):
                band_samples(returns, offsets, *args)

    def test_metro_window_must_cover_comparison_and_keep_native_datum(self):
        route = 'a' * 64
        source = dict(sourceId='metrovancouver-2022-lidar:4890005464500',
                      horizontalCRS='EPSG:3157', heightDatum=metro.HEIGHT_DATUM)
        manifest = dict(schemaVersion=1, kind=metro.WINDOW_KIND, candidateContentSha256=route,
                        endExclusive=True, productionReady=False, roadSurfaceVerified=False,
                        fields=metro.NATIVE_FIELDS, archiveUrl=metro.ARCHIVE_URL, archiveETag=metro.ETAG,
                        archiveBytes=metro.SIZE, metadataSha256=metro.METADATA_SHA256,
                        halfWidthMetres=18, intervalMetres=[100, 200], sources=[source])
        with TemporaryDirectory() as temp, patch('compare_calgary_centreline.read_returns') as payload:
            directory = Path(temp)
            raw = encode(manifest)
            (directory / 'manifest.json').write_bytes(raw)
            with self.assertRaisesRegex(ValueError, 'covering, pinned Metro Vancouver'):
                read_metro_window(directory, sha(raw), route, 99, 180)
            payload.assert_not_called()
            self.assertEqual(read_metro_window(directory, sha(raw), route, 120, 180), (payload.return_value, source))
            payload.reset_mock()
            source['heightDatum'] = 'CGVD2013 orthometric metres'
            raw = encode(manifest)
            (directory / 'manifest.json').write_bytes(raw)
            with self.assertRaisesRegex(ValueError, 'Unexpected Metro Vancouver LiDAR source or datum'):
                read_metro_window(directory, sha(raw), route, 120, 180)
            payload.assert_not_called()
