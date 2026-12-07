#!/usr/bin/env python3
"""Refine measured defect neighborhoods with native1m evidence, preserving history.

This builds a new candidate snapshot. Continuity adjustments are bounded by
actual nearby source coverage; unsupported transitions remain openly blocked.
"""
import argparse,copy,gzip,hashlib,json,math
import numpy as np
from structure_requests import ROOT,GEO,candidate,encode
from build_road_profiles import smooth_profile,validate_profile_samples,validate_intervals
from sample_structure_elevation import write_gzip
from vertical import VerticalTransform

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--candidate-version',default='ottawa-v2');args=parser.parse_args();data,digest=candidate(args.candidate_version);suffix='-'+args.candidate_version
    base_bytes=gzip.decompress((ROOT/'assets/geodata'/('national-road-profile-candidates'+suffix+'.json.gz')).read_bytes());base=json.loads(base_bytes)
    repair_bytes=gzip.decompress((ROOT/'assets/geodata'/('national-road-repair-observations'+suffix+'.json.gz')).read_bytes());repair=json.loads(repair_bytes)
    if repair['candidateContentSha256']!=digest or repair['inputProfileContentSha256']!=hashlib.sha256(base_bytes).hexdigest() or not repair['acquisitionComplete']:raise ValueError('Mismatched or incomplete repair source evidence')
    grouped={}
    for row in repair['observations']:grouped.setdefault(row[0],[]).append(row)
    stations=np.asarray(sorted(grouped));values=[]
    for c in stations:
        rows=grouped[c]
        if sorted(r[1] for r in rows)!=[-2,-1,0,1,2]:raise ValueError('Incomplete native lateral sample set')
        values.append([float(np.median([r[k] for r in rows])) if all(r[k] is not None for r in rows) else math.nan for k in [4,5]])
    values=np.asarray(values)
    def native(cs,kind):
        indexes=np.searchsorted(stations,cs);result=np.full(len(cs),np.nan)
        for pos,(c,index) in enumerate(zip(cs,indexes)):
            if index<len(stations) and abs(stations[index]-c)<1e-7:result[pos]=values[index,kind]
            elif 0<index<len(stations) and stations[index]-stations[index-1]<=4.001 and np.isfinite(values[index-1:index+1,kind]).all():
                fraction=(c-stations[index-1])/(stations[index]-stations[index-1]);result[pos]=values[index-1,kind]*(1-fraction)+values[index,kind]*fraction
        return result
    point_array=np.asarray(data['points']);source_cs=point_array[:,2];vertical=VerticalTransform();profiles=copy.deepcopy(base['profiles']);adjustments=[];native_used=0
    for number,profile in enumerate(profiles):
        if profile['evidenceClass']!='MRDEM_GROUND_RECONSTRUCTION':continue
        start,end=profile['startChainage'],profile['endChainage'];old=np.asarray(profile['samples']);a=np.searchsorted(stations,start);b=np.searchsorted(stations,end,side='right');cs=np.unique(np.concatenate([old[:,2],stations[a:b]]));heights=np.interp(cs,old[:,2],old[:,3]);baseline=heights.copy();dtm=native(cs,0);dsm=native(cs,1);valid=np.isfinite(dtm)
        if not valid.any():continue
        # Taper source-resolution changes within the acquired interval instead
        # of adding a step where the deliberate observation window ends.
        weight=np.zeros(len(cs))
        for lo,hi in repair['sourceIntervals']:
            if hi<start or lo>end:continue
            mask=(cs>=lo)&(cs<=hi);weight[mask]=np.maximum(weight[mask],np.minimum(1,np.maximum(0,np.minimum(cs[mask]-lo,hi-cs[mask])/24)))
        weight[~valid]=0;heights[valid]=heights[valid]*(1-weight[valid])+dtm[valid]*weight[valid]
        adjacent=[]
        if number>0:adjacent.append(('start',base['profiles'][number-1]))
        if number+1<len(profiles):adjacent.append(('end',base['profiles'][number+1]))
        for side,neighbor in adjacent:
            boundary=start if side=='start' else end;distance=cs-boundary if side=='start' else boundary-cs;support=(distance>=0)&(distance<=40)
            if neighbor['structure'] in ['Bridge','Bridge unknown'] and neighbor['numericCandidateAvailable']:
                # Source-identified decks may continue beyond a coarse NRN
                # structure endpoint. Actual DSM support is retained and the
                # bounded forty-metre reconstructed approach is disclosed.
                available=support&np.isfinite(dsm);blend=np.maximum(0,1-distance[available]/40);heights[available]=dsm[available]*blend+heights[available]*(1-blend)
            elif neighbor['structure'] in ['Tunnel','Snowshed'] and neighbor['numericCandidateAvailable'] and neighbor.get('portalAnchors'):
                anchor=neighbor['portalAnchors'][1 if side=='start' else 0];inside_support=support&((cs<=anchor['chainageMetres']) if side=='start' else (cs>=anchor['chainageMetres']))
                endpoint=neighbor['samples'][-1 if side=='start' else 0];denominator=anchor['chainageMetres']-boundary
                if abs(denominator)>1e-6:heights[inside_support]=endpoint[3]+(anchor['groundCGVD2013Metres']-endpoint[3])*(cs[inside_support]-boundary)/denominator
        heights=smooth_profile(cs,heights)
        profile_adjustments=[]
        for side,neighbor in adjacent:
            if not neighbor['numericCandidateAvailable']:continue
            index=0 if side=='start' else len(cs)-1;boundary=start if side=='start' else end;distance=cs-boundary if side=='start' else boundary-cs;support=(distance>=0)&(distance<=40)&(np.isfinite(dtm)|np.isfinite(dsm))
            target=neighbor['samples'][-1 if side=='start' else 0][3];delta=target-heights[index]
            if support.sum()<3 or not support[index] or abs(delta)>3:
                profile_adjustments.append({'side':side,'chainageMetres':boundary,'candidateEndpointDifferenceMetres':delta,'applied':False,'reason':'Insufficient native approach support or correction exceeds3m bound'});continue
            correction_length=min(40,end-start);correction=np.maximum(0,1-distance/correction_length)*delta;correction[(distance<0)|(distance>correction_length)]=0;heights+=correction
            profile_adjustments.append({'side':side,'chainageMetres':boundary,'candidateEndpointDifferenceMetres':delta,'applied':True,'correctionSupportMetres':correction_length,'reason':'Bounded endpoint correction supported by native1m approach observations; neighbor itself remains unverified'})
        ix=np.searchsorted(source_cs,cs,side='right')-1;ix=np.clip(ix,0,len(source_cs)-2);first=point_array[ix];last=point_array[ix+1];azimuth,_,distance=GEO.inv(first[:,0],first[:,1],last[:,0],last[:,1]);lon,lat,_=GEO.fwd(first[:,0],first[:,1],azimuth,distance*(cs-first[:,2])/(last[:,2]-first[:,2]));outlon,outlat,ellipsoid=vertical.convert(lon,lat,heights)
        samples=[[float(outlon[i]),float(outlat[i]),float(cs[i]),float(heights[i]),float(ellipsoid[i])] for i in range(len(cs))]
        used_count=int((valid&(weight>0)).sum())
        profile.update(samples=samples,evidenceClass='MRDEM_AND_TARGETED_HRDEM_GROUND_RECONSTRUCTION',derivedStationsUsingNativeGround=used_count,approachContinuityAdjustments=profile_adjustments)
        profile['blockingReasons']=[r for r in profile['blockingReasons'] if r!='Profile grade exceeds signed ascent/descent limit'];metrics=profile['qualityMetrics'];metrics.update(nativeGroundAvailableStations=int(valid.sum()),derivedStationsUsingNativeGround=used_count,maximumChangeFromPriorCandidateMetres=float(np.max(np.abs(heights-baseline))))
        try:metrics.update(validate_profile_samples(samples));profile['numericalSanityPassed']=True
        except ValueError as error:profile['numericalSanityPassed']=False;profile['blockingReasons'].append(str(error))
        profile['status']='CANDIDATE_REQUIRES_INDEPENDENT_VERIFICATION' if not profile['blockingReasons'] else 'BLOCKED';native_used+=used_count;adjustments.extend(profile_adjustments)
    validate_intervals(profiles,data['points'][-1][2]);transitions=[]
    for a,b in zip(profiles,profiles[1:]):
        if not a['numericCandidateAvailable'] or not b['numericCandidateAvailable']:transitions.append({'chainageMetres':a['endChainage'],'from':a['id'],'to':b['id'],'status':'BLOCKED_MISSING_PROFILE'});continue
        delta=b['samples'][0][3]-a['samples'][-1][3];pa,qa=a['samples'][-2:];pb,qb=b['samples'][:2];slope_a=(qa[3]-pa[3])/(qa[2]-pa[2]);slope_b=(qb[3]-pb[3])/(qb[2]-pb[2]);grade_jump=slope_b-slope_a
        transitions.append({'chainageMetres':a['endChainage'],'from':a['id'],'to':b['id'],'verticalDiscontinuityMetres':delta,'gradeDiscontinuity':grade_jump,'tangentReviewRequired':abs(grade_jump)>.02,'status':'SOURCE_RECONCILIATION_REQUIRED' if abs(delta)>.1 else 'CANDIDATE_NUMERIC_CONTINUITY_ONLY'})
    refined={**base,'candidateProfileRevision':'native-repair-v1','priorProfileContentSha256':hashlib.sha256(base_bytes).hexdigest(),'repairObservationContentSha256':hashlib.sha256(repair_bytes).hexdigest(),'profiles':profiles,'transitionAudits':transitions,'nativeRepairMethod':{'resolutionTransitionTaperMetres':24,'sourceDeckApproachSupportMetres':40,'maximumPinnedEndpointCorrectionMetres':3,'minimumNativeSupportSamplesForPin':3,'warning':'Continuity is a reconstructed candidate, not independent road/deck verification. Unsupported, occluded and missing surfaces remain blocked.'}}
    output=ROOT/'assets/geodata'/('national-road-profile-candidates'+suffix+'-refined-v1.json.gz');content=encode(refined);write_gzip(output,content)
    def grade_evidence(items):
        edges=0;length=0.
        for p in items:
            if not p['numericCandidateAvailable'] or 'GROUND_RECONSTRUCTION' not in p['evidenceClass']:continue
            a=np.asarray(p['samples']);ds=np.diff(a[:,2]);bad=np.abs(np.diff(a[:,3])/ds)>.15;edges+=int(bad.sum());length+=float(ds[bad].sum())
        return {'badEdges':edges,'badLengthMetres':length}
    report={'schemaVersion':1,'candidateContentSha256':digest,'priorProfileContentSha256':hashlib.sha256(base_bytes).hexdigest(),'newProfileContentSha256':hashlib.sha256(content).hexdigest(),'newProfileSha256':hashlib.sha256(output.read_bytes()).hexdigest(),'newProfilePath':str(output.relative_to(ROOT)),'newProfileBytes':output.stat().st_size,'actualNative1mSamplesUsed':native_used,'appliedBoundedEndpointCorrections':sum(a['applied'] for a in adjustments),'rejectedEndpointCorrections':sum(not a['applied'] for a in adjustments),'priorSourceSeamFailures':sum(t['status']=='SOURCE_RECONCILIATION_REQUIRED' for t in base['transitionAudits']),'newSourceSeamFailures':sum(t['status']=='SOURCE_RECONCILIATION_REQUIRED' for t in transitions),'priorMaximumSourceSeamMetres':max(abs(t.get('verticalDiscontinuityMetres',0)) for t in base['transitionAudits']),'newMaximumSourceSeamMetres':max(abs(t.get('verticalDiscontinuityMetres',0)) for t in transitions),'priorOrdinaryGradeFailures':grade_evidence(base['profiles']),'newOrdinaryGradeFailures':grade_evidence(profiles),'fullRouteComplete':False,'productionReady':False,'roadSurfaceVerified':False,'remaining':'Native1m coverage gaps, remaining grades/transitions, source-occluded floors and independent alignment/structure/collision/visual verification are mandatory.'}
    report['transitionTangentsRequiringReview']=sum(t.get('tangentReviewRequired',False) for t in transitions)
    report['maximumTransitionGradeDiscontinuity']=max(abs(t.get('gradeDiscontinuity',0)) for t in transitions)
    (ROOT/'assets/geodata'/('national-road-profile-refinement'+suffix+'.json')).write_bytes(encode(report));print(json.dumps(report,indent=2),flush=True)

if __name__=='__main__':main()
