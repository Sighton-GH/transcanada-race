#!/usr/bin/env python3
"""Independent source, geometry, grade and approach audit of the bridge candidate."""
import gzip,hashlib,json,math
import numpy as np
from pyproj import Geod
from structure_requests import ROOT,encode
GEO=Geod(ellps='GRS80')

def validate_bridge(candidate,source):
    if candidate.get('productionReady') is not False or candidate.get('roadSurfaceVerified') is not False or candidate.get('canonicalGeometryChanged') is not False:raise ValueError('Unreviewed bridge candidate must remain unpromoted')
    if candidate.get('forcedToPublishedLength') is not False or candidate.get('smallGraphEndpointReconciliation') is not False:raise ValueError('Bridge reconstruction cannot be disguised as a graph snap or rounded-length fit')
    observations=np.asarray(source['observations']);rows=observations.reshape(-1,65,6);samples=candidate['samples'];a=np.asarray([p[:9] for p in samples],dtype=float)
    if len(samples)!=len(rows) or not np.isfinite(a).all() or not np.array_equal(a[:,0],rows[:,0,0]):raise ValueError('Bridge candidate omits or changes source cross-section stations')
    if not np.array_equal(a[[0,-1],2:4],rows[[0,-1],32,2:4]):raise ValueError('Bridge candidate changed an original approach endpoint')
    distances=GEO.inv(a[:-1,2],a[:-1,3],a[1:,2],a[1:,3])[2]
    if np.any(distances<=0) or np.max(np.abs(distances-np.diff(a[:,1])))>.00001 or a[0,1]!=0:raise ValueError('Reconstructed bridge chainage is compressed or inconsistent with true geodesic length')
    length=float(distances.sum())
    if abs(length-candidate['reconstructedHorizontalLengthMetres'])>.00001:raise ValueError('Bridge horizontal length claim differs from geometry')
    grades=np.diff(a[:,6])/distances
    if np.max(np.abs(grades))>.08:raise ValueError('Observed bridge profile has an implausible signed grade')
    if np.max(np.abs(a[:,7]-a[:,6]))>100:raise ValueError('Bridge vertical datum unit failure')
    offsets=GEO.inv(rows[:,32,2],rows[:,32,3],a[:,2],a[:,3])[2]
    if np.max(np.abs(offsets-a[:,8]))>.00001:raise ValueError('Reported bridge axis displacement is incorrect')
    source_start=source['startChainage'];source_end=source['endChainage'];interior=(a[:,0]-source_start>=200)&(source_end-a[:,0]>=200);source_fit_errors=[];height_errors=[];observed_widths=[];source_medians=np.empty(len(rows));occluded=[]
    for index,row in enumerate(rows):
        dsm=row[:,5];active=dsm>np.quantile(dsm,.2)+5;source_medians[index]=np.median(dsm[active]) if interior[index] else np.median(dsm[30:35])
    for index in np.flatnonzero(interior):
        row=rows[index];dsm=row[:,5];mask=dsm>np.quantile(dsm,.2)+5;starts=[];first=None
        for j,active in enumerate([*mask,False]):
            if active and first is None:first=j
            if not active and first is not None:
                if 5<=j-first<=25:starts.append((first,j))
                first=None
        if len(starts)!=1:raise ValueError('Interior bridge source does not identify one continuous elevated deck')
        lo,hi=starts[0];width=hi-lo
        if samples[index][9]!=width:raise ValueError('Reported observed bridge width was invented')
        # Use the actual original cross-section observations at both deck edges
        # and their geodesic midpoint, independently of the fitted axis code.
        edge_a=row[lo,2:4];edge_b=row[hi-1,2:4];azimuth,_,distance=GEO.inv(*edge_a,*edge_b);lon,lat,_=GEO.fwd(*edge_a,azimuth,distance/2);error=GEO.inv(lon,lat,a[index,2],a[index,3])[2];source_fit_errors.append(error)
        if error>1.55:raise ValueError('Reconstructed axis left the actual observed deck-centre uncertainty envelope')
        if GEO.inv(*edge_a,a[index,2],a[index,3])[2]<.7 or GEO.inv(*edge_b,a[index,2],a[index,3])[2]<.7:raise ValueError('Reconstructed axis reaches an observed bridge edge')
        observed_height=float(np.median(dsm[lo:hi]));height_errors.append(abs(a[index,6]-observed_height));observed_widths.append(width)
        if a[index,6]>observed_height+2:raise ValueError('Candidate bridge height substitutes an unsupported high surface')
        if a[index,6]<observed_height-2:
            # A DSM is a visible-object model. Permit an isolated positive
            # occlusion only when independently observed road levels support
            # the proposed floor on BOTH sides within32m. A water/low surface
            # or long missing section cannot pass this evidence condition.
            distance=a[:,0]-a[index,0];near=(np.abs(distance)<=32)&(np.abs(distance)>.001);supported=near&(np.abs(source_medians-a[index,6])<.08*np.abs(distance)+.25)
            before=np.flatnonzero(supported&(distance<0));after=np.flatnonzero(supported&(distance>0))
            if len(before)<2 or len(after)<2:raise ValueError('Candidate bridge height substitutes water or lacks measured support around an occlusion')
            occluded.append({'station':int(index),'referenceCanonicalChainage':float(a[index,0]),'positiveRawReturnDifferenceMetres':float(observed_height-a[index,6]),'supportingBeforeStations':before.tolist(),'supportingAfterStations':after.tolist(),'classification':'Positive visible object/return anomaly; proposed road supported by actual neighboring measurements on both sides'})
    for side in ['beforeApproach','afterApproach']:
        approach=candidate[side]
        if len(approach)<10 or any(not all(math.isfinite(p[key]) for key in ['longitude','latitude','candidateCGVD2013Metres','actualDSMObservationCGVD2013Metres','actualDTMObservationCGVD2013Metres']) for p in approach):raise ValueError('Missing real approach measurements')
        if max(abs(p['candidateCGVD2013Metres']-p['actualDSMObservationCGVD2013Metres']) for p in approach)>2:raise ValueError('Approach reconstruction lacks nearby observed height support')
    before=candidate['beforeApproach'][-1];after=candidate['afterApproach'][0]
    grade_before=(a[0,6]-before['candidateCGVD2013Metres'])/GEO.inv(before['sourceLongitude'],before['sourceLatitude'],a[0,2],a[0,3])[2]
    grade_after=(after['candidateCGVD2013Metres']-a[-1,6])/GEO.inv(a[-1,2],a[-1,3],after['sourceLongitude'],after['sourceLatitude'])[2]
    if max(abs(grade_before),abs(grade_after))>.08:raise ValueError('Bridge approach join has an unsupported slope')
    return {'sourceStationsVerified':len(rows),'interiorObservedDeckSelectionsVerified':int(interior.sum()),'originalApproachCoordinatesPreserved':True,'recomputedHorizontalLengthMetres':length,'maximumSignedGradeMagnitude':float(np.max(np.abs(grades))),'approachJoinGrades':[float(grade_before),float(grade_after)],'maximumGeodesicDeviationFromObservedDeckCentreMetres':max(source_fit_errors),'maximumHeightDifferenceFromObservedDeckMedianMetres':max(height_errors),'positiveOcclusionStationsWithIndependentNeighborSupport':occluded,'observedElevatedWidthRangeMetres':[min(observed_widths),max(observed_widths)],'observedElevatedWidthMedianMetres':float(np.median(observed_widths)),'pavedRoadwayWidthVerified':False,'roundedPublishedLengthForced':False,'productionReady':False}

def main():
    path=ROOT/'assets/geodata/confederation-bridge-reconstruction-candidate.json.gz';raw=gzip.decompress(path.read_bytes());candidate=json.loads(raw);source_path=ROOT/'assets/geodata/confederation-bridge-cross-sections-source.json.gz';source_raw=gzip.decompress(source_path.read_bytes());source=json.loads(source_raw)
    if candidate['sourceCrossSectionContentSha256']!=hashlib.sha256(source_raw).hexdigest():raise ValueError('Source cross-section provenance mismatch')
    reference_path=ROOT/'assets/geodata/confederation-bridge-design-references.json';reference_raw=reference_path.read_bytes();reference=json.loads(reference_raw);design=reference['publishedDesign']
    if design['laneCount']*design['laneWidthMetres']+design['hardShoulderCount']*design['hardShoulderWidthMetres']!=design['roadwayWidthMetres']:raise ValueError('Published design roadway dimensions do not reconcile')
    if reference['currentAsBuiltSurveyWidthVerified'] or reference['productionReady']:raise ValueError('Published design dimensions are not an as-built survey or production certification')
    report=validate_bridge(candidate,source);report.update(schemaVersion=1,scope='Independent source/profile/approach audit of separate LiDAR-backed bridge candidate; not complete structure or gameplay acceptance',findingId='GIS-005',candidateContentSha256=hashlib.sha256(raw).hexdigest(),sourceContentSha256=hashlib.sha256(source_raw).hexdigest(),publishedDesignReferencePath=str(reference_path.relative_to(ROOT)),publishedDesignReferenceSha256=hashlib.sha256(reference_raw).hexdigest(),publishedDesignRoadwayWidthMetres=design['roadwayWidthMetres'],publishedDesignLaneWidthMetres=design['laneWidthMetres'],publishedDesignHardShoulderWidthMetres=design['hardShoulderWidthMetres'],publishedDesignParapetHeightMetres=design['reinforcedConcreteParapetHeightMetres'],publishedDimensionsRecordedFromPrimaryBuilder=True,currentAsBuiltSurveyWidthVerified=False)
    (ROOT/'assets/geodata/confederation-bridge-independent-audit.json').write_bytes(encode(report));print(json.dumps(report,indent=2))

if __name__=='__main__':main()
