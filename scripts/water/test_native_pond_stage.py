"""Focused source proof; run with the water compiler's Python dependencies."""
import base64,json,re,unittest
import numpy as np
import shapely as sh
from native_pond_stage import GENERATED,META,bodies,encode_body,native_source,native_stage,replace_native_body

class NativePondStageTest(unittest.TestCase):
    def test_native_stage_and_scope(self):
        polygon,stage,values=native_source()
        self.assertEqual(len(values),11)
        self.assertAlmostEqual(stage,np.percentile(values,30),places=10)
        self.assertEqual(round(stage*100),97594)
        self.assertGreater(META['oldProfileStageCentiM']/100-float(max(values)),6)
        xy=np.array([[16960,14739],[17016.5,14730.5]])
        self.assertEqual(native_stage(META['routeId'],polygon,xy),stage)
        self.assertIsNone(native_stage('another-route',polygon,xy))
        self.assertIsNone(native_stage(META['routeId'],sh.box(0,0,1,1),xy))
        with self.assertRaises(ValueError):native_stage(META['routeId'],polygon,np.array([[0,0]]))

    def test_generated_targeted_body_is_reproducible_without_changing_others(self):
        text=GENERATED.read_text();encoded=re.search(r'"'+re.escape(META['routeId'])+r'"\s*:\s*"([A-Za-z0-9+/=]+)"',text).group(1)
        data=base64.b64decode(encoded,validate=True);updated,index,stage=replace_native_body(data)
        self.assertEqual(updated,data)
        current=bodies(data);k,points,_=current[index]
        self.assertEqual(k,0);self.assertEqual(len(points),5);self.assertTrue(all(p[2]==stage for p in points))
        old=encode_body(k,[[p[0],p[1],META['oldProfileStageCentiM'],p[3]] for p in points])
        original=b''.join(old if i==index else r[2] for i,r in enumerate(current));candidate,i,centi=replace_native_body(original)
        self.assertEqual((candidate,i,centi),(data,index,97594))
        self.assertEqual([j for j,(a,b) in enumerate(zip(bodies(original),current)) if a[2]!=b[2]],[index])

if __name__=='__main__':unittest.main()
