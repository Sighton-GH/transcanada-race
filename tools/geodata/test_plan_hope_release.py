import unittest

from build_hope_subwindows import recovery_intervals, selected_subwindows
from plan_hope_release import FINISH_SOURCE_ID, hope_finish, select_road_work, select_subwindows
from screen_calgary_structure_gaps import SCREEN_MARGIN_M


class HopeReleaseTests(unittest.TestCase):
    def test_finish_binds_water_avenue_and_route_vertex(self):
        xy = [-121.45, 49.38]
        section = dict(sourceId=FINISH_SOURCE_ID, province="bc", structure="None", endVertex=0,
                       endChainage=171_000, reversed=True)
        route = dict(sourceSections=[section], points=[[*xy, 171_000]], coordinateReferenceSystem="EPSG:4617")
        props = dict(sourceId=FINISH_SOURCE_ID, province="bc", STRUCTTYPE="None", L_PLACENAM="Hope",
                     R_PLACENAM="Hope", L_STNAME_C="Water Avenue", R_STNAME_C="Water Avenue", RTNUMBER1="1")
        roads = dict(features=[dict(properties=props, geometry=dict(type="LineString", coordinates=[xy, [0, 0]]))])
        self.assertEqual(hope_finish(route, roads)["chainageMetres"], 171_000)
        with self.assertRaisesRegex(ValueError, "differs from its source endpoint"):
            hope_finish({**route, "points": [[0, 0, 171_000]]}, roads)

    def test_queue_keeps_gaps_and_clips_finish_without_spanning_blocked_windows(self):
        flags = dict(productionReady=False, collisionReady=False, roadSurfaceVerified=False)
        batch = dict(**flags, kind="offline-calgary-exposed-collision-candidate-batch",
                     canonicalRouteSha256="route", gradeManifestSha256="grade", intervalMetres=[0, 100],
                     collisionVerifiedMetres=0, continuouslyPlayableMetres=0, windows=[
                         dict(id=f"window-{i:04d}", intervalMetres=[10*i, 10*(i+1)],
                              status="SCREENED OUT" if i == 7 else "BUILT", reason="mapped-structure")
                         for i in range(10)])
        work = select_road_work(batch, "route", 95)
        self.assertEqual(work["windowMetres"], {"BUILT": 85, "SCREENED OUT": 10})
        self.assertEqual([t["intervalMetres"] for t in work["joinTrials"]], [[0, 60], [50, 70]])
        self.assertTrue(work["windows"][-1]["needsEndpointRebuild"])
        screen = dict(**flags, kind="offline-calgary-exposed-subwindow-screen",
                      candidateContentSha256="route", gradeManifestSha256="grade", intervalMetres=[0, 100],
                      candidateSubwindows=[dict(windowId="window-0007", intervalMetres=[75, 80])])
        self.assertEqual(select_subwindows(screen, batch, work, 95)[0]["seamMetres"], 77.5)
        screen["candidateSubwindows"][0]["intervalMetres"] = [65, 75]
        with self.assertRaisesRegex(ValueError, "does not match its blocked source window"):
            select_subwindows(screen, batch, work, 95)
        batch["windows"][1]["intervalMetres"] = [11, 20]
        with self.assertRaisesRegex(ValueError, "Invalid exposed-road window"):
            select_road_work(batch, "route", 95)

    def test_build_scope_does_not_trim_a_screened_subwindow(self):
        plan = dict(kind="offline-hope-release-worklist", productionReady=False, intervalMetres=[0, 400],
                    exposedSubwindows=[
                        dict(intervalMetres=[100, 200], seamMetres=150),
                        dict(intervalMetres=[250, 350], seamMetres=300)])
        self.assertEqual(selected_subwindows(plan, [150, 375]), [(1, plan["exposedSubwindows"][1])])
        with self.assertRaisesRegex(ValueError, "need a Hope plan with crossing windows"):
            selected_subwindows(plan, [100, 375], crossings_only=True)
        plan["crossingWindows"] = [dict(windowId="window-0001")]
        for index, row in enumerate(plan["exposedSubwindows"]):
            row["windowId"] = f"window-{index:04d}"
        self.assertEqual(selected_subwindows(plan, [100, 375], crossings_only=True),
                         [(1, plan["exposedSubwindows"][1])])
        plan["exposedSubwindows"][1]["intervalMetres"] = [190, 350]
        with self.assertRaisesRegex(ValueError, "Invalid or overlapping Hope subwindow"):
            selected_subwindows(plan, [150, 375])

    def test_crossing_queue_uses_the_same_source_batch_and_excludes_contact_margin(self):
        flags = dict(productionReady=False, roadSurfaceVerified=False, collisionReady=False)
        parent = dict(id="window-0000", intervalMetres=[0, 300], status="SCREENED OUT", reason="unresolved-crossing")
        batch = dict(**flags, kind="offline-calgary-exposed-collision-candidate-batch", canonicalRouteSha256="route",
                     gradeManifestSha256="grade", sourceRoadBatchSha256="audit", intervalMetres=[0, 300],
                     collisionVerifiedMetres=0, continuouslyPlayableMetres=0, windows=[parent])
        work = select_road_work(batch, "route", 280)
        margin = SCREEN_MARGIN_M
        screen = dict(**flags, kind="offline-calgary-exposed-subwindow-screen", candidateContentSha256="route",
                      gradeManifestSha256="grade", batchManifestSha256="audit", intervalMetres=[0, 300],
                      screenMarginMetres=margin, protectedSpans=[[150 - margin, 150 + margin]],
                      crossingWindows=[dict(windowId=parent["id"], intervalMetres=[0, 300],
                                            contacts=[dict(startChainage=150, endChainage=150)])],
                      candidateSubwindows=[dict(windowId=parent["id"], intervalMetres=[150 + margin, 300])])
        rows = select_subwindows(screen, batch, work, 280)
        self.assertEqual(rows[0]["intervalMetres"], [150 + margin, 280])
        with self.assertRaisesRegex(ValueError, "original road reports and margin"):
            select_subwindows({**screen, "batchManifestSha256": "unrelated"}, batch, work, 280)
        screen["candidateSubwindows"][0]["intervalMetres"][0] = 151
        with self.assertRaisesRegex(ValueError, "interior of a protected span"):
            select_subwindows(screen, batch, work, 280)

    def test_cut_recovery_accounts_for_each_metre_and_keeps_original_stations(self):
        self.assertEqual(list(recovery_intervals([100, 320], [(108, 116), (116, 120), (210, 220), (315, 320)])), [
            ([100, 108], "short-clear-fragment"), ([108, 120], "over-limit-parent-faces"),
            ([120, 210], None), ([210, 220], "over-limit-parent-faces"),
            ([220, 315], None), ([315, 320], "over-limit-parent-faces"),
        ])
        with self.assertRaisesRegex(ValueError, "Unexpected cut conflict interval"):
            list(recovery_intervals([100, 320], [(90, 108)]))
