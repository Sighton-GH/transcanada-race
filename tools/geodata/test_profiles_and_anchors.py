"""Adversarial evidence gates: grade sign, overlap, false places and polygon holes."""
import copy, gzip, json, unittest
from shapely.geometry import Point, shape
from build_road_profiles import validate_profile_samples, validate_intervals
from build_geographic_anchors import validate as validate_anchors
from prepare_mb_boundaries import convert_rings
from sample_road_repairs import repair_requests
from structure_requests import ROOT, candidate

class ProfileSafetyTests(unittest.TestCase):
    def sample(self,height):return [[-80,45,0,100,70],[-79.999,45,10,height,height-30]]
    def test_implausible_descents_are_rejected_as_strictly_as_ascents(self):
        for height in [98,102]:
            with self.assertRaisesRegex(ValueError,'grade'):validate_profile_samples(self.sample(height))
    def test_millimetre_geoid_confusion_is_rejected(self):
        sample=self.sample(100.5);sample[0][4]=-18000
        with self.assertRaisesRegex(ValueError,'datum'):validate_profile_samples(sample)
    def test_overlap_and_false_production_promotion_are_rejected(self):
        base={'startChainage':0,'endChainage':10,'numericCandidateAvailable':False,'samples':[],'roadSurfaceVerified':False,'productionReady':False}
        with self.assertRaisesRegex(ValueError,'overlap'):validate_intervals([base,{**base,'startChainage':9,'endChainage':20}],20)
        with self.assertRaisesRegex(ValueError,'promote'):validate_intervals([{**base,'productionReady':True}],10)
    def test_blocked_profile_cannot_expose_substituted_ground(self):
        base={'startChainage':0,'endChainage':10,'numericCandidateAvailable':False,'samples':self.sample(100.5),'roadSurfaceVerified':False,'productionReady':False}
        with self.assertRaisesRegex(ValueError,'substituted'):validate_intervals([base],10)

class SourceAnchorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.candidate,_=candidate('ottawa-v2');cls.anchors=json.loads((ROOT/'assets/geodata/national-geographic-anchors-ottawa-v2.json').read_bytes());features=json.loads(gzip.decompress((ROOT/'assets/geodata/national-tch-source.geojson.gz').read_bytes()))['features'];cls.sources={f['properties']['sourceId']:f['properties'] for f in features}
    def test_real_named_capital_and_complete_bridge_are_anchored(self):
        report=validate_anchors(self.anchors,self.candidate,self.sources);self.assertEqual(report['chapterCount'],12);self.assertTrue(report['canonicalEndAfterFullBridge'])
    def test_equal_fraction_fake_anchor_fails(self):
        data=copy.deepcopy(self.anchors);data['chapters'][1]['anchor']['chainageMetres']=self.candidate['points'][-1][2]/12
        with self.assertRaisesRegex(ValueError,'actual'):validate_anchors(data,self.candidate,self.sources)
    def test_relabelling_northern_town_as_capital_fails(self):
        data=copy.deepcopy(self.anchors);data['chapters'][8]['anchor']['basis']['value']='City of Thunder Bay'
        with self.assertRaisesRegex(ValueError,'relabelled'):validate_anchors(data,self.candidate,self.sources)

class NativeWindowTests(unittest.TestCase):
    def test_preserves_source_vertices_and_both_bounds_with_wide_cross_sections(self):
        points=[[-123,49,0],[-122.99994,49.00003,5],[-122.99985,49.00007,14]]
        offsets=[-10,0,10]
        rows=repair_requests({'points':points},[[1,11]],offsets)
        centers=[r for r in rows if r[1]==0]
        self.assertEqual(len(centers),5)
        for row,station in zip(centers,[1,13/3,5,23/3,11],strict=True):
            self.assertAlmostEqual(row[0],station,places=10)
        self.assertAlmostEqual(centers[2][2],points[1][0],places=10)
        self.assertAlmostEqual(centers[2][3],points[1][1],places=10)
        for i in range(0,len(rows),3):
            self.assertEqual([r[1] for r in rows[i:i+3]],offsets)
            self.assertEqual(len({(r[2],r[3]) for r in rows[i:i+3]}),3)

class ManitobaBoundaryTests(unittest.TestCase):
    def test_native_clockwise_shell_keeps_counterclockwise_hole_empty(self):
        outer=[[0,0],[0,10],[10,10],[10,0],[0,0]];hole=[[2,2],[8,2],[8,8],[2,8],[2,2]];polygon,_=convert_rings([outer,hole])
        self.assertFalse(polygon.covers(Point(5,5)));self.assertTrue(polygon.covers(Point(1,1)));self.assertEqual(polygon.area,64)
    def test_real_carberry_enclave_is_not_filled_by_exporter_error(self):
        data=json.loads(gzip.decompress((ROOT/'assets/geodata/mb-municipal-boundaries-valid.geojson.gz').read_bytes()))
        parent=next(shape(f['geometry']) for f in data['features'] if f['properties']['MUNI_NAME']=='MUNICIPALITY OF NORTH CYPRESS-LANGFORD')
        child=next(shape(f['geometry']) for f in data['features'] if f['properties']['MUNI_NAME']=='TOWN OF CARBERRY')
        self.assertFalse(parent.covers(child.representative_point()));self.assertTrue(parent.is_valid)

if __name__=='__main__':unittest.main()
