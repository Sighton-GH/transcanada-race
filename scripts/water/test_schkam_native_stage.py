"""Focused, native source and generated-profile scope proof."""
import base64,re,unittest
import numpy as np
import shapely as sh
from native_pond_stage import GENERATED,bodies,encode_body
from schkam_native_stage import META,native_source,native_stage,complete_body,replace_profile

class SchkamNativeStageTest(unittest.TestCase):
    def test_complete_source_and_flat_native_stage(self):
        polygon,stage,values=native_source()
        self.assertEqual(len(values),191)
        self.assertAlmostEqual(stage,np.percentile(values,30),places=10)
        self.assertEqual(round(stage*100),14140)
        self.assertLess(abs(stage-141.47),.1)
        self.assertEqual(polygon.area,169156.125)
        k,points,_=bodies(complete_body())[0]
        self.assertEqual(k,0);self.assertEqual(len(points),14)
        self.assertTrue(all(p[2]==14140 for p in points))
        self.assertLess(min(p[0]/2 for p in points),7920)
        self.assertGreater(max(p[0]/2 for p in points),8610)
        xy=np.asarray(points)[:,:2]/2
        self.assertEqual(native_stage(META['routeId'],polygon,xy),stage)
        self.assertIsNone(native_stage('another-route',polygon,xy))
        self.assertIsNone(native_stage(META['routeId'],sh.box(0,0,1,1),xy))
        with self.assertRaises(ValueError):native_stage(META['routeId'],polygon,np.array([[0,0]]))

    def test_reproduce_only_old_body5_and_preserve_all_others(self):
        text=GENERATED.read_text();encoded=re.search(r'"'+re.escape(META['routeId'])+r'"\s*:\s*"([A-Za-z0-9+/=]+)"',text).group(1)
        current=base64.b64decode(encoded,validate=True);updated,index=replace_profile(current)
        self.assertEqual(updated,current);self.assertEqual(index,5)
        records=bodies(current);old=encode_body(0,META['oldBodyPoints'])
        baseline=b''.join(old if i==index else raw for i,(_,_,raw) in enumerate(records));candidate,which=replace_profile(baseline)
        self.assertEqual((candidate,which),(current,index))
        self.assertEqual([i for i,(a,b) in enumerate(zip(bodies(baseline),records)) if a[2]!=b[2]],[index])
        self.assertEqual(len(bodies(baseline)),len(records))

if __name__=='__main__':unittest.main()
