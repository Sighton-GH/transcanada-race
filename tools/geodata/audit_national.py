#!/usr/bin/env python3
"""Independent acquisition/topology audit. Does not certify a playable world."""
import collections,gzip,hashlib,json,pathlib
import numpy as np
from pyproj import Geod

ROOT=pathlib.Path(__file__).resolve().parents[2]
GEO=Geod(ellps='GRS80')
BRIDGE_IDS={'NRN_NB_15_0_ROADSEG:727875cc66134cfbbbb80805711994ab:27069:0','NRN_PE_22_1_ROADSEG:863f1513bba04eb48f3445ace2cda88e:6291:0'}

def load(name):
 p=ROOT/'assets/geodata'/name
 return json.loads(p.read_bytes() if p.exists() else gzip.decompress(p.with_suffix(p.suffix+'.gz').read_bytes()))

def validate_geometry(candidate,sources):
 points=np.array(candidate['points'],dtype=float)
 if len(points)<2 or points.shape[1]!=3 or not np.isfinite(points).all():raise ValueError('Nonfinite or missing candidate geometry')
 if np.any(np.abs(points[:,0])>180) or np.any(np.abs(points[:,1])>90):raise ValueError('Invalid geographic coordinates')
 if points[0,2]!=0 or np.any(np.diff(points[:,2])<=0):raise ValueError('Nonmonotonic chainage')
 distances=GEO.inv(points[:-1,0],points[:-1,1],points[1:,0],points[1:,1])[2]
 error=np.abs(distances-np.diff(points[:,2]))
 if np.max(error)>.001:raise ValueError('Geographic scale differs from canonical chainage')
 sections=candidate['sourceSections'];provinces=[];last_end=0;unknown=0;opposing=0;corrections=[];cache={};structures=collections.Counter()
 for s in sections:
  if s['sourceId'] not in sources:raise ValueError('Unknown source identifier')
  a,b=s['startVertex'],s['endVertex']
  if a!=last_end or b<=a or b>=len(points):raise ValueError('Uncovered or overlapping source section')
  if abs(s['startChainage']-points[a,2])>.001 or abs(s['endChainage']-points[b,2])>.001:raise ValueError('Stale source section chainage')
  last_end=b
  source=sources[s['sourceId']];co=source['coordinates']
  if s['sourceId'] not in cache:cache[s['sourceId']]={tuple(round(v,7) for v in p[:2]) for p in co}
  observed=cache[s['sourceId']]
  for index in range(a,b+1):
   p=points[index]
   if tuple(round(v,7) for v in p[:2]) in observed:continue
   if index not in [a,b]:raise ValueError('Invented interior source vertex')
   original=np.array(co,dtype=float)
   nearest=min(GEO.inv(np.repeat(p[0],len(co)),np.repeat(p[1],len(co)),original[:,0],original[:,1])[2])
   if nearest>5.01:raise ValueError('Unexplained source geometry displacement')
   corrections.append(float(nearest))
  direction=source['direction']
  if direction!=s['direction']:raise ValueError('Source direction was relabelled')
  if (direction=='Same direction' and s['reversed']) or (direction=='Opposite direction' and not s['reversed']):opposing+=b-a
  if direction not in ['Same direction','Opposite direction','Both directions']:unknown+=b-a
  if not provinces or provinces[-1]!=s['province']:provinces.append(s['province'])
  structures[s.get('structure','Unknown')]+=1
 if last_end!=len(points)-1:raise ValueError('Missing final source section')
 if provinces!=['bc','ab','sk','mb','on','qc','nb','pe']:raise ValueError('Candidate does not traverse the eight required provinces in order')
 if sections[-1]['province']!='pe' or points[-1,0]<-63.71 or points[-1,1]<46.24:raise ValueError('Endpoint is not beyond the Confederation Bridge on PEI')
 bridge_sections=[s for s in sections if s['sourceId'] in BRIDGE_IDS]
 if {s['sourceId'] for s in bridge_sections}!=BRIDGE_IDS:raise ValueError('Incomplete Confederation Bridge crossing')
 for s in bridge_sections:
  source=sources[s['sourceId']]['coordinates']
  first,last=points[s['startVertex']],points[s['endVertex']]
  ends=[source[0],source[-1]]
  if min(GEO.inv(*first[:2],*v[:2])[2] for v in ends)>.02 or min(GEO.inv(*last[:2],*v[:2])[2] for v in ends)>.02:raise ValueError('Partial Confederation Bridge source segment')
 bridge_length=sum(s['endChainage']-s['startChainage'] for s in bridge_sections)
 return {'continuousSourceGeometry':True,'canonicalChainageMetres':float(points[-1,2]),'maxChainageErrorMetres':float(np.max(error)),'maxSourceVertexDisplacementMetres':max(corrections,default=0),'reconciledSourceEndpoints':len(corrections),'provinceOrder':provinces,'knownDirectionContraryEdges':opposing,'unknownDirectionEdges':unknown,'sourceStructureSectionCounts':dict(structures),'confederationBridge':{'sourceIds':sorted(BRIDGE_IDS),'horizontalLengthBetweenSourceStructureEndpointsMetres':bridge_length,'publishedLengthMetres':12900,'publishedSource':'https://www.confederationbridge.com/about-us/','endpointMeasurementDifferenceMetres':bridge_length-12900,'surveyedDeckProfileVerified':False,'endpointDefinitionReconciled':False}}

def main():
 sources={}
 for f in load('national-tch-source.geojson')['features']:sources[f['properties']['sourceId']]={'coordinates':f['geometry']['coordinates'],'direction':f['properties']['TRAFFICDIR']}
 for f in load('manitoba-2024-mainline-source.geojson')['features']:
  co=f['geometry']['coordinates'];parts=[co] if f['geometry']['type']=='LineString' else co
  for i,p in enumerate(parts):sources[f"mb-2024:{f['properties']['OBJECTID']}:{i}"]={'coordinates':p,'direction':'Unknown'}
 candidate=load('national-route-candidate.json');result=validate_geometry(candidate,sources)
 verified_archives=[]
 for entry in load('source-archives.json')['archives']:
  p=ROOT/entry['path'];data=p.read_bytes();raw=gzip.decompress(data)
  if len(data)!=entry['bytes'] or hashlib.sha256(data).hexdigest()!=entry['sha256'] or len(raw)!=entry['originalBytes'] or hashlib.sha256(raw).hexdigest()!=entry['originalSha256']:raise ValueError('Source archive integrity failure')
  if data[4:8]!=b'\x00\x00\x00\x00':raise ValueError('Source archive timestamp is not deterministic')
  verified_archives.append(entry['path'])
 result.update(schemaVersion=1,scope='Source acquisition and centreline topology only; not gameplay, lane, structure, town or rendering acceptance',fullRouteComplete=False,verifiedForProduction=False,sourceArchivesVerified=verified_archives,releaseGates={'G02':'OPEN','G03':'OPEN','G04':'OPEN','G22':'OPEN','G24':'OPEN'},remaining=['Unknown source traffic directions require independent verification.','All grade-separated junctions and lane connections need verification.','Confederation Bridge published length endpoints and actual deck heights need validation.','No full route terrain/scenery/structure/collision packages or whole-town playable coverage.','No full route simulation traversal or regional visual acceptance.'])
 target=ROOT/'assets/geodata/national-audit-report.json';target.write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps(result,indent=2))
if __name__=='__main__':main()
