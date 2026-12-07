#!/usr/bin/env python3
"""Deterministic source-supported road-profile candidates with fail-closed gates.

Ground-derived road reconstruction, exposed DSM bridge candidates, and linear
portal reconstruction are different evidence classes. A numeric candidate is
never automatically a verified road deck. Missing/occluded sources stay blocked.
"""
import argparse, bisect, collections, gzip, hashlib, io, json, math
import numpy as np
from structure_requests import ROOT, candidate, encode
from vertical import VerticalTransform

def smooth_profile(chainage,heights,median_radius=22.5,regression_radius=20.):
    """Fixed metre windows preserve scale and avoid index-dependent filtering."""
    x=np.asarray(chainage,dtype=float);y=np.asarray(heights,dtype=float)
    if len(x)!=len(y) or len(x)<2 or not np.isfinite(y).all() or np.any(np.diff(x)<=0):raise ValueError('Invalid observations for a road profile')
    median=np.empty_like(y)
    for i,c in enumerate(x):median[i]=np.median(y[np.searchsorted(x,c-median_radius):np.searchsorted(x,c+median_radius,side='right')])
    result=np.empty_like(y)
    for i,c in enumerate(x):
        a=np.searchsorted(x,c-regression_radius);b=np.searchsorted(x,c+regression_radius,side='right');dx=x[a:b]-c;dy=median[a:b];weight=np.maximum(.05,1-np.abs(dx)/regression_radius)
        s0=weight.sum();s1=np.dot(weight,dx);s2=np.dot(weight,dx*dx);t0=np.dot(weight,dy);t1=np.dot(weight,dx*dy);det=s0*s2-s1*s1
        result[i]=(t0*s2-t1*s1)/det if det>1e-10 else t0/s0
    return result

def validate_profile_samples(samples,maximum_grade=.15):
    if len(samples)<2:raise ValueError('Missing profile samples')
    a=np.asarray(samples,dtype=float)
    if a.ndim!=2 or a.shape[1]!=5 or not np.isfinite(a).all():raise ValueError('Nonfinite profile sample')
    if np.any(np.diff(a[:,2])<=0):raise ValueError('Profile chainage is not increasing')
    if np.any(np.abs(a[:,0])>180) or np.any(np.abs(a[:,1])>90) or np.any(a[:,3]<-100) or np.any(a[:,3]>6000):raise ValueError('Profile coordinate/height unit range failure')
    if np.max(np.abs(a[:,4]-a[:,3]))>100:raise ValueError('Profile vertical datum units are inconsistent')
    grades=np.diff(a[:,3])/np.diff(a[:,2]);maximum=float(np.max(np.abs(grades)))
    if maximum>maximum_grade:raise ValueError('Profile grade exceeds signed ascent/descent limit')
    return {'maximumAbsoluteGrade':maximum,'maximumAscentGrade':float(np.max(grades)),'minimumDescentGrade':float(np.min(grades)),'samples':len(samples)}

def validate_intervals(profiles,length):
    previous=0.
    for profile in profiles:
        if abs(profile['startChainage']-previous)>1e-5 or profile['endChainage']<=profile['startChainage']:raise ValueError('Road profiles contain a gap or overlap')
        if profile['numericCandidateAvailable']:
            points=profile['samples']
            if not points or abs(points[0][2]-profile['startChainage'])>1e-5 or abs(points[-1][2]-profile['endChainage'])>1e-5:raise ValueError('Numeric road profile omits a source endpoint')
        elif profile['samples']:raise ValueError('Blocked profile exposes a substituted drivable surface')
        if profile['roadSurfaceVerified'] or profile['productionReady']:raise ValueError('Unverified numeric profile cannot promote itself to production')
        previous=profile['endChainage']
    if abs(previous-length)>1e-5:raise ValueError('Road profiles omit the canonical endpoint')

def route_groups(data):
    result=[]
    for section in data['sourceSections']:
        kind=section['structure']
        if result and result[-1]['structure']==kind and abs(result[-1]['endChainage']-section['startChainage'])<1e-5:
            group=result[-1];group['endChainage']=section['endChainage'];group['endVertex']=section['endVertex'];group['sourceIds'].append(section['sourceId'])
        else:
            group={key:section[key] for key in ['structure','startChainage','endChainage','startVertex','endVertex']};group['sourceIds']=[section['sourceId']];result.append(group)
    for group in result:group['id']='profile-'+hashlib.sha256('|'.join(group['sourceIds']).encode()).hexdigest()[:20]
    return result

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--candidate-version',default='ottawa-v2');args=parser.parse_args();suffix='-'+args.candidate_version if args.candidate_version else ''
    data,digest=candidate(args.candidate_version);elevation_raw=gzip.decompress((ROOT/'assets/geodata'/('national-elevation-samples'+suffix+'.json.gz')).read_bytes());elevation=json.loads(elevation_raw)
    observation_raw=gzip.decompress((ROOT/'assets/geodata'/('national-structure-observations'+suffix+'.json.gz')).read_bytes());observations=json.loads(observation_raw)
    if any(value['candidateContentSha256']!=digest or not value['acquisitionComplete'] for value in [elevation,observations]):raise ValueError('Mismatched or incomplete source observations')
    source_points=np.asarray(data['points']);terrain=np.asarray(elevation['samples']);terrain_chainages=terrain[:,5];source_chainages=source_points[:,2];by_source={};vertical=VerticalTransform();profiles=[];statistics=collections.Counter()
    for group in observations['structures']:
        for source_id in group['sourceIds']:by_source[source_id]=group
    def transformed(lon,lat,c,h):
        outlon,outlat,ellipsoid=vertical.convert(lon,lat,h)
        return [[float(outlon[i]),float(outlat[i]),float(c[i]),float(h[i]),float(ellipsoid[i])] for i in range(len(c))]
    for group in route_groups(data):
        start,end=group['startChainage'],group['endChainage'];kind=group['structure'];profile={key:value for key,value in group.items() if key not in ['startVertex','endVertex']}
        profile.update(numericCandidateAvailable=False,roadSurfaceVerified=False,productionReady=False,samples=[],blockingReasons=[],qualityMetrics={})
        if kind=='None':
            a=np.searchsorted(terrain_chainages,start);b=np.searchsorted(terrain_chainages,end,side='right');records=terrain[a:b]
            if len(records)<2 or np.any(~np.isfinite(records)) or abs(records[0,5]-start)>1e-5 or abs(records[-1,5]-end)>1e-5:raise ValueError('Ordinary road ground observations omit source endpoints')
            chainage=records[:,5];raw_height=records[:,0];height=smooth_profile(chainage,raw_height)
            # Ground samples are already WGS84; use the preserved geoid/Helmert
            # difference at each original observation, never re-transform WGS
            # coordinates as if they were NAD83 source values.
            samples=[[float(row[3]),float(row[4]),float(row[5]),float(height[i]),float(row[1]+height[i]-row[0])] for i,row in enumerate(records)]
            profile.update(evidenceClass='MRDEM_GROUND_RECONSTRUCTION',numericCandidateAvailable=True,samples=samples)
            profile['qualityMetrics']['maximumFilterChangeMetres']=float(np.max(np.abs(height-raw_height)))
        else:
            request_groups={by_source[source_id]['id']:by_source[source_id] for source_id in group['sourceIds']};locations={}
            for request_group in request_groups.values():
                for row in observations['observations'][request_group['requestStart']:request_group['requestEnd']]:
                    key=(row[1],row[2]);old=locations.get(key)
                    if old is not None and old[3:]!=row[3:]:raise ValueError('Contradictory duplicate structure observations')
                    locations[key]=row
            stations=sorted({c for c,_ in locations});center=[locations[(c,0.)] for c in stations];c=np.array(stations);lon=np.array([r[3] for r in center]);lat=np.array([r[4] for r in center]);inside=(c>=start-1e-6)&(c<=end+1e-6)
            dtm=[];dsm=[];spread=[]
            for chainage in stations:
                q=[locations[(chainage,offset)] for offset in [-2.,-1.,0.,1.,2.]]
                dtm.append(float(np.median([r[5] for r in q])) if all(r[5] is not None for r in q) else math.nan)
                dsm.append(float(np.median([r[6] for r in q])) if all(r[6] is not None for r in q) else math.nan)
                spread.append(max(r[6] for r in q)-min(r[6] for r in q) if all(r[6] is not None for r in q) else math.nan)
            dtm=np.array(dtm);dsm=np.array(dsm);spread=np.array(spread)
            profile['qualityMetrics'].update(centerStations=int(inside.sum()),observedDSMStations=int(np.isfinite(dsm[inside]).sum()),observedDTMStations=int(np.isfinite(dtm[inside]).sum()))
            if kind in ['Bridge','Bridge unknown']:
                profile['evidenceClass']='HRDEM_DSM_EXPOSED_SURFACE_RECONSTRUCTION'
                if not np.isfinite(dsm).all():profile['blockingReasons'].append('Missing native1m exposed-surface observations; no terrain/water substitution')
                else:
                    height=smooth_profile(c,dsm);samples=transformed(lon[inside],lat[inside],c[inside],height[inside]);profile.update(samples=samples,numericCandidateAvailable=True)
                    profile['qualityMetrics'].update(maximumFilterChangeMetres=float(np.max(np.abs(height[inside]-dsm[inside]))),maximumLateralDSMSpreadMetres=float(np.max(spread[inside])),lateralDSMSpread95PercentileMetres=float(np.quantile(spread[inside],.95)))
                    if profile['qualityMetrics']['lateralDSMSpread95PercentileMetres']>3:profile['blockingReasons'].append('Lateral visible-surface disagreement suggests occlusion or centreline misalignment')
                    valid=np.isfinite(dtm[inside]);difference=height[inside][valid]-dtm[inside][valid]
                    if len(difference):
                        profile['qualityMetrics']['minimumCandidateAboveDTMMetres']=float(difference.min())
                        if difference.min() < -2:profile['blockingReasons'].append('Candidate deck lies below observed ground by over2m')
                    if kind=='Bridge unknown':profile['blockingReasons'].append('Original source structure classification remains unknown')
            elif kind in ['Tunnel','Snowshed']:
                profile['evidenceClass']='OUTSIDE_PORTAL_ANCHOR_LINEAR_RECONSTRUCTION'
                before=np.flatnonzero((c<start)&np.isfinite(dtm));after=np.flatnonzero((c>end)&np.isfinite(dtm))
                if len(before)<2 or len(after)<2:profile['blockingReasons'].append('Missing observed outside-portal road-ground anchors; roof is not a floor')
                else:
                    # Portal support is a transparent reconstruction hypothesis;
                    # source DTM/DSM cannot measure an occluded floor directly.
                    left,right=before[-1],after[0];slope=(dtm[right]-dtm[left])/(c[right]-c[left]);height=dtm[left]+(c-c[left])*slope;samples=transformed(lon[inside],lat[inside],c[inside],height[inside]);profile.update(samples=samples,numericCandidateAvailable=True)
                    profile['portalAnchors']=[{'chainageMetres':float(c[i]),'groundCGVD2013Metres':float(dtm[i]),'basis':'Actual five-wide native1m DTM observations outside source structure interval'} for i in [left,right]]
                    interior=inside&(c>start+8)&(c<end-8)&np.isfinite(dsm)
                    if interior.any():
                        clearance=dsm[interior]-height[interior];profile['qualityMetrics']['minimumObservedRoofMinusCandidateFloorMetres']=float(clearance.min())
                        if clearance.min()<3:profile['blockingReasons'].append('Observed roof/top surface does not establish3m clearance above candidate floor')
                    profile['blockingReasons'].append('Occluded road-floor grade and tunnel/snow-shed clearance require independent engineering evidence')
            else:profile['evidenceClass']='UNRESOLVED_SOURCE_STRUCTURE';profile['blockingReasons'].append('Unresolved source structure kind')
        if profile['numericCandidateAvailable']:
            try:profile['qualityMetrics'].update(validate_profile_samples(profile['samples']));profile['numericalSanityPassed']=True
            except ValueError as error:profile['numericalSanityPassed']=False;profile['blockingReasons'].append(str(error))
        else:profile['numericalSanityPassed']=False
        profile['status']='CANDIDATE_REQUIRES_INDEPENDENT_VERIFICATION' if profile['numericCandidateAvailable'] and not profile['blockingReasons'] else 'BLOCKED'
        statistics[profile['evidenceClass']+':'+profile['status']]+=1;profiles.append(profile)
    validate_intervals(profiles,data['points'][-1][2]);transitions=[]
    for a,b in zip(profiles,profiles[1:]):
        if not a['numericCandidateAvailable'] or not b['numericCandidateAvailable']:
            transitions.append({'chainageMetres':a['endChainage'],'from':a['id'],'to':b['id'],'status':'BLOCKED_MISSING_PROFILE'});continue
        delta=b['samples'][0][3]-a['samples'][-1][3]
        transitions.append({'chainageMetres':a['endChainage'],'from':a['id'],'to':b['id'],'verticalDiscontinuityMetres':delta,'status':'SOURCE_RECONCILIATION_REQUIRED' if abs(delta)>.1 else 'CANDIDATE_NUMERIC_CONTINUITY_ONLY'})
    result={'schemaVersion':1,'kind':'unverified-road-profile-candidates','candidateVersion':args.candidate_version,'candidateContentSha256':digest,'groundObservationContentSha256':hashlib.sha256(elevation_raw).hexdigest(),'structureObservationContentSha256':hashlib.sha256(observation_raw).hexdigest(),'fullRouteComplete':False,'productionReady':False,'roadSurfaceVerified':False,'canonicalLengthMetres':data['points'][-1][2],'sampleFields':['WGS84Longitude','WGS84Latitude','canonicalChainageMetres','candidateCGVD2013Metres','candidateWGS84EllipsoidalMetres'],'profiles':profiles,'transitionAudits':transitions,'reconstructionMethod':{'lateralEstimator':'Median of5 source observations at lateral offsets -2,-1,0,1,2 metres for structures','medianWindowMetres':45,'weightedLinearRegressionRadiusMetres':20,'maximumSanityGrade':.15,'gradeRule':'Engineering outlier rejection only, not an assertion that a source highway has this design limit','coveredRoad':'Linear hypothesis between actual observed outside-portal ground anchors; always independently blocked until floor/clearance evidence exists','missingDataRule':'Never replace missing surface data with zero, water, ground under a bridge, or a roof over a road'},'verticalTransformation':vertical.provenance(),'remaining':['Independently verify NRN horizontal alignment, exposed deck identification, occluded structure floors and actual road grades.','Resolve every source profile transition; independently processed ground/deck evidence can disagree at endpoints.','Install geometry and collision using the identical final accepted profile; run full-route traversal and visual audits.','All profile numeric candidates remain separate from verified runtime road surfaces.']}
    content=encode(result);buffer=io.BytesIO()
    with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as output:output.write(content)
    path=ROOT/'assets/geodata'/('national-road-profile-candidates'+suffix+'.json.gz');path.write_bytes(buffer.getvalue())
    report={'schemaVersion':1,'candidateContentSha256':digest,'profilesPath':str(path.relative_to(ROOT)),'profilesSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'profilesContentSha256':hashlib.sha256(content).hexdigest(),'bytes':path.stat().st_size,'profileCount':len(profiles),'numericCandidateCount':sum(p['numericCandidateAvailable'] for p in profiles),'numericalSanityPassedCount':sum(p['numericalSanityPassed'] for p in profiles),'candidateUnblockedCount':sum(p['status']=='CANDIDATE_REQUIRES_INDEPENDENT_VERIFICATION' for p in profiles),'missingProfileCount':sum(not p['numericCandidateAvailable'] for p in profiles),'numericCandidateLengthMetres':sum(p['endChainage']-p['startChainage'] for p in profiles if p['numericCandidateAvailable']),'sourceTransitionReconciliationCount':sum(t['status']=='SOURCE_RECONCILIATION_REQUIRED' for t in transitions),'maximumCandidateVerticalSeamMetres':max((abs(t.get('verticalDiscontinuityMetres',0)) for t in transitions),default=0),'evidenceClassCounts':dict(statistics),'fullRouteComplete':False,'productionReady':False,'roadSurfaceVerified':False,'scope':'Generated profile candidates and numerical/coverage audit only; no automatic production certification'}
    (ROOT/'assets/geodata'/('national-road-profile-report'+suffix+'.json')).write_bytes(encode(report));print(json.dumps(report,indent=2),flush=True)

if __name__=='__main__':main()
