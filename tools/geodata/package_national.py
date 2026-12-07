#!/usr/bin/env python3
"""Package full-scale geographic build inputs with explicit publication blockers.

These are offline build tiles. They deliberately do not use the runtime RoutePackage
schema: terrain observations cannot accidentally become driveable bridge decks.
"""
import bisect,gzip,hashlib,io,json,math,pathlib,argparse
import numpy as np
from pyproj import Geod
from route_inputs import densify
from vertical import VerticalTransform

ROOT=pathlib.Path(__file__).resolve().parents[2]
FOLDER=ROOT/'assets/geodata/national-packages'
GEO=Geod(ellps='GRS80')

def encode(data):return (json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n').encode()
def write_package(data):
 raw=encode(data);buffer=io.BytesIO()
 with gzip.GzipFile(filename='',fileobj=buffer,mode='wb',mtime=0,compresslevel=9) as output:output.write(raw)
 compressed=buffer.getvalue();digest=hashlib.sha256(compressed).hexdigest();path=FOLDER/f'route-{digest[:20]}.json.gz';path.write_bytes(compressed)
 return {'path':str(path.relative_to(ROOT)),'sha256':digest,'bytes':len(compressed),'contentSha256':hashlib.sha256(raw).hexdigest(),'contentBytes':len(raw),'encoding':'gzip'}

def main():
 global FOLDER
 parser=argparse.ArgumentParser();parser.add_argument('--candidate-version',default='');args=parser.parse_args()
 if args.candidate_version and not all(c.isalnum() or c=='-' for c in args.candidate_version):raise ValueError('Invalid candidate version')
 suffix='-'+args.candidate_version if args.candidate_version else '';FOLDER=ROOT/'assets/geodata'/('national-packages'+suffix)
 FOLDER.mkdir(parents=True,exist_ok=True)
 candidate_bytes=gzip.decompress((ROOT/'assets/geodata'/('national-route-candidate'+suffix+'.json.gz')).read_bytes());candidate=json.loads(candidate_bytes);candidate_hash=hashlib.sha256(candidate_bytes).hexdigest()
 elevation_bytes=gzip.decompress((ROOT/'assets/geodata'/('national-elevation-samples'+suffix+'.json.gz')).read_bytes());elevation=json.loads(elevation_bytes)
 if elevation['candidateContentSha256']!=candidate_hash or not elevation['acquisitionComplete'] or elevation['missingSamples'] or elevation.get('sampleSpacingMaximumMetres',math.inf)>30:raise ValueError('Missing or mismatched native-resolution elevation observations')
 raw_points=candidate['points'];length=raw_points[-1][2];boundaries=[float(v) for v in range(0,math.ceil(length),25000)]+[length]
 points=densify(raw_points,12);source_chainages=[p[2] for p in raw_points];existing={p[2] for p in points}
 for c in boundaries:
  if c in existing:continue
  index=bisect.bisect_right(source_chainages,c)-1;a,b=raw_points[index:index+2];az,_,distance=GEO.inv(*a[:2],*b[:2]);lon,lat,_=GEO.fwd(*a[:2],az,distance*(c-a[2])/(b[2]-a[2]));points.append([lon,lat,c])
 points.sort(key=lambda p:p[2]);points=np.array(points);observations=np.array(elevation['samples']);heights=np.interp(points[:,2],observations[:,5],observations[:,0]);vertical=VerticalTransform();lon,lat,h=vertical.convert(points[:,0],points[:,1],heights)
 # No fabricated road height: this column is intentionally null until the road and
 # structure reconstruction/verification stage supplies an authoritative surface.
 samples=[[float(lon[i]),float(lat[i]),float(points[i,2]),float(heights[i]),float(h[i]),None] for i in range(len(points))]
 profile_path=ROOT/'assets/geodata'/('national-road-profile-candidates'+suffix+'.json.gz');profile_data=None;profile_candidates=None;profile_source=None
 if profile_path.exists():
  profile_compressed=profile_path.read_bytes();profile_bytes=gzip.decompress(profile_compressed);profile_data=json.loads(profile_bytes)
  if profile_data['candidateContentSha256']!=candidate_hash or profile_data['productionReady'] or profile_data['roadSurfaceVerified']:raise ValueError('Mismatched or incorrectly promoted candidate road profiles')
  profile_candidates=[[None,None,None] for _ in samples]
  for profile_index,profile in enumerate(profile_data['profiles']):
   a=np.searchsorted(points[:,2],profile['startChainage']);b=np.searchsorted(points[:,2],profile['endChainage'],side='right' if profile_index==len(profile_data['profiles'])-1 else 'left')
   if profile['numericCandidateAvailable']:
    values=np.asarray(profile['samples']);proposal_h=np.interp(points[a:b,2],values[:,2],values[:,3]);proposal_ellipsoid=np.interp(points[a:b,2],values[:,2],values[:,4])
    for j in range(a,b):profile_candidates[j]=[profile_index,float(proposal_h[j-a]),float(proposal_ellipsoid[j-a])]
   else:
    for j in range(a,b):profile_candidates[j]=[profile_index,None,None]
  if any(sample[0] is None for sample in profile_candidates):raise ValueError('Candidate profile coverage hole')
  profile_source={'path':str(profile_path.relative_to(ROOT)),'sha256':hashlib.sha256(profile_compressed).hexdigest(),'contentSha256':hashlib.sha256(profile_bytes).hexdigest(),'bytes':len(profile_compressed),'roadSurfaceVerified':False,'productionReady':False}
 chainages=points[:,2].tolist();tiles=[];structures=[];unknown_direction=[]
 for index,(start,end) in enumerate(zip(boundaries,boundaries[1:])):
  first=bisect.bisect_left(chainages,start);last=bisect.bisect_right(chainages,end);sections=[]
  for section in candidate['sourceSections']:
   if section['endChainage']<=start or section['startChainage']>=end:continue
   section={**section,'startChainage':max(start,section['startChainage']),'endChainage':min(end,section['endChainage'])}
   section.pop('startVertex');section.pop('endVertex');sections.append(section)
  blockers=['Independent lane/direction/junction verification','Source-supported road grade reconstruction','Road/terrain/structure collision installation','Regional scenery and visual acceptance','Whole included town networks']
  structural=[section for section in sections if section['structure'] not in ['None','Unknown']]
  if structural:blockers.append('Bridge/tunnel/snowshed deck or covered-road profiles')
  data={'schemaVersion':1,'kind':'unverified-geographic-build-tile','id':f'canada-{index:04d}','fullRouteComplete':False,'productionReady':False,'collisionReady':False,'roadSurfaceReady':False,'startChainage':start,'endChainage':end,'candidateContentSha256':candidate_hash,'coordinateReferenceSystem':'EPSG:4979 WGS84 geographic 3D; source canonical chainage in GRS80 metres','heightDatum':'Ground observation converted from CGVD2013(CGG2013a) to WGS84 ellipsoidal height; road surface unresolved','sampleFields':['longitude','latitude','canonicalChainageMetres','groundCGVD2013Metres','groundWGS84EllipsoidalMetres','roadSurfaceWGS84EllipsoidalMetres'],'samples':samples[first:last],'sourceSections':sections,'groundInterpolation':'MRDEM native30m observations at <=30m route spacing, linearly interpolated by canonical chainage; never a surveyed road/deck height','maximumGeometrySpacingMetres':12,'blockers':blockers}
  if profile_data is not None:
   spans=[{'profileIndex':i,'id':p['id'],'startChainage':max(start,p['startChainage']),'endChainage':min(end,p['endChainage']),'evidenceClass':p['evidenceClass'],'numericCandidateAvailable':p['numericCandidateAvailable'],'numericalSanityPassed':p['numericalSanityPassed'],'status':p['status'],'roadSurfaceVerified':False,'blockingReasons':p['blockingReasons']} for i,p in enumerate(profile_data['profiles']) if p['endChainage']>start and p['startChainage']<end]
   data['reconstructionCandidates']={'productionReady':False,'roadSurfaceVerified':False,'profileSource':profile_source,'sampleFields':['sourceProfileIndex','candidateCGVD2013Metres','candidateWGS84EllipsoidalMetres'],'samples':profile_candidates[first:last],'profileSpans':spans,'transitionAudits':[t for t in profile_data['transitionAudits'] if start<=t['chainageMetres']<=end],'policy':'Numeric reconstruction candidates are separate from verified road samples. Reject production use while any profile, transition, alignment, collision or visual gate is unresolved.'}
  package=write_package(data);tiles.append({'id':data['id'],'startChainage':start,'endChainage':end,'sampleCount':last-first,'sourceSectionCount':len(sections),'productionReady':False,'collisionReady':False,**package})
  structures.extend({'tileId':data['id'],**section} for section in structural)
  unknown_direction.extend({'tileId':data['id'],'sourceId':section['sourceId'],'startChainage':section['startChainage'],'endChainage':section['endChainage']} for section in sections if section['direction']=='Unknown')
  if index%25==0:print('Packaged',index+1,'of',len(boundaries)-1,flush=True)
 checkpoint_chainages=[c for c in boundaries[1:-1] if c%25000==0]
 checkpoints=[]
 for c in checkpoint_chainages:
  index=bisect.bisect_left(chainages,c);point=samples[index]
  checkpoints.append({'id':f'chainage-{int(c):07d}','chainageMetres':c,'longitude':point[0],'latitude':point[1],'recoverySurfaceVerified':False,'recoverySnapshotVerified':False})
 manifest={'schemaVersion':1,'kind':'unverified-national-geographic-build-manifest','fullRouteComplete':False,'productionReady':False,'publicRuntimeManifest':False,'canonicalLengthMetres':length,'candidateContentSha256':candidate_hash,'elevationContentSha256':hashlib.sha256(elevation_bytes).hexdigest(),'tileChainageMetres':25000,'maximumGeometrySpacingMetres':12,'tileCount':len(tiles),'totalPackageBytes':sum(t['bytes'] for t in tiles),'tiles':tiles,'checkpointSpacingMetres':25000,'checkpoints':checkpoints,'structureSectionCount':len(structures),'unknownDirectionSectionCount':len(unknown_direction),'verticalTransformation':vertical.provenance(),'attribution':candidate['attribution']+elevation['attribution'],'publicationPolicy':'Do not copy these tiles to runtime RoutePackage or assert complete-world coverage until every required road/structure/collision/town/visual gate is verified.'}
 if profile_source:manifest.update(candidateVersion=args.candidate_version,roadProfileCandidateSource=profile_source)
 (FOLDER/'manifest.json').write_bytes(encode(manifest));(FOLDER/'structure-worklist.json').write_bytes(encode({'schemaVersion':1,'productionReady':False,'sections':structures}));(FOLDER/'unknown-direction-worklist.json').write_bytes(encode({'schemaVersion':1,'productionReady':False,'sections':unknown_direction}))
 print('Complete build package set:',len(tiles),'tiles',len(checkpoints),'scheduled checkpoints',manifest['totalPackageBytes'],'compressed bytes; all publication gates remain closed',flush=True)
if __name__=='__main__':main()
