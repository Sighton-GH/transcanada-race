import copy
import unittest

from road_height_evidence import height_blockers_for_tile, road_height_blockers


class RoadHeightEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.opening = {"chainage": 10.001, "height": 20}
        self.sections = [
            {"sourceId": "before", "startChainage": 0, "endChainage": 10},
            {"sourceId": "after", "startChainage": 10, "endChainage": 40},
        ]
        self.contacts = [
            {"sourceId": "after", "structureSourceId": "bridge", "structureId": "span",
             "structureType": "Bridge", "chainageMetres": 25},
        ]
        self.evidence = {
            "schemaVersion": 1, "kind": "offline-road-height-observations", "candidateContentSha256": "canonical",
            "heightDatum": "CGVD2013 orthometric metres", "roadSurfaceVerified": False, "productionReady": False,
            "source": {"id": "lidar"},
            "observations": [
                {"kind": "excerpt-seam-profile-disagreement", "sourceId": "after", "previousSourceId": "before",
                 "startChainage": 10, "chainageMetres": 10, "endChainage": 10,
                 "excerptRouteSha256": "opening", "excerptReconstructionMetres": 20,
                 "sample": {"groundClassMedianMetres": 21, "groundClassCount": 3}},
                {"kind": "covered-centreline-return-gap", "sourceId": "after", "structureSourceId": "bridge",
                 "structureId": "span", "startChainage": 22, "chainageMetres": 25, "endChainage": 28,
                 "sample": {"groundClassCount": 0, "otherClassCount": 7, "halfWidthMetres": 3,
                            "beforeGroundClassMaximumMetres": 21, "afterGroundClassMaximumMetres": 23,
                            "otherClassMinimumMetres": 29, "otherClassMaximumMetres": 32}},
            ],
        }

    def blockers(self, digest="observations"):
        return road_height_blockers(self.evidence, digest, "canonical", self.sections, self.opening,
                                    "opening", self.contacts)

    def test_overlap_includes_endpoint_but_not_unaffected_tiles(self):
        rows = self.blockers()
        seam, covered = rows
        self.assertEqual((seam["code"], seam["observedMinusReconstructionMetres"]),
                         ("excerpt-road-profile-reconciliation-required", 1))
        self.assertEqual((covered["code"], covered["structureSourceId"]),
                         ("covered-road-lower-surface-unobserved", "bridge"))
        self.assertEqual(height_blockers_for_tile(rows, 0, 10), [seam])
        self.assertEqual(height_blockers_for_tile(rows, 10, 23), [seam, covered])
        self.assertEqual(height_blockers_for_tile(rows, 28, 30), [covered])
        self.assertEqual(height_blockers_for_tile(rows, 29, 40), [])
        changed = self.blockers("corrected")
        self.assertNotEqual(height_blockers_for_tile(rows, 10, 23), height_blockers_for_tile(changed, 10, 23))
        self.assertEqual(height_blockers_for_tile(changed, 29, 40), [])

    def test_rejects_changed_route_datum_or_publication_flag(self):
        original = self.evidence
        for field, value in [("candidateContentSha256", "changed"), ("heightDatum", "ellipsoid"),
                             ("roadSurfaceVerified", True), ("productionReady", True)]:
            with self.subTest(field=field):
                self.evidence = dict(original, **{field: value})
                with self.assertRaisesRegex(ValueError, "Invalid road height evidence"):
                    self.blockers()

    def test_rejects_a_stale_excerpt_hash_and_a_stale_bridge_match(self):
        original = copy.deepcopy(self.evidence)
        self.evidence["observations"][0]["excerptRouteSha256"] = "stale"
        with self.assertRaisesRegex(ValueError, "packaged excerpt seam"):
            self.blockers()
        self.evidence = original
        self.contacts[0]["structureSourceId"] = "other"
        with self.assertRaisesRegex(ValueError, "unique source crossing"):
            self.blockers()

    def test_rejects_band_with_ground_returns_or_without_height_separation(self):
        sample = self.evidence["observations"][1]["sample"]
        original = sample.copy()
        for field, value in [("groundClassCount", 1), ("otherClassMinimumMetres", 22)]:
            with self.subTest(field=field):
                sample.update(original)
                sample[field] = value
                with self.assertRaisesRegex(ValueError, "Invalid covered-road observation gap"):
                    self.blockers()


if __name__ == "__main__":
    unittest.main()
