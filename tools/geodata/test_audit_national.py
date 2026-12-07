"""Negative tests use the actual acquired candidate, never a fabricated Canada."""
import copy,unittest
from audit_national import load,validate_geometry

class NationalAuditTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.candidate=load('national-route-candidate.json');cls.sources={}
  for f in load('national-tch-source.geojson')['features']:cls.sources[f['properties']['sourceId']]={'coordinates':f['geometry']['coordinates'],'direction':f['properties']['TRAFFICDIR']}
  for f in load('manitoba-2024-mainline-source.geojson')['features']:
   co=f['geometry']['coordinates'];parts=[co] if f['geometry']['type']=='LineString' else co
   for i,p in enumerate(parts):cls.sources[f"mb-2024:{f['properties']['OBJECTID']}:{i}"]={'coordinates':p,'direction':'Unknown'}
 def test_source_metres_provinces_and_known_directions(self):
  result=validate_geometry(self.candidate,self.sources)
  self.assertEqual(result['knownDirectionContraryEdges'],0)
  self.assertGreater(result['unknownDirectionEdges'],0)
  self.assertLess(result['maxChainageErrorMetres'],.001)
  self.assertEqual(result['provinceOrder'],['bc','ab','sk','mb','on','qc','nb','pe'])
 def test_compressed_distance_is_rejected(self):
  c=copy.deepcopy(self.candidate)
  for point in c['points']:point[2]*=.5
  with self.assertRaisesRegex(ValueError,'scale'):validate_geometry(c,self.sources)
 def test_unknown_source_cannot_be_accepted(self):
  c=copy.deepcopy(self.candidate);c['sourceSections'][0]['sourceId']='fabricated'
  with self.assertRaisesRegex(ValueError,'Unknown source'):validate_geometry(c,self.sources)
 def test_incomplete_pe_endpoint_is_rejected(self):
  c=copy.deepcopy(self.candidate);last=next(i for i,s in enumerate(c['sourceSections']) if s['province']=='pe')
  endpoint=c['sourceSections'][last]['startVertex'];c['sourceSections']=c['sourceSections'][:last];c['points']=c['points'][:endpoint+1]
  with self.assertRaisesRegex(ValueError,'eight required provinces'):validate_geometry(c,self.sources)
 def test_relabelled_direction_is_rejected(self):
  c=copy.deepcopy(self.candidate);c['sourceSections'][0]['direction']='Both directions'
  with self.assertRaisesRegex(ValueError,'relabelled'):validate_geometry(c,self.sources)
 def test_declared_orientation_must_match_actual_source_vertex_order(self):
  c=copy.deepcopy(self.candidate);c['sourceSections'][0]['reversed']=not c['sourceSections'][0]['reversed']
  with self.assertRaisesRegex(ValueError,'adjacency|orientation'):validate_geometry(c,self.sources)
 def test_source_bend_cannot_be_removed_even_with_recomputed_metres(self):
  from audit_national import GEO
  c=copy.deepcopy(self.candidate);section=next(s for s in c['sourceSections'] if s['endVertex']-s['startVertex']>=4);remove=section['startVertex']+2;c['points'].pop(remove)
  for s in c['sourceSections']:
   if s['startVertex']>=remove:s['startVertex']-=1
   if s['endVertex']>=remove:s['endVertex']-=1
  chainage=0
  for i,p in enumerate(c['points']):
   if i:chainage+=GEO.inv(*c['points'][i-1][:2],*p[:2])[2]
   p[2]=chainage
  for s in c['sourceSections']:s['startChainage']=c['points'][s['startVertex']][2];s['endChainage']=c['points'][s['endVertex']][2]
  with self.assertRaisesRegex(ValueError,'adjacency|orientation'):validate_geometry(c,self.sources)

if __name__=='__main__':unittest.main()
