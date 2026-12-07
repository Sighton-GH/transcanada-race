#!/usr/bin/env python3
"""Reconstruct an independently reviewable bridge axis from actual LiDAR returns.

This is a separate source-derived surface candidate. It never replaces the NRN
trace, changes graph seam tolerance, or forces rounded published bridge length.
"""
import bisect,collections,gzip,hashlib,json,math
import numpy as np
from pyproj import Transformer
from structure_requests import ROOT,GEO,candidate,encode
from sample_structure_elevation import write_gzip
from build_road_profiles import smooth_profile
from vertical import VerticalTransform

def quadratic_filter(c,values,radius=64):
    result=np.empty_like(values)
    for i,x in enumerate(c):
        a=np.searchsorted(c,x-radius);b=np.searchsorted(c,x+radius,side='right');dx=(c[a:b]-x)/radius;weight=np.maximum(.05,1-np.abs(dx));matrix=np.stack([np.ones_like(dx),dx,dx*dx],axis=1);y=values[a:b]-values[i]
        coefficients=np.linalg.lstsq(matrix*np.sqrt(weight)[:,None],y*np.sqrt(weight),rcond=None)[0];result[i]=values[i]+coefficients[0]
    return result

def remove_positive_visible_objects(c,heights,radius=16):
    """Metre-based morphological opening: suppress short positive DSM objects.

    The actual measured raw series remains in the candidate. The 32m window
    cannot be substituted for independent neighboring-road support validation.
    """
    minimum=np.array([np.min(heights[np.searchsorted(c,x-radius):np.searchsorted(c,x+radius,side='right')]) for x in c])
    return np.array([np.max(minimum[np.searchsorted(c,x-radius):np.searchsorted(c,x+radius,side='right')]) for x in c])

def main():
    data,digest=candidate('ottawa-v2');cross_path=ROOT/'assets/geodata/confederation-bridge-cross-sections-source.json.gz';cross_raw=gzip.decompress(cross_path.read_bytes());cross=json.loads(cross_raw);repair_raw=gzip.decompress((ROOT/'assets/geodata/national-road-repair-observations-ottawa-v2.json.gz').read_bytes());repair=json.loads(repair_raw)
    if cross['candidateContentSha256']!=digest or repair['candidateContentSha256']!=digest:raise ValueError('Bridge observations are not tied to the selected source route')
    observations=np.asarray(cross['observations']);stations=observations[::65,0];source_lon=observations[32::65,2];source_lat=observations[32::65,3];dsm=observations[:,5].reshape(-1,65);start,end=cross['startChainage'],cross['endChainage'];raw_offsets=[];raw_heights=[];widths=[];selection=[];runs=[]
    if not np.isfinite(observations).all():raise ValueError('Missing actual bridge cross-section observations')
    for i,c in enumerate(stations):
        row=dsm[i];above=row>np.quantile(row,.2)+5;segments=[];a=None
        for j,active in enumerate([*above,False]):
            if active and a is None:a=j
            if not active and a is not None:
                if 5<=j-a<=25:segments.append((a,j))
                a=None
        nearshore=c-start<200 or end-c<200
        if not nearshore:
            if len(segments)!=1:raise ValueError('Ambiguous or absent continuous observed interior deck')
            a,b=segments[0];offset=(a+b-1)/2-32;height=float(np.median(row[a:b]));width=b-a;basis='unique elevated native1m surface';runs.append((a-32,b-1-32))
        else:
            # Preserve original approach coordinates where land merges with the
            # deck footprint. Five native observations establish road height;
            # this is not an invented extension of the water/deck threshold.
            offset=0.;height=float(np.median(row[30:35]));width=None;basis='unchanged NRN approach with native1m five-wide DSM';runs.append(None)
        raw_offsets.append(offset);raw_heights.append(height);widths.append(width);selection.append(basis)
    source_points=np.asarray(data['points']);source_chainages=source_points[:,2];ix=np.searchsorted(source_chainages,stations,side='right')-1;ix=np.clip(ix,0,len(source_chainages)-2);a=source_points[ix];b=source_points[ix+1];azimuth=GEO.inv(a[:,0],a[:,1],b[:,0],b[:,1])[0]
    observed_lon,observed_lat,_=GEO.fwd(source_lon,source_lat,azimuth+90,np.asarray(raw_offsets));to_xy=Transformer.from_crs(4617,3979,always_xy=True);to_geo=Transformer.from_crs(3979,4617,always_xy=True);x,y=to_xy.transform(observed_lon,observed_lat);x=np.asarray(x);y=np.asarray(y)
    fit_x=quadratic_filter(stations,x);fit_y=quadratic_filter(stations,y)
    # Restore the exact source endpoints and unchanged nearshore joins, tapering
    # the measured-axis fit only where actual observations support the blend.
    coast_weight=np.minimum(1,np.maximum(0,np.minimum(stations-start,end-stations)-120)/80);source_x,source_y=to_xy.transform(source_lon,source_lat);fit_x=fit_x*coast_weight+source_x*(1-coast_weight);fit_y=fit_y*coast_weight+source_y*(1-coast_weight);lon,lat=to_geo.transform(fit_x,fit_y);lon[0],lat[0]=source_lon[0],source_lat[0];lon[-1],lat[-1]=source_lon[-1],source_lat[-1]
    measured_deviation=np.hypot(fit_x-x,fit_y-y);interior=np.array([r is not None for r in runs])
    if measured_deviation[interior].max()>1.5:raise ValueError('Smoothed axis deviates too far from the actual observed deck centres')
    approach_groups=collections.defaultdict(list)
    for row in repair['observations']:
        if start-80<=row[0]<start or end<row[0]<=end+80:approach_groups[row[0]].append(row)
    approach=[]
    for c,rows in sorted(approach_groups.items()):
        if sorted(row[1] for row in rows)!=[-2,-1,0,1,2] or any(row[5] is None for row in rows):raise ValueError('Missing native observed bridge approach support')
        center=next(row for row in rows if row[1]==0);approach.append([c,center[2],center[3],float(np.median([row[5] for row in rows])),float(np.median([row[4] for row in rows]))])
    before=[p for p in approach if p[0]<start];after=[p for p in approach if p[0]>end]
    if len(before)<10 or len(after)<10 or before[0][0]>start+1-76 or after[-1][0]<end-1+76:raise ValueError('Both measured bridge approach joins are required')
    all_c=np.array([p[0] for p in before]+stations.tolist()+[p[0] for p in after]);all_raw_h=np.array([p[3] for p in before]+raw_heights+[p[3] for p in after]);object_filtered=remove_positive_visible_objects(all_c,all_raw_h);all_h=smooth_profile(all_c,object_filtered);height=all_h[len(before):len(before)+len(stations)]
    true_distances=GEO.inv(lon[:-1],lat[:-1],lon[1:],lat[1:])[2];chainage=np.concatenate([[0.],np.cumsum(true_distances)]);vertical=VerticalTransform();outlon,outlat,ellipsoid=vertical.convert(lon,lat,height)
    offsets=GEO.inv(source_lon,source_lat,lon,lat)[2];grade=np.diff(height)/true_distances
    if np.max(np.abs(grade))>.08:raise ValueError('Observed bridge reconstruction still has an unexplained grade over8percent')
    samples=[[float(stations[i]),float(chainage[i]),float(lon[i]),float(lat[i]),float(outlon[i]),float(outlat[i]),float(height[i]),float(ellipsoid[i]),float(offsets[i]),widths[i]] for i in range(len(stations))]
    before_out=[];after_out=[]
    for destination,rows,position in [(before_out,before,0),(after_out,after,len(before)+len(stations))]:
        for j,p in enumerate(rows):
            h=float(all_h[position+j]);wx,wy,wh=vertical.convert([p[1]],[p[2]],[h]);destination.append({'referenceCanonicalChainage':p[0],'sourceLongitude':p[1],'sourceLatitude':p[2],'longitude':float(wx[0]),'latitude':float(wy[0]),'candidateCGVD2013Metres':h,'candidateWGS84EllipsoidalMetres':float(wh[0]),'actualDSMObservationCGVD2013Metres':p[3],'actualDTMObservationCGVD2013Metres':p[4]})
    reconstructed_length=float(chainage[-1]);result={'schemaVersion':1,'kind':'lidar-backed-bridge-surface-reconstruction-candidate','findingId':'GIS-005','canonicalCandidateContentSha256':digest,'sourceCrossSectionContentSha256':hashlib.sha256(cross_raw).hexdigest(),'sourceRepairObservationContentSha256':hashlib.sha256(repair_raw).hexdigest(),'sourceRoadSections':cross['sourceRoadSections'],'canonicalGeometryChanged':False,'smallGraphEndpointReconciliation':False,'sourceReferenceStartChainage':start,'sourceReferenceEndChainage':end,'sourceReferenceHorizontalLengthMetres':end-start,'reconstructedHorizontalLengthMetres':reconstructed_length,'horizontalLengthChangeMetres':reconstructed_length-(end-start),'roundedPublishedLengthMetres':12900,'forcedToPublishedLength':False,'sampleFields':['referenceCanonicalChainageMetres','reconstructedLocalGeodesicMetres','sourceDatumLongitude','sourceDatumLatitude','WGS84Longitude','WGS84Latitude','candidateCGVD2013Metres','candidateWGS84EllipsoidalMetres','distanceFromOriginalNRNTraceMetres','observedElevatedSurfaceWidthMetresOrNull'],'samples':samples,'observedDeckCentreOffsetsMetres':raw_offsets,'observedDeckMedianHeightsCGVD2013Metres':raw_heights,'surfaceSelection':selection,'beforeApproach':before_out,'afterApproach':after_out,'reconstructionMethod':{'horizontal':'Unique observed elevated surface centre in native1m cross-sections; weighted local quadratic fit over64m radius; unchanged original source geometry at shore joins; independent maximum1.5m displacement from observed interior centres','height':'Robust median of measured elevated interior surface; five-wide source DSM at unchanged nearshore approaches; 45m median and20m regression radius across both actual approach supports','width':'Observed elevated surface width is recorded, not automatically labelled paved roadway width. Exact shoulders/lanes/guardrails remain independently unresolved.','uncertainty':'1m raster resolution, return interpolation/occlusion and observed deck identification; no surveyed or sub-metre axis claim.'},'verticalTransformation':vertical.provenance(),'roadSurfaceVerified':False,'productionReady':False,'requiredNextSteps':['Independently audit the full observed deck selection, fit, height profile, unchanged approach joins and measured true length.','Verify paved width, lane/shoulder crossfall, bridge structure, parapets and exact span/support geometry.','If adopted, explicitly version the canonical geometry and recalculate all later true chainage; never reinterpret old reference chainage as the corrected bridge length.','Run shared render/collision generation, actual bridge traversal and visual acceptance.']}
    result['reconstructionMethod']['height']='Robust lateral median followed by a metre-based32m morphological opening to remove short positive visible objects, then45m median and20m regression across both measured approaches. Raw observations remain preserved. Independent source-neighbor support is required for every positive occlusion; water/negative substitutions are never accepted.'
    result['reconstructionMethod']['positiveVisibleObjectOpeningRadiusMetres']=16
    result['surfaceRevision']='observed-axis-and-positive-object-filter-v1'
    path=ROOT/'assets/geodata/confederation-bridge-reconstruction-candidate.json.gz';raw=encode(result);write_gzip(path,raw)
    report={'schemaVersion':1,'findingId':'GIS-005','status':'LIDAR_BACKED_RECONSTRUCTION_CREATED_NOT_PROMOTED','candidatePath':str(path.relative_to(ROOT)),'candidateSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'candidateContentSha256':hashlib.sha256(raw).hexdigest(),'candidateBytes':path.stat().st_size,'sourceStationCount':len(stations),'observedInteriorDeckStations':int(interior.sum()),'observedApproachStations':len(approach),'maximumAxisCorrectionFromOriginalNRNMetres':float(np.max(offsets)),'maximumFitDisplacementFromObservedInteriorCentresMetres':float(measured_deviation[interior].max()),'originalHorizontalLengthMetres':end-start,'reconstructedHorizontalLengthMetres':reconstructed_length,'lengthChangeMetres':reconstructed_length-(end-start),'maximumAbsoluteGrade':float(np.max(np.abs(grade))),'minimumHeightCGVD2013Metres':float(height.min()),'maximumHeightCGVD2013Metres':float(height.max()),'originalApproachEndpointCoordinatesPreserved':True,'canonicalGeometryChanged':False,'productionReady':False}
    (ROOT/'assets/geodata/confederation-bridge-reconstruction-report.json').write_bytes(encode(report));print(json.dumps(report,indent=2))

if __name__=='__main__':main()
