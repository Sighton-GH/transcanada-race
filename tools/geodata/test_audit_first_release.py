"""Synthetic Calgary audit inputs, not road or structure verification."""

import gzip
from pathlib import Path
import tempfile
import unittest

from audit_first_release import audit
from package_refined_overlays import encode, sha


def blocker(code, sid, lo, hi):
    return {"code": code, "sourceId": sid, "startChainage": lo, "endChainage": hi}


class FirstReleaseAudit(unittest.TestCase):
    def test_clips_ottawa_tail_and_deduplicates_a_shared_seam(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            first = root / "first-release"
            national = root / "national"
            first.mkdir()
            national.mkdir()
            seam = blocker("unverified-road-seam", "synthetic-seam", 25, 25)

            def work(tile_id, lo, hi, used_end, blockers):
                raw = encode({"schemaVersion": 1, "id": tile_id, "kind": "offline-world-tile-worklist",
                              "collisionReady": False, "productionReady": False,
                              "startChainage": lo, "endChainage": hi, "blockers": blockers})
                digest = sha(raw)
                name = f"work-{digest}.json"
                (national / name).write_bytes(raw)
                return {"id": tile_id, "startChainage": lo, "endChainage": used_end,
                        "worklist": f"../national/{name}", "worklistSha256": digest}

            approach = {"schemaVersion": 1, "kind": "offline-calgary-approach", "productionReady": False,
                        "roadSurfaceVerified": False, "points": [[0, 0, 40], [0, 0, 60]],
                        "blockers": [blocker("permitted-turns-unverified", "approach", 40, 40)]}
            blob = gzip.compress(encode(approach), mtime=0)
            digest = sha(blob)
            path = f"approach-{digest}.json.gz"
            (first / path).write_bytes(blob)
            manifest = {
                "schemaVersion": 1, "kind": "offline-first-release-source-manifest", "productionReady": False,
                "candidateContentSha256": "synthetic", "highwayEndChainageMetres": 40, "sourceLengthMetres": 60,
                "highwayPrefix": [work("a", 0, 25, 25, [seam]), work("b", 25, 50, 40, [
                    seam, blocker("missing-road-height", "clip-at-branch", 26, 42),
                    blocker("structure-crossing-height-unverified", "ottawa-only", 43, 43),
                ])],
                "approach": {"path": path, "sha256": digest, "bytes": len(blob)},
            }
            (first / "manifest.json").write_bytes(encode(manifest))
            result = audit(root, 22)
            self.assertEqual(result["uniqueBlockerRecords"], 3)
            self.assertEqual(result["blockers"]["roadHeight"]["nearest"][0]["endChainage"], 40)
            self.assertEqual(result["blockers"]["seams"]["records"], 1)
            self.assertEqual(result["blockers"]["permittedTurns"]["nearest"][0]["sourceId"], "approach")
            self.assertNotIn("structureHeight", result["blockers"])
            self.assertEqual(result["terrain"]["status"], "not-planned")

            (first / path).write_bytes(b"changed")
            with self.assertRaisesRegex(ValueError, "Bad source artifact"):
                audit(root)

    def test_prefers_matching_provincial_contact_without_dropping_other_records(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            first, national = root / "first-release", root / "national"
            first.mkdir()
            national.mkdir()

            def write(path, body, compress=False):
                raw = encode(body)
                if compress:
                    raw = gzip.compress(raw, mtime=0)
                digest = sha(raw)
                name = path.format(digest)
                (root / name).write_bytes(raw)
                return {"path": name.split("/")[-1], "sha256": digest, "bytes": len(raw)}

            def crossing(owner, source, at):
                return {**blocker("structure-crossing-height-unverified", owner, at, at), "structureSourceId": source}

            manifest = {"schemaVersion": 1, "kind": "offline-first-release-source-manifest",
                        "productionReady": False, "candidateContentSha256": "fixture",
                        "highwayEndChainageMetres": 40, "sourceLengthMetres": 60}
            work_input = {
                "schemaVersion": 1, "kind": "offline-world-tile-worklist", "id": "a",
                "startChainage": 0, "endChainage": 40, "productionReady": False, "collisionReady": False,
                "blockers": [crossing("highway", "shared", 40), crossing("highway", "legacy-only", 20)],
            }
            work = write("national/work-{}.json", work_input)
            manifest["highwayPrefix"] = [{"id": "a", "startChainage": 0, "endChainage": 40,
                                         "worklist": f"../national/{work['path']}", "worklistSha256": work["sha256"]}]
            approach = write("first-release/approach-{}.json.gz", {
                "schemaVersion": 1, "kind": "offline-calgary-approach", "productionReady": False,
                "roadSurfaceVerified": False, "points": [[0, 0, 40], [0, 0, 60]], "blockers": [],
            }, compress=True)
            manifest["approach"] = approach
            scan = {**manifest, "kind": "offline-first-release-structure-crossings", "pointContacts": 2,
                    "approachSha256": approach["sha256"],
                    "blockers": [crossing("calgary", "shared", 40), crossing("calgary", "new", 50)]}
            manifest["structureCrossings"] = {**write("first-release/crossings-{}.json", scan), "pointContacts": 2}
            (first / "manifest.json").write_bytes(encode(manifest))

            result = audit(root, 19, 49)
            self.assertEqual(result["structureCrossings"]["pointContactsInWindow"], 1)
            self.assertEqual([(row["sourceId"], row["structureSourceId"])
                              for row in result["blockers"]["structureHeight"]["nearest"]],
                             [("highway", "legacy-only"), ("calgary", "shared")])
            self.assertEqual(audit(root, 49, 60)["blockers"]["structureHeight"]["nearest"][0]["structureSourceId"], "new")
            scan["approachSha256"] = "wrong"
            manifest["structureCrossings"] = {**write("first-release/crossings-{}.json", scan), "pointContacts": 2}
            (first / "manifest.json").write_bytes(encode(manifest))
            with self.assertRaisesRegex(ValueError, "Mismatched provincial structure scan"):
                audit(root)

            scan["approachSha256"] = approach["sha256"]
            scan["schemaVersion"] = 2
            work = write("national/work-{}.json", {**work_input, "blockers": [*work_input["blockers"], crossing("highway", "coincident-source", 21)]})
            manifest["highwayPrefix"][0].update(worklist=f"../national/{work['path']}", worklistSha256=work["sha256"])
            scan["overlapSpans"] = 2
            scan["blockers"].append({**blocker("structure-overlap-height-unverified", "highway", 16, 24),
                                     "structureSourceId": "coincident-source"})
            scan["blockers"].append({**blocker("structure-overlap-height-unverified", "calgary", 46, 54),
                                     "structureSourceId": "coincident-source"})
            manifest["structureCrossings"] = {**write("first-release/crossings-{}.json", scan),
                                              "pointContacts": 2, "overlapSpans": 2}
            (first / "manifest.json").write_bytes(encode(manifest))

            result = audit(root, 20, 22)
            self.assertEqual(result["blockers"]["structureHeight"]["records"], 2)
            self.assertEqual([row["structureSourceId"] for row in result["blockers"]["structureHeight"]["nearest"]], ["legacy-only", "coincident-source"])
            self.assertEqual(result["structureCrossings"]["overlapSpansInWindow"], 1)

            result = audit(root, 49, 52)
            self.assertEqual(result["structureCrossings"]["pointContactsInWindow"], 1)
            self.assertEqual(result["structureCrossings"]["overlapSpansInWindow"], 1)
            overlap = result["blockers"]["structureHeight"]["nearest"][0]
            self.assertEqual(overlap["code"], "structure-overlap-height-unverified")
            self.assertEqual((overlap["startChainage"], overlap["endChainage"]), (49, 52))
            self.assertEqual(overlap["sourceId"], "calgary")
            self.assertEqual(overlap["structureSourceId"], "coincident-source")
            result = audit(root, 54, 59)
            self.assertEqual(result["structureCrossings"]["overlapSpansInWindow"], 0)
            self.assertNotIn("structureHeight", result["blockers"])

            manifest["structureCrossings"] = {**manifest["structureCrossings"], "overlapSpans": 0}
            (first / "manifest.json").write_bytes(encode(manifest))
            with self.assertRaisesRegex(ValueError, "Mismatched provincial structure scan counts"):
                audit(root)

            scan["blockers"][-1]["endChainage"] = 46
            scan["overlapSpans"] = 1
            manifest["structureCrossings"] = {**write("first-release/crossings-{}.json", scan),
                                              "pointContacts": 2, "overlapSpans": 1}
            (first / "manifest.json").write_bytes(encode(manifest))
            with self.assertRaisesRegex(ValueError, "Invalid provincial structure contact"):
                audit(root)
