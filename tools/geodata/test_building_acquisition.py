"""Synthetic acquisition tests; no geographic completeness certification."""
import io
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from urllib.error import HTTPError

from shapely.geometry import Polygon, MultiPolygon, box
from shapely import to_wkb, from_wkb

from acquire_town_buildings import bbox_intersects, select_whole_footprints
from http_ranges import RangeArchive


class Response(io.BytesIO):
    def __init__(self, data, start, end, total, etag='"fixture-v1"', status=206):
        super().__init__(data)
        self.status = status
        self.headers = {'Content-Range': f'bytes {start}-{end}/{total}', 'ETag': etag}


class Endpoint:
    payload = b'PAR1' + bytes(range(60))
    def __init__(self): self.calls = 0; self.mode = 'valid'
    def __call__(self, request, timeout):
        self.calls += 1
        match = re.fullmatch(r'bytes=(\d+)-(\d+)', request.get_header('Range'))
        start, end = map(int, match.groups())
        data = self.payload[start:end + 1]
        response = Response(data, start, end, len(self.payload))
        if self.mode == 'whole': response.status = 200
        if self.mode == 'range': response.headers['Content-Range'] = 'bytes 1-8/64'
        if self.mode == 'version': response.headers['ETag'] = '"fixture-v2"'
        if self.mode == 'weak': response.headers['ETag'] = 'W/"fixture-v1"'
        if self.mode == 'encoded': response.headers['Content-Encoding'] = 'gzip'
        if self.mode == 'truncated': response = Response(data[:-1], start, end, len(self.payload))
        if self.mode == 'oversized': response = Response(data + b'x', start, end, len(self.payload))
        return response


class RangeTests(unittest.TestCase):
    def test_partial_read_preserves_exact_bytes_and_checked_cache(self):
        with TemporaryDirectory() as directory:
            endpoint = Endpoint(); archive = RangeArchive('https://example.test/public.parquet', Path(directory), opener=endpoint)
            archive.acquire(16, 20); archive.seek(20)
            self.assertEqual(archive.read(5), endpoint.payload[20:25])
            self.assertEqual(endpoint.calls, 2)
            archive.seek(-4, io.SEEK_END); self.assertEqual(archive.read(), endpoint.payload[-4:])
            self.assertEqual(archive.acquired_bytes, 32)
            archive.close()
            with self.assertRaisesRegex(ValueError, 'closed'): archive.read(1)

    def test_rejects_whole_responses_wrong_ranges_changed_versions_and_damage(self):
        for mode in ('whole', 'range', 'version', 'weak', 'encoded', 'truncated', 'oversized'):
            with self.subTest(mode=mode), TemporaryDirectory() as directory:
                endpoint = Endpoint(); archive = RangeArchive('https://example.test/public.parquet', Path(directory), opener=endpoint)
                endpoint.mode = mode
                with self.assertRaises(ValueError): archive.acquire(8, 8)
                self.assertEqual(archive.acquired_bytes, 8)

    def test_budget_and_seek_are_checked_before_an_extra_request(self):
        with TemporaryDirectory() as directory:
            endpoint = Endpoint(); archive = RangeArchive('https://example.test/public.parquet', Path(directory), budget_bytes=12, opener=endpoint)
            for start, size in ((8, 8), (-1, 3), (63, 2)):
                with self.assertRaises(ValueError): archive.acquire(start, size)
            with self.assertRaises(ValueError): archive.seek(65)
            self.assertEqual(endpoint.calls, 1)

    def test_corrupt_cached_bytes_are_not_trusted(self):
        with TemporaryDirectory() as directory:
            archive = RangeArchive('https://example.test/public.parquet', Path(directory), opener=Endpoint())
            archive.acquire(16, 16)
            next(archive.cache.glob('000000000016-*.bin')).write_bytes(b'corrupt')
            with self.assertRaisesRegex(ValueError, 'integrity'): archive.acquire(16, 8)

    def test_cache_metadata_cannot_redirect_reads_outside_its_archive(self):
        with TemporaryDirectory() as directory:
            archive = RangeArchive('https://example.test/public.parquet', Path(directory), opener=Endpoint())
            path = archive.cache / 'index.json'; data = json.loads(path.read_text()); data['blocks'][0]['path'] = '../../outside'
            path.write_text(json.dumps(data))
            with self.assertRaisesRegex(ValueError, 'cache record'):
                RangeArchive('https://example.test/public.parquet', Path(directory), opener=Endpoint())

    def test_only_transient_http_failures_retry_with_the_same_exact_range(self):
        with TemporaryDirectory() as directory:
            endpoint = Endpoint(); calls = []; sleeps = []
            def transient(request, timeout):
                calls.append(request.get_header('Range'))
                if len(calls) == 1:
                    raise HTTPError(request.full_url, 503, 'Temporary fixture failure', {'Retry-After': '2'}, None)
                return endpoint(request, timeout)
            archive = RangeArchive('https://example.test/public.parquet', Path(directory), opener=transient, sleeper=sleeps.append)
            self.assertEqual(calls, ['bytes=0-7', 'bytes=0-7']); self.assertEqual(sleeps, [2])
            self.assertEqual(archive.transient_failures[0]['status'], 503)
            def denied(request, timeout): raise HTTPError(request.full_url, 403, 'Denied', {}, None)
            archive.opener = denied
            with self.assertRaises(HTTPError): archive.acquire(8, 8)
            self.assertEqual(sleeps, [2])


class WholeMunicipalityTests(unittest.TestCase):
    def row(self, identifier, geometry): return {'feature_id': identifier, 'geometry': to_wkb(geometry)}

    def test_preserves_cross_boundary_and_disconnected_parts_without_radius_clipping(self):
        boundary = box(0, 0, 1, 1)
        crossing = box(-.2, .2, .2, .4)
        islands = MultiPolygon([box(.7, .7, .8, .8), box(3, 3, 4, 4)])
        rows = [self.row('crossing', crossing), self.row('islands', islands), self.row('outside', box(2, 2, 3, 3))]
        selected, repaired, invalid = select_whole_footprints(rows, boundary)
        self.assertEqual([row['feature_id'] for row in selected], ['crossing', 'islands'])
        self.assertEqual(selected[0]['geometry'], rows[0]['geometry'])
        self.assertEqual(from_wkb(selected[1]['geometry']).bounds, islands.bounds)
        self.assertEqual((repaired, invalid), ([], []))

    def test_holes_are_respected_and_invalid_predicate_repairs_do_not_rewrite_geometry(self):
        boundary = Polygon([(0, 0), (4, 0), (4, 4), (0, 4)], [[(1, 1), (3, 1), (3, 3), (1, 3)]])
        bowtie = Polygon([(.1, .1), (.8, .8), (.1, .8), (.8, .1), (.1, .1)])
        source = self.row('invalid', bowtie)
        selected, repaired, invalid = select_whole_footprints([self.row('hole', box(1.2, 1.2, 1.8, 1.8)), source], boundary)
        self.assertEqual(selected, [source]); self.assertEqual(repaired, ['invalid']); self.assertEqual(invalid, [])

    def test_float_lookup_uncertainty_cannot_silently_omit_a_candidate(self):
        target = (0, 0, 1, 1)
        self.assertTrue(bbox_intersects((1.00001, 0, 1.1, .2), target, .0001))
        self.assertFalse(bbox_intersects((1.01, 0, 1.1, .2), target, .0001))
        self.assertTrue(bbox_intersects((float('nan'), 0, 2, 1), target))
        self.assertTrue(bbox_intersects((None, 0, 2, 1), target))


if __name__ == '__main__': unittest.main(verbosity=2)
