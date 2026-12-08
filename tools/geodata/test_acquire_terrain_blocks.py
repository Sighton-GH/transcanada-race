"""Synthetic cache and metadata fixtures; no network or production terrain certification."""

import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from affine import Affine
from rasterio.crs import CRS

import acquire_terrain_blocks as acquire


def fixture_source(digest=None):
    source = {
        "sourceUrl": acquire.SUPPORTED_URL,
        "sourceETag": '"synthetic-strong-etag"',
        "sourceRasterWidth": 1024,
        "sourceRasterHeight": 1024,
        "sourceAffineTransform": [30.0, 0.0, 0.0, 0.0, -30.0, 0.0],
        "sourceCRS": "EPSG:3979",
        "sourceNoData": -32767.0,
        "sourceBandScaleApplied": 1.0,
        "sourceBandOffsetApplied": 0.0,
        "blocks": [],
    }
    if digest is not None:
        source["blocks"] = [{"row": 0, "column": 0, "pixelArraySha256": digest, "pixelBytes": 512 * 512 * 4}]
    return source


def write_block(folder, row=0, column=0, fill=7.25):
    folder.mkdir(parents=True, exist_ok=True)
    array = np.full((512, 512), fill, dtype="<f4")
    digest = acquire.sha(array.tobytes(order="C"))
    with (folder / f"{row}-{column}.npy").open("wb") as stream:
        np.save(stream, array, allow_pickle=False)
    (folder / f"{row}-{column}.sha256").write_text(digest + "\n", encoding="ascii")
    return array, digest


class AcquireTerrainBlocksTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.cache = self.root / "cache"
        self.ledger = self.root / "ledger.json"
        self.plan = self.root / "plan.json"
        self.ledger_patch = mock.patch.object(acquire, "SOURCE_LEDGER", self.ledger)
        self.ledger_patch.start()
        self.addCleanup(self.ledger_patch.stop)

    def write_plan(self, blocks=({"row": 0, "column": 0},), etag='"synthetic-strong-etag"'):
        self.plan.write_text(json.dumps({
            "schemaVersion": 1,
            "kind": "offline-mrdem-terrain-plan",
            "source": {"url": acquire.SUPPORTED_URL, "etag": etag},
            "blocks": list(blocks),
            "extra": "allowed",
        }))
        return self.plan

    def write_ledger(self, digest=None):
        self.ledger.write_text(json.dumps(fixture_source(digest)))
        return self.ledger

    def run_main(self):
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            status = acquire.main(["--plan", str(self.plan), "--cache", str(self.cache)])
        return status, stdout.getvalue(), stderr.getvalue()

    def test_cache_hit_uses_no_network_and_reports_reuse(self):
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        _, digest = write_block(folder)
        self.write_ledger(digest)
        self.write_plan()
        with mock.patch.object(acquire.rasterio, "open", side_effect=AssertionError("network opened")) as opened:
            status, stdout, stderr = self.run_main()
        self.assertEqual(status, 0, stderr)
        self.assertIn("Reused 1 cached terrain blocks; acquired 0 terrain blocks.", stdout)
        opened.assert_not_called()

    def test_changed_cached_pixels_are_rejected_before_network(self):
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        array, digest = write_block(folder)
        array[0, 0] = 99
        with (folder / "0-0.npy").open("wb") as stream:
            np.save(stream, array, allow_pickle=False)
        self.write_ledger(digest)
        self.write_plan()
        with mock.patch.object(acquire.rasterio, "open", side_effect=AssertionError("network opened")) as opened:
            status, _, stderr = self.run_main()
        self.assertEqual(status, 1)
        self.assertIn("will not be overwritten", stderr)
        self.assertIn("changed or is corrupt", stderr)
        opened.assert_not_called()

    def test_expected_digest_mismatch_is_rejected(self):
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        write_block(folder)
        with self.assertRaisesRegex(ValueError, "does not match the source ledger"):
            acquire.load_block(folder, 0, 0, "0" * 64)

    def test_invalid_plans_and_duplicate_requests_are_rejected_before_network(self):
        self.write_ledger()
        cases = [
            [{"row": 0, "column": 0}, {"row": 0, "column": 0}],
            [{"row": True, "column": 0}],
            [{"row": 2, "column": 0}],
        ]
        for blocks in cases:
            with self.subTest(blocks=blocks):
                self.write_plan(blocks)
                with mock.patch.object(acquire.rasterio, "open", side_effect=AssertionError("network opened")) as opened:
                    status, _, stderr = self.run_main()
                self.assertEqual(status, 1)
                self.assertTrue("Duplicate terrain block request" in stderr
                                or "row/column must be integers" in stderr
                                or "outside the pinned raster" in stderr)
                opened.assert_not_called()


    def test_empty_and_oversize_plans_are_rejected_before_network(self):
        self.write_ledger()
        for blocks in ([], [{"row": row, "column": 0} for row in range(acquire.MAX_BLOCKS_PER_PLAN + 1)]):
            with self.subTest(count=len(blocks)):
                self.write_plan(blocks)
                with mock.patch.object(acquire.rasterio, "open", side_effect=AssertionError("network opened")) as opened:
                    status, _, stderr = self.run_main()
                self.assertEqual(status, 1)
                self.assertIn("between 1 and 512 native blocks", stderr)
                opened.assert_not_called()

    def test_escaped_version_cache_directory_is_rejected_before_network(self):
        self.write_ledger()
        self.write_plan()
        self.cache.mkdir(parents=True)
        outside = self.root / "outside-cache"
        outside.mkdir()
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        folder.symlink_to(outside, target_is_directory=True)
        with mock.patch.object(acquire.rasterio, "open", side_effect=AssertionError("network opened")) as opened:
            status, _, stderr = self.run_main()
        self.assertEqual(status, 1)
        self.assertIn("version folder escapes its cache root", stderr)
        opened.assert_not_called()

    def test_npz_cache_bytes_are_rejected_with_block_identifier(self):
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        folder.mkdir(parents=True)
        with (folder / "0-0.npy").open("wb") as stream:
            np.savez(stream, pixels=np.zeros((512, 512), dtype="<f4"))
        (folder / "0-0.sha256").write_text("0" * 64 + "\n", encoding="ascii")
        with self.assertRaisesRegex(ValueError, r"Cached terrain block 0:0 is not a NumPy array"):
            acquire.load_block(folder, 0, 0)

    def test_rasterio_read_error_is_annotated_with_block_identifier(self):
        self.write_ledger()
        self.write_plan()

        class Remote:
            count = 1
            width = 1024
            height = 1024
            transform = Affine(30.0, 0.0, 0.0, 0.0, -30.0, 0.0)
            crs = CRS.from_epsg(3979)
            block_shapes = [(512, 512)]
            dtypes = ("float32",)
            nodata = -32767.0
            scales = (1.0,)
            offsets = (0.0,)

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self, band, window):
                raise acquire.rasterio.errors.RasterioError("synthetic read failure")

        with mock.patch.object(acquire.rasterio, "open", return_value=Remote()):
            status, _, stderr = self.run_main()
        self.assertEqual(status, 1)
        self.assertIn("Reading terrain block 0:0 failed: synthetic read failure", stderr)
        self.assertIn("Acquisition incomplete:", stderr)

    def test_mocked_missing_block_download_is_validated_and_stamped(self):
        self.write_ledger()
        self.write_plan()

        class Remote:
            count = 1
            width = 1024
            height = 1024
            transform = Affine(30.0, 0.0, 0.0, 0.0, -30.0, 0.0)
            crs = CRS.from_epsg(3979)
            block_shapes = [(512, 512)]
            dtypes = ("float32",)
            nodata = -32767.0
            scales = (1.0,)
            offsets = (0.0,)

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self, band, window):
                self.read_args = band, (window.col_off, window.row_off, window.width, window.height)
                return np.full((512, 512), 3.5, dtype="<f4")

        remote = Remote()
        with mock.patch.object(acquire.rasterio, "open", return_value=remote) as opened:
            status, stdout, stderr = self.run_main()
        self.assertEqual(status, 0, stderr)
        self.assertIn("Reused 0 cached terrain blocks; acquired 1 terrain blocks.", stdout)
        opened.assert_called_once_with(acquire.SUPPORTED_URL)
        self.assertEqual(remote.read_args, (1, (0, 0, 512, 512)))
        folder = acquire.cache_folder(self.cache, '"synthetic-strong-etag"')
        array, digest = acquire.load_block(folder, 0, 0)
        self.assertEqual(array.shape, (512, 512))
        self.assertEqual(array.dtype, np.dtype("<f4"))
        self.assertEqual(digest, acquire.sha(array.tobytes(order="C")))
        self.assertEqual((folder / "0-0.sha256").read_text(encoding="ascii"), digest + "\n")


if __name__ == "__main__":
    unittest.main()
