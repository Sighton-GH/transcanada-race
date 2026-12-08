import unittest
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
from pyproj import CRS
from pyproj.crs import CompoundCRS

from http_ranges import RangeArchive
from sample_copc_road_window import COPC_HOST, CopcRangeArchive, query_bounds, remote_identity, scan_remote, source_reference


CANONICAL_URL = f'https://{COPC_HOST}/pointclouds_nuagespoints/BC/project/upper.copc.laz'
CANONICAL_ETAG = f'"{"a" * 32}-15"'
CANONICAL_SIZE = str(80 * 1024**2)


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

    def test_accepts_only_canonical_remote_identity(self):
        for size, expected in ((CANONICAL_SIZE, 80 * 1024**2), (str(100 * 1024), 100 * 1024)):
            self.assertEqual(remote_identity(CANONICAL_URL, CANONICAL_ETAG, size), expected)

    def test_rejects_noncanonical_remote_identity_before_transport(self):
        cases = [
            ('query', CANONICAL_URL + '?x=1', CANONICAL_ETAG, CANONICAL_SIZE),
            ('alternate host', CANONICAL_URL.replace(COPC_HOST, 'example.com'), CANONICAL_ETAG, CANONICAL_SIZE),
            ('missing project path', CANONICAL_URL.replace('/BC/project/upper.copc.laz', '/upper.copc.laz'),
             CANONICAL_ETAG, CANONICAL_SIZE),
            ('weak etag', CANONICAL_URL, 'W/' + CANONICAL_ETAG, CANONICAL_SIZE),
            ('too small for a range probe', CANONICAL_URL, CANONICAL_ETAG, '8'),
        ]
        for name, url, etag, size in cases:
            with self.subTest(name), patch('sample_copc_road_window.CopcRangeArchive') as transport:
                with self.assertRaises(ValueError):
                    scan_remote(url, etag, size, Path('unused'), None, 0, 1, 6)
                transport.assert_not_called()


    def test_small_remote_archive_cap_is_one_below_the_object_size(self):
        with patch.object(RangeArchive, '__init__', return_value=None) as constructor:
            CopcRangeArchive(CANONICAL_URL, CANONICAL_ETAG, 100, Path('unused'))
        constructor.assert_called_once()
        self.assertEqual(constructor.call_args.kwargs['budget_bytes'], 99)

    def test_range_pin_mismatch_precedes_cache_creation(self):
        total = 80 * 1024**2

        def opener(request, timeout):
            stream = BytesIO(b'12345678')
            stream.status = 206
            stream.headers = {'Content-Range': f'bytes 0-7/{total}', 'ETag': CANONICAL_ETAG}
            return stream

        cases = [
            ('mismatched expected tag', f'"{"b" * 32}-15"', total),
            ('correct tag with mismatched length', CANONICAL_ETAG, total + 1),
        ]
        for name, expected_etag, expected_size in cases:
            with self.subTest(name), TemporaryDirectory() as directory:
                cache = Path(directory)
                with self.assertRaisesRegex(ValueError, 'pinned'):
                    RangeArchive(CANONICAL_URL, cache, opener=opener,
                                 expected_etag=expected_etag, expected_size=expected_size)
                self.assertEqual(list(cache.iterdir()), [])


if __name__ == '__main__':
    unittest.main()
