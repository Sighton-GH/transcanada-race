#!/usr/bin/env python3
"""Acquire native DTM/DSM for a route window or known grade/seam defects."""
import argparse,bisect,concurrent.futures,gzip,hashlib,json,math
from pathlib import Path
import numpy as np
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import shape
from structure_requests import ROOT,GEO,candidate,encode
from sample_structure_elevation import acquire_asset,write_gzip

def merge_intervals(intervals,length):
    result=[]
    for start,end in sorted((max(0,a),min(length,b)) for a,b in intervals):
        if result and start<=result[-1][1]:result[-1][1]=max(end,result[-1][1])
        else:result.append([start,end])
    return result

def defect_intervals(profiles):
    intervals=[];defects=[]
    for p in profiles['profiles']:
        if p['evidenceClass']!='MRDEM_GROUND_RECONSTRUCTION' or not p['numericCandidateAvailable']:continue
        a=np.asarray(p['samples']);g=np.abs(np.diff(a[:,3])/np.diff(a[:,2]))
        for ix in np.flatnonzero(g>.15):
            lo,hi=float(a[ix,2]),float(a[ix+1,2]);intervals.append([lo-160,hi+160]);defects.append({'kind':'grade','sourceProfile':p['id'],'startChainage':lo,'endChainage':hi,'maximumAbsoluteGrade':float(g[ix])})
    for seam in profiles['transitionAudits']:
        if seam['status']=='SOURCE_RECONCILIATION_REQUIRED':
            c=seam['chainageMetres'];intervals.append([c-120,c+120]);defects.append({'kind':'profile-seam','chainageMetres':c,'heightDisagreementMetres':seam['verticalDiscontinuityMetres']})
    return intervals,defects

def repair_requests(data,intervals,offsets):
    chainages=[p[2] for p in data['points']];stations=set()
    for lo,hi in intervals:
        count=math.ceil((hi-lo)/4);stations.update(lo+(hi-lo)*i/count for i in range(count+1));stations.update(chainages[bisect.bisect_left(chainages,lo):bisect.bisect_right(chainages,hi)])
    points=[]
    for c in sorted(stations):
        ix=min(len(chainages)-2,max(0,bisect.bisect_right(chainages,c)-1));a,b=data['points'][ix:ix+2];azimuth,_,distance=GEO.inv(*a[:2],*b[:2]);lon,lat,_=GEO.fwd(*a[:2],azimuth,distance*(c-a[2])/(b[2]-a[2]))
        for offset in offsets:
            x,y,_=GEO.fwd(lon,lat,azimuth+90,offset);points.append([c,offset,x,y])
    return points

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--candidate-version',default='ottawa-v2')
    parser.add_argument('--workers',type=int,default=2)
    parser.add_argument('--cache',type=Path,default=ROOT.parent/'transcanada-geodata-cache/hrdem-structures')
    parser.add_argument('--interval',type=float,nargs=2,metavar=('START_M','END_M'),
                        help='Acquire a route window at canonical chainage (at most 25,000 m)')
    parser.add_argument('--output',type=Path,help='Separate .json.gz result for --interval')
    args=parser.parse_args()
    cache=args.cache.resolve()
    if cache==ROOT or (ROOT in cache.parents and cache!=ROOT/'artifacts/temp' and ROOT/'artifacts/temp' not in cache.parents):
        parser.error('--cache must be outside the repo or inside artifacts/temp/')
    data,digest=candidate(args.candidate_version);suffix='-'+args.candidate_version
    length=data['points'][-1][2]
    if args.interval:
        lo,hi=args.interval
        if not 0<=lo<hi<=length or hi-lo>25_000:
            parser.error('--interval must be a nonempty window no longer than 25,000 m within the candidate')
        if not args.output or not args.output.name.endswith('.json.gz'):
            parser.error('--interval requires a separate --output ending in .json.gz')
        path=args.output.resolve()
        progress=path.with_suffix('.progress.json')
        if (path.exists() or progress.exists() or not path.parent.is_dir()
                or (ROOT in path.parents and ROOT/'artifacts/temp' not in path.parents)):
            parser.error('--output must be a new file in an existing directory outside the repo or inside artifacts/temp/')
        intervals=[[lo,hi]];defects=[];offsets=list(range(-10,11,2));profile_digest=None
    else:
        if args.output:
            parser.error('--output requires --interval')
        profile_path=ROOT/'assets/geodata'/('national-road-profile-candidates'+suffix+'.json.gz')
        profile_raw=gzip.decompress(profile_path.read_bytes());profiles=json.loads(profile_raw)
        if profiles['candidateContentSha256']!=digest:raise ValueError('Repair input candidate mismatch')
        profile_digest=hashlib.sha256(profile_raw).hexdigest()
        intervals,defects=defect_intervals(profiles)
        intervals=merge_intervals(intervals,length);offsets=[-2,-1,0,1,2]
        path=ROOT/'assets/geodata'/('national-road-repair-observations'+suffix+'.json.gz')
        progress=ROOT/'assets/geodata'/('national-road-repair-progress'+suffix+'.json')
    points=repair_requests(data,intervals,offsets)
    coordinates=np.array([p[2:4] for p in points]);lon,lat=Transformer.from_crs(4617,4326,always_xy=True).transform(coordinates[:,0],coordinates[:,1]);catalogue_raw=gzip.decompress((ROOT/'assets/geodata/hrdem-mosaic-catalogue-source.json.gz').read_bytes());catalogue=json.loads(catalogue_raw);assigned=np.full(len(points),-1);jobs=[]
    for i,item in enumerate(sorted(catalogue['features'],key=lambda item:item['id'])):
        selected=np.flatnonzero(contains_xy(shape(item['geometry']),lon,lat)&(assigned<0))
        if not len(selected):continue
        assigned[selected]=i
        for kind in ['dtm','dsm']:jobs.append((item,kind,selected))
    if np.any(assigned<0):raise ValueError('Some repair locations lack a native catalogue tile')
    print('Targeted source reads:',len(intervals),'intervals;',sum(b-a for a,b in intervals)/1000,'km;',len(points),'requests;',len(jobs),'assets',flush=True)
    heights={'dtm':np.full(len(points),np.nan),'dsm':np.full(len(points),np.nan)};records=[];errors=[]
    def save():progress.write_bytes(encode({'schemaVersion':1,'candidateContentSha256':digest,'profileInputContentSha256':profile_digest,'sourceAssetsNeeded':len(jobs),'sourceAssetsCompleted':len(records),'errors':errors,'acquisitionComplete':len(records)==len(jobs),'roadSurfaceVerified':False,'productionReady':False}))
    save()
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1,min(3,args.workers))) as pool:
        futures={pool.submit(acquire_asset,item,kind,indexes,coordinates,cache):(item['id'],kind) for item,kind,indexes in jobs}
        for future in concurrent.futures.as_completed(futures):
            item,kind=futures[future]
            try:
                indexes,values,metadata=future.result();heights[kind][indexes]=values;records.append(metadata);print('Repair source',item,kind,metadata['validSamples'],'/',metadata['requestedSamples'],'valid; assets',len(records),'/',len(jobs),flush=True)
            except Exception as error:errors.append({'itemId':item,'kind':kind,'error':str(error)});print('Unresolved repair source',item,kind,str(error),flush=True)
            save()
    samples=[p+[float(heights[kind][i]) if np.isfinite(heights[kind][i]) else None for kind in ['dtm','dsm']] for i,p in enumerate(points)]
    result={'schemaVersion':1,'kind':'native-route-window-observations' if args.interval else 'targeted-native-road-defect-observations','candidateContentSha256':digest,'inputProfileContentSha256':profile_digest,'catalogueContentSha256':hashlib.sha256(catalogue_raw).hexdigest(),'acquisitionComplete':len(records)==len(jobs),'productionReady':False,'roadSurfaceVerified':False,'maximumLongitudinalSpacingMetres':4,'lateralOffsetsMetres':offsets,'horizontalCRS':'EPSG:4617','verticalDatum':'CGVD2013 orthometric metres','sampleFields':['canonicalChainageMetres','lateralOffsetMetres','longitude','latitude','dtmCGVD2013Metres','dsmCGVD2013Metres'],'defects':defects,'sourceIntervals':intervals,'sourceIntervalLengthMetres':sum(b-a for a,b in intervals),'observations':samples,'sources':sorted(records,key=lambda x:(x['itemId'],x['kind'])),'errors':errors,'unavailableDTMSamples':int(np.isnan(heights['dtm']).sum()),'unavailableDSMSamples':int(np.isnan(heights['dsm']).sum()),'license':'https://open.canada.ca/en/open-government-licence-canada','attribution':'Natural Resources Canada, CanElevation HRDEM Mosaic1m. Contains information licensed under the Open Government Licence – Canada.','limitations':['DSM values may be an occluding object or roof; DTM is not a bridge deck.','These source observations must be reconciled with the original source structures and uncertainty before use as a road surface.']}
    write_gzip(path,encode(result))
    print('Preserved targeted source evidence:',path.stat().st_size,'bytes;',result['unavailableDTMSamples'],'DTM missing;',result['unavailableDSMSamples'],'DSM missing',flush=True)
    if args.interval and (errors or result['unavailableDTMSamples'] or result['unavailableDSMSamples']):
        raise SystemExit('Incomplete interval observations; see the retained output for the missing samples')

if __name__=='__main__':main()
