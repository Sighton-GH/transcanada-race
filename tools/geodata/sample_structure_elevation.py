#!/usr/bin/env python3
"""Bounded, resumable HRDEM DTM+DSM observations for every source structure.

The output is source observations, never a declaration that a DSM return is a
bridge deck or that an overhead tunnel/snow-shed roof is a road surface.
"""
import argparse, collections, concurrent.futures, gzip, hashlib, io, json, math, pathlib, threading, urllib.request
import numpy as np
import rasterio
from rasterio.windows import Window
from pyproj import Transformer
from shapely import contains_xy
from shapely.geometry import shape
from structure_requests import ROOT, candidate, encode, requests

CATALOGUE_URL='https://datacube.services.geo.ca/stac/api/collections/hrdem-mosaic-1m/items?limit=100'

def write_gzip(path,raw):
    buffer=io.BytesIO()
    with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as output: output.write(raw)
    temporary=path.with_suffix(path.suffix+'.part'); temporary.write_bytes(buffer.getvalue()); temporary.replace(path)

def read_bytes(url):
    with urllib.request.urlopen(url,timeout=60) as response: return response.read()

def acquire_asset(item,kind,indexes,coordinates,cache,expected_resolution=1):
    url=item['assets'][kind]['href']
    with urllib.request.urlopen(urllib.request.Request(url,method='HEAD'),timeout=35) as response: headers=dict(response.headers)
    etag=headers.get('ETag') or headers.get('etag')
    if not etag: raise ValueError('Missing immutable source ETag')
    path=cache/hashlib.sha256((url+etag).encode()).hexdigest()[:24]; path.mkdir(parents=True,exist_ok=True)
    environment={'GDAL_DISABLE_READDIR_ON_OPEN':'EMPTY_DIR','CPL_VSIL_CURL_ALLOWED_EXTENSIONS':'.tif','GDAL_HTTP_TIMEOUT':'25','GDAL_HTTP_MAX_RETRY':'1','GDAL_CACHEMAX':32*1024*1024}
    with rasterio.Env(**environment), rasterio.open(url) as source:
        if source.crs.to_epsg()!=3979 or abs(source.transform.a-expected_resolution)>1e-8 or abs(source.transform.e+expected_resolution)>1e-8 or source.count!=1: raise ValueError('Unexpected HRDEM raster resolution/CRS metadata')
        scale,offset=float(source.scales[0]),float(source.offsets[0])
        x,y=Transformer.from_crs(4617,source.crs,always_xy=True).transform(coordinates[indexes,0],coordinates[indexes,1])
        columns,rows=(~source.transform)*(x,y);columns-=.5;rows-=.5
        i=np.floor(columns).astype(int);j=np.floor(rows).astype(int);u=columns-i;v=rows-j
        valid=(i>=0)&(j>=0)&(i<source.width-1)&(j<source.height-1)
        selected=np.flatnonzero(valid);bh,bw=source.block_shapes[0];needed=set()
        for di,dj in [(0,0),(1,0),(0,1),(1,1)]: needed.update(zip((j[selected]+dj)//bh,(i[selected]+di)//bw))
        records=[]
        for by,bx in sorted(needed):
            by,bx=int(by),int(bx);target=path/f'{by}-{bx}.npy'
            if target.exists(): data=np.load(target,allow_pickle=False)
            else:
                data=source.read(1,window=Window(bx*bw,by*bh,bw,bh));temporary=target.with_suffix('.part')
                with temporary.open('wb') as output: np.save(output,data,allow_pickle=False)
                temporary.replace(target)
            if data.dtype!=np.float32 or data.shape!=(bh,bw): raise ValueError('Unexpected native HRDEM pixel block')
            records.append({'row':by,'column':bx,'pixelSha256':hashlib.sha256(data.tobytes()).hexdigest(),'pixelBytes':data.nbytes})
        memo=collections.OrderedDict()
        def cell(r,c):
            key=(int(r)//bh,int(c)//bw)
            if key not in memo:
                memo[key]=np.load(path/f'{key[0]}-{key[1]}.npy',allow_pickle=False)
                if len(memo)>8: memo.popitem(last=False)
            memo.move_to_end(key);return float(memo[key][int(r)%bh,int(c)%bw])
        heights=np.full(len(indexes),np.nan)
        for pos in selected:
            a,b=int(i[pos]),int(j[pos]);pixels=[cell(b,a),cell(b,a+1),cell(b+1,a),cell(b+1,a+1)]
            if any(not math.isfinite(value) or value==source.nodata for value in pixels):continue
            q=[value*scale+offset for value in pixels];du,dv=u[pos],v[pos]
            value=q[0]*(1-du)*(1-dv)+q[1]*du*(1-dv)+q[2]*(1-du)*dv+q[3]*du*dv
            if not -100<=value<=6000: raise ValueError('Native HRDEM units/range validation failed')
            heights[pos]=value
        metadata={'itemId':item['id'],'kind':kind,'sourceUrl':url,'sourceETag':etag,'sourceLastModified':headers.get('Last-Modified') or headers.get('last-modified'),'sourceFullBytesNotDownloaded':int(headers.get('Content-Length') or headers.get('content-length')),'rasterCRS':'EPSG:3979','verticalDatum':'CGVD2013 orthometric metres','nativeResolutionMetres':expected_resolution,'shape':[source.height,source.width],'transform':list(source.transform)[:6],'sourceBandScaleApplied':scale,'sourceBandOffsetApplied':offset,'nodata':source.nodata,'requestedSamples':len(indexes),'validSamples':int(np.isfinite(heights).sum()),'nativeBlocksRead':len(records),'nativePixelBytes':sum(r['pixelBytes'] for r in records),'blocks':records}
        (path/'provenance.json').write_bytes(encode(metadata))
        return indexes,heights,metadata

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--workers',type=int,default=3);parser.add_argument('--max-assets',type=int,default=0);parser.add_argument('--candidate-version',default='');args=parser.parse_args();suffix='-'+args.candidate_version if args.candidate_version else ''
    cache=ROOT.parent/'transcanada-geodata-cache'/'hrdem-structures';cache.mkdir(parents=True,exist_ok=True)
    catalogue_path=ROOT/'assets/geodata/hrdem-mosaic-catalogue-source.json.gz'
    if catalogue_path.exists(): catalogue_raw=gzip.decompress(catalogue_path.read_bytes())
    else:
        existing=ROOT.parent/'transcanada-geodata-cache'/'hrdem-mosaic-items.json'
        catalogue_raw=existing.read_bytes() if existing.exists() else read_bytes(CATALOGUE_URL)
        write_gzip(catalogue_path,catalogue_raw)
    catalogue=json.loads(catalogue_raw)
    if any(link.get('rel')=='next' for link in catalogue.get('links',[])): raise ValueError('Incomplete STAC item catalogue')
    data,digest=candidate(args.candidate_version);structures,points=requests(data);coordinates=np.array([[p[3],p[4]] for p in points]);lon,lat=Transformer.from_crs(4617,4326,always_xy=True).transform(coordinates[:,0],coordinates[:,1])
    assigned=np.full(len(points),-1,dtype=int);items=sorted(catalogue['features'],key=lambda item:item['id']);jobs=[]
    for ix,item in enumerate(items):
        in_tile=contains_xy(shape(item['geometry']),lon,lat);selected=np.flatnonzero(in_tile&(assigned<0))
        if not len(selected):continue
        assigned[selected]=ix
        for kind in ['dtm','dsm']:jobs.append((item,kind,selected))
    print('Structure source requests',len(points),'groups',len(structures),'source COG assets',len(jobs),'outside catalog',int((assigned<0).sum()),flush=True)
    result_values={'dtm':np.full(len(points),np.nan),'dsm':np.full(len(points),np.nan)};records=[];errors=[];selected_jobs=jobs[:args.max_assets] if args.max_assets else jobs
    progress_path=ROOT/'assets/geodata'/('national-structure-acquisition-progress'+suffix+'.json')
    def progress():
        progress_path.write_bytes(encode({'schemaVersion':1,'candidateContentSha256':digest,'structureGroups':len(structures),'requests':len(points),'sourceAssetsNeeded':len(jobs),'sourceAssetsCompleted':len(records),'errors':errors,'outsideCatalogueRequests':int((assigned<0).sum()),'acquisitionComplete':len(records)==len(jobs),'productionReady':False,'roadSurfacesVerified':False}))
    progress()
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1,min(4,args.workers))) as pool:
        futures={pool.submit(acquire_asset,item,kind,indexes,coordinates,cache):(item['id'],kind) for item,kind,indexes in selected_jobs}
        for future in concurrent.futures.as_completed(futures):
            item,kind=futures[future]
            try:
                indexes,heights,metadata=future.result();result_values[kind][indexes]=heights;records.append(metadata)
                print('Acquired',item,kind,metadata['validSamples'],'/',metadata['requestedSamples'],'valid;',metadata['nativeBlocksRead'],'blocks; assets',len(records),'/',len(jobs),flush=True)
            except Exception as error:
                errors.append({'itemId':item,'kind':kind,'error':str(error)});print('Source asset unresolved',item,kind,str(error),flush=True)
            progress()
    observations=[]
    for ix,point in enumerate(points):
        observations.append(point+[float(result_values[kind][ix]) if np.isfinite(result_values[kind][ix]) else None for kind in ['dtm','dsm']])
    result={'schemaVersion':1,'kind':'national-structure-source-observations','candidateContentSha256':digest,'catalogueUrl':CATALOGUE_URL,'catalogueContentSha256':hashlib.sha256(catalogue_raw).hexdigest(),'acquiredDate':'2026-12-07','acquisitionComplete':len(records)==len(jobs),'productionReady':False,'roadSurfacesVerified':False,'horizontalCRS':'EPSG:4617 NAD83(CSRS)','verticalDatum':'CGVD2013 orthometric metres','sampleFields':['structureId','canonicalChainageMetres','lateralOffsetMetres','longitude','latitude','dtmCGVD2013Metres','dsmCGVD2013Metres'],'sampleSpacingMaximumMetres':4,'lateralOffsetsMetres':[-2,-1,0,1,2],'approachAnchorOffsetsMetres':[-40,-20,-8,8,20,40],'structures':structures,'observations':observations,'sources':sorted(records,key=lambda r:(r['itemId'],r['kind'])),'errors':errors,'unavailableDTMSamples':int(np.isnan(result_values['dtm']).sum()),'unavailableDSMSamples':int(np.isnan(result_values['dsm']).sum()),'attribution':'Natural Resources Canada, CanElevation HRDEM Mosaic 1 m. Contains information licensed under the Open Government Licence – Canada.','license':'https://open.canada.ca/en/open-government-licence-canada','limitations':['A DSM observes the visible top surface: trees, traffic, bridge trusses and roofs can occlude the road.','A DTM is not a bridge deck or underground road elevation.','NRN horizontal accuracy and source acquisition dates require independent alignment/currentness verification.','No missing or occluded observation is substituted with zero height.']}
    path=ROOT/'assets/geodata'/('national-structure-observations'+suffix+'.json.gz');write_gzip(path,encode(result))
    print('Preserved source observations',path.stat().st_size,'bytes; missing DTM',result['unavailableDTMSamples'],'DSM',result['unavailableDSMSamples'],'production remains false',flush=True)

if __name__=='__main__':main()
