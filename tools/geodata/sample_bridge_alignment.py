#!/usr/bin/env python3
"""Observe the actual Confederation Bridge surface across the source trace.

This diagnoses NRN/visible-deck alignment. It never shifts the canonical route
or manufactures a surveyed bridge axis from incomplete source evidence.
"""
import bisect,concurrent.futures,gzip,hashlib,json,math
import numpy as np
from structure_requests import ROOT,GEO,candidate,encode
from audit_national import BRIDGE_IDS
from sample_structure_elevation import acquire_asset,write_gzip

def main():
    data,digest=candidate('ottawa-v2');sections=[s for s in data['sourceSections'] if s['sourceId'] in BRIDGE_IDS];start=min(s['startChainage'] for s in sections);end=max(s['endChainage'] for s in sections);cs=[p[2] for p in data['points']];count=math.ceil((end-start)/8);stations={start+(end-start)*i/count for i in range(count+1)};stations.update(c for c in cs if start<=c<=end);points=[]
    for c in sorted(stations):
        ix=min(len(cs)-2,max(0,bisect.bisect_right(cs,c)-1));a,b=data['points'][ix:ix+2];azimuth,_,distance=GEO.inv(*a[:2],*b[:2]);lon,lat,_=GEO.fwd(*a[:2],azimuth,distance*(c-a[2])/(b[2]-a[2]))
        for offset in range(-32,33):
            x,y,_=GEO.fwd(lon,lat,azimuth+90,offset);points.append([c,offset,x,y])
    coordinates=np.asarray([p[2:4] for p in points]);catalogue_raw=gzip.decompress((ROOT/'assets/geodata/hrdem-mosaic-catalogue-source.json.gz').read_bytes());catalogue=json.loads(catalogue_raw);item=next(i for i in catalogue['features'] if i['id']=='10_3-mosaic-1m');indexes=np.arange(len(points));cache=ROOT.parent/'transcanada-geodata-cache/hrdem-structures';values={};sources=[]
    print('Actual bridge cross-section requests',len(points),'stations',len(stations),'offsets -32..32m',flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(acquire_asset,item,kind,indexes,coordinates,cache):kind for kind in ['dtm','dsm']}
        for future in concurrent.futures.as_completed(futures):
            kind=futures[future];_,h,metadata=future.result();values[kind]=h;sources.append(metadata);print('Acquired actual bridge',kind,metadata['validSamples'],'/',len(points),'valid;',metadata['nativeBlocksRead'],'blocks',flush=True)
    samples=[p+[float(values[kind][i]) if np.isfinite(values[kind][i]) else None for kind in ['dtm','dsm']] for i,p in enumerate(points)]
    result={'schemaVersion':1,'kind':'confederation-bridge-cross-section-source-observations','candidateContentSha256':digest,'sourceRoadSections':sections,'startChainage':start,'endChainage':end,'acquisitionComplete':True,'sourceResolutionMetres':1,'maximumLongitudinalSpacingMetres':8,'lateralOffsetSpacingMetres':1,'offsetBoundsMetres':[-32,32],'horizontalCRS':'EPSG:4617','verticalDatum':'CGVD2013 orthometric metres','sampleFields':['canonicalChainageMetres','lateralOffsetMetres','longitude','latitude','dtmCGVD2013Metres','dsmCGVD2013Metres'],'observations':samples,'sources':sorted(sources,key=lambda s:s['kind']),'catalogueContentSha256':hashlib.sha256(catalogue_raw).hexdigest(),'canonicalGeometryChanged':False,'surveyedBridgeAxisVerified':False,'roadSurfaceVerified':False,'productionReady':False,'license':'https://open.canada.ca/en/open-government-licence-canada','attribution':'Natural Resources Canada, CanElevation HRDEM Mosaic1m. Contains information licensed under the Open Government Licence – Canada.'}
    path=ROOT/'assets/geodata/confederation-bridge-cross-sections-source.json.gz';raw=encode(result);write_gzip(path,raw)
    # Diagnose a unique broad elevated surface without declaring its median a
    # surveyed road axis. Nearshore profiles deliberately require separate review.
    dsm=values['dsm'].reshape(-1,65);dtm=values['dtm'].reshape(-1,65);station_array=np.array(sorted(stations));candidates=[]
    for i,c in enumerate(station_array):
        row=dsm[i];ground=dtm[i];baseline=float(np.nanquantile(row,.2));elevated=np.isfinite(row)&np.isfinite(ground)&(row>baseline+5);runs=[];first=None
        for j,present in enumerate([*elevated,False]):
            if present and first is None:first=j
            if not present and first is not None:
                if 5<=j-first<=25:runs.append((first,j));first=None
                else:first=None
        nearshore=(c-start<200 or end-c<200)
        if len(runs)==1 and not nearshore:
            a,b=runs[0];offset=(a+b-1)/2-32;height=float(np.median(row[a:b]));candidates.append({'chainageMetres':float(c),'observedElevatedSurfaceOffsetMetres':offset,'observedWidthMetres':b-a,'observedMedianHeightCGVD2013Metres':height,'candidateOnly':True})
    offsets=[abs(c['observedElevatedSurfaceOffsetMetres']) for c in candidates]
    report={'schemaVersion':1,'findingId':'GIS-005','status':'SOURCE_ALIGNMENT_REVIEW_REQUIRED','sourcePath':str(path.relative_to(ROOT)),'sourceSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'sourceContentSha256':hashlib.sha256(raw).hexdigest(),'sourceBytes':path.stat().st_size,'stationCount':len(stations),'sourceObservationCount':len(points),'uniqueElevatedSurfaceCandidates':len(candidates),'maximumObservedOffsetMetres':max(offsets,default=None),'medianAbsoluteObservedOffsetMetres':float(np.median(offsets)) if offsets else None,'candidateTraceSamplesBelow5mCGVD2013':int((dsm[:,32]<5).sum()),'nearshoreStationsExcludedFromAutomaticSurfaceIdentification':int(((station_array-start<200)|(end-station_array<200)).sum()),'observedCandidateSurfaceStations':candidates,'canonicalGeometryChanged':False,'productionReady':False,'method':'Identify a unique5..25m-wide visible surface exceeding the cross-section20th-percentile height by5m within32m of the original trace. Retain candidate offsets and heights only; no automatic surveyed-axis or traffic-lane claim. Nearshore and ambiguous profiles need independent review.','remaining':['Independently identify the actual paved deck and edges in LiDAR/imagery, especially ambiguous and nearshore stations.','Reconcile original source horizontal accuracy and use the better-supported original observations for any explicitly versioned geometry correction.','Validate full-scale profile, deck width, approach transitions, structure and collision.']}
    (ROOT/'assets/geodata/confederation-bridge-alignment-audit.json').write_bytes(encode(report));print(json.dumps({k:v for k,v in report.items() if k!='observedCandidateSurfaceStations'},indent=2),flush=True)
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    figure,axes=plt.subplots(2,1,figsize=(14,8),layout='constrained',sharex=True)
    image=axes[0].pcolormesh((station_array-start)/1000,np.arange(-32,33),dsm.T,shading='nearest',cmap='viridis',vmin=0,vmax=65)
    axes[0].axhline(0,color='#ff5c66',lw=1.4,label='Unchanged NRN trace')
    if candidates:axes[0].plot([(p['chainageMetres']-start)/1000 for p in candidates],[p['observedElevatedSurfaceOffsetMetres'] for p in candidates],'.',color='white',markersize=1.5,label='Unique elevated surface candidate')
    axes[0].set_ylabel('Offset from source trace (m)');axes[0].legend(loc='upper right');figure.colorbar(image,ax=axes[0],label='Actual DSM elevation (m CGVD2013)')
    axes[1].plot((station_array-start)/1000,dsm[:,32],lw=.8,color='#d53f52',label='Actual DSM along unchanged NRN trace')
    if candidates:axes[1].plot([(p['chainageMetres']-start)/1000 for p in candidates],[p['observedMedianHeightCGVD2013Metres'] for p in candidates],'.',color='#176d91',markersize=2,label='Observed elevated surface median')
    axes[1].set_xlabel('Actual geodesic metres from NB source structure endpoint / 1000');axes[1].set_ylabel('Height (m CGVD2013)');axes[1].grid(alpha=.2);axes[1].legend(loc='lower center');figure.suptitle('Confederation Bridge — source alignment audit, not a verified drivable deck\nActual NRCan1m DTM/DSM; original NRN geometry remains unchanged',fontsize=13)
    figure.savefig(ROOT/'assets/geodata/confederation-bridge-alignment-audit.png',dpi=140);plt.close(figure)

if __name__=='__main__':main()
