"""Synthetic terrain seam audit fixtures."""

import gzip
from pathlib import Path
import tempfile
import unittest

from audit_terrain_patches import audit
from package_refined_overlays import encode, sha


class TerrainAudit(unittest.TestCase):
    def test_reports_an_open_or_displaced_edge_and_rejects_corrupt_archives(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "terrain"
            folder.mkdir()
            locations = [{"row": 0, "column": i} for i in range(2)]
            source = {"url": "https://example.invalid", "etag": '"synthetic"'}
            plan = encode({"source": source, "patchIntervals": 1, "patches": locations})
            (folder.parent / "terrain-plan.json").write_bytes(plan)

            def save(i, shift):
                x = i * 30
                patch = {
                    "schemaVersion": 1, "kind": "offline-mrdem-ground-patch",
                    **locations[i], "pixelWindowSha256": "synthetic", "productionReady": False,
                    "roadSurfaceVerified": False, "origin": {"lat": 49, "lon": -123, "height": 0},
                    "surface": {
                        "kind": "terrain",
                        "positions": [x, shift, 0, x + 30, 0, 0, x, shift, 30, x + 30, 0, 30],
                        "uvs": [i, 0, i + 1, 0, i, 1, i + 1, 1], "indices": [0, 2, 1, 1, 2, 3],
                    },
                }
                blob = gzip.compress(encode(patch), mtime=0)
                digest = sha(blob)
                path = f"ground-{digest}.json.gz"
                (folder / path).write_bytes(blob)
                return {**locations[i], "path": path, "bytes": len(blob), "sha256": digest,
                        "pixelWindowSha256": "synthetic"}

            manifest = {"schemaVersion": 1, "kind": "offline-first-release-terrain-manifest",
                        "productionReady": False, "planSha256": sha(plan), "source": source,
                        "patches": [save(0, 0), save(1, 0)]}
            manifest_path = folder / "manifest.json"
            manifest_path.write_bytes(encode(manifest))
            result = audit(folder)
            self.assertEqual(result["adjacentEdgesChecked"], 1)
            self.assertEqual(result["unsafeEdges"], [])

            manifest["patches"][1] = save(1, .03)
            manifest_path.write_bytes(encode(manifest))
            result = audit(folder)
            self.assertEqual(len(result["unsafeEdges"]), 1)
            self.assertEqual(result["unsafeEdges"][0]["neighbor"], [0, 0])
            self.assertAlmostEqual(result["maximumGapMetres"], .03, places=8)
            (folder / manifest["patches"][1]["path"]).write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError, "Corrupt patch"):
                audit(folder)
