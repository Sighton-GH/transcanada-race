#!/usr/bin/env python3
"""Investigate actual2m HRDEM at1m source gaps without relabelling resolution."""
import concurrent.futures,gzip,hashlib,json
import numpy as np
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import shape
from structure_requests import ROOT,encode
from sample_structure_elevation import acquire_asset,write_gzip,read_bytes

def main():
    source_path=ROOT/'assets/geodata/national-structure-observations-ottawa-v2.json.gz';raw=gzip.decompress(source_path.read_bytes());source=json.loads(raw);missing=[(i,p) for i,p in enumerate(source['observations']) if p[5] is None or p[6] is None];coordinates=np.array([p[3:5] for _,p in missing]);lon,lat=Transformer.from_crs(4617,4326,always_xy=True).transform(coordinates[:,0],coordinates[:,1]);catalogue_path=ROOT/'assets/geodata/hrdem-mosaic-2m-catalogue-source.json.gz';url='https://datacube.services.geo.ca/stac/api/collections/hrdem-mosaic-2m/items?limit=100'
    if catalogue_path.exists():catalogue_raw=gzip.decompress(catalogue_path.read_bytes())
    else:
        cache=ROOT.parent/'transcanada-geodata-cache/hrdem-mosaic-2m-items.json';catalogue_raw=cache.read_bytes() if cache.exists() else read_bytes(url);write_gzip(catalogue_path,catalogue_raw)
    catalogue=json.loads(catalogue_raw)
    if any(link.get('rel')=='next' for link in catalogue.get('links',[])):raise ValueError('Incomplete2m catalogue')
    assigned=np.full(len(missing),-1);jobs=[]
    for i,item in enumerate(sorted(catalogue['features'],key=lambda x:x['id'])):
        selected=np.flatnonzero(contains_xy(shape(item['geometry']),lon,lat)&(assigned<0))
        if not len(selected):continue
        assigned[selected]=i
        for kind in ['dtm','dsm']:jobs.append((item,kind,selected))
    heights={'dtm':np.full(len(missing),np.nan),'dsm':np.full(len(missing),np.nan)};records=[];errors=[];cache=ROOT.parent/'transcanada-geodata-cache/hrdem-structures';print('Native2m supplement:',len(missing),'missing1m locations;',len(jobs),'source assets',flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures={pool.submit(acquire_asset,item,kind,indexes,coordinates,cache,2):(item['id'],kind) for item,kind,indexes in jobs}
        for future in concurrent.futures.as_completed(futures):
            item,kind=futures[future]
            try:
                indexes,values,metadata=future.result();heights[kind][indexes]=values;records.append(metadata);print('Native2m',item,kind,metadata['validSamples'],'/',metadata['requestedSamples'],'valid',flush=True)
            except Exception as error:errors.append({'itemId':item,'kind':kind,'error':str(error)});print('Native2m unresolved',item,kind,str(error),flush=True)
    observations=[[i,*p[1:5],*[float(heights[kind][j]) if np.isfinite(heights[kind][j]) else None for kind in ['dtm','dsm']]] for j,(i,p) in enumerate(missing)]
    result={'schemaVersion':1,'kind':'native2m-supplement-at-native1m-structure-gaps','candidateContentSha256':source['candidateContentSha256'],'original1mObservationContentSha256':hashlib.sha256(raw).hexdigest(),'catalogueSourceURL':url,'catalogueContentSha256':hashlib.sha256(catalogue_raw).hexdigest(),'acquisitionComplete':len(records)==len(jobs),'sourceResolutionMetres':2,'sourceHorizontalCRS':'EPSG:4617','sourceVerticalDatum':'CGVD2013 orthometric metres','sampleFields':['original1mObservationIndex','canonicalChainageMetres','lateralOffsetMetres','longitude','latitude','native2mDTMMetres','native2mDSMMetres'],'requestedLocations':len(missing),'valid2mDTMCount':int(np.isfinite(heights['dtm']).sum()),'valid2mDSMCount':int(np.isfinite(heights['dsm']).sum()),'observations':observations,'sources':sorted(records,key=lambda s:(s['itemId'],s['kind'])),'errors':errors,'original1mObservationsChanged':False,'productionReady':False,'roadSurfaceVerified':False,'license':'https://open.canada.ca/en/open-government-licence-canada','attribution':'Natural Resources Canada, CanElevation HRDEM Mosaic2m. Contains information licensed under the Open Government Licence – Canada.'}
    target=ROOT/'assets/geodata/national-structure-supplement-2m-ottawa-v2.json.gz';write_gzip(target,encode(result));print('Native2m supplement complete:',result['valid2mDTMCount'],'DTM,',result['valid2mDSMCount'],'DSM valid;',target.stat().st_size,'bytes',flush=True)

if __name__=='__main__':main()
