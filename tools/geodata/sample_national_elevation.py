#!/usr/bin/env python3
"""Resumable native-resolution MRDEM reads for the actual national centreline.

Acquires only needed 512x512 source raster blocks, never the 83 GB national COG.
Terrain observations are NOT substituted for bridge decks or tunnel profiles.
"""
import argparse,collections,concurrent.futures,gzip,hashlib,io,json,math,pathlib,threading,urllib.request
import numpy as np
import rasterio
from rasterio.windows import Window
from pyproj import Transformer
from vertical import VerticalTransform
from route_inputs import densify

ROOT=pathlib.Path(__file__).resolve().parents[2]
URL='https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif'

def dump(path,data):
 temporary=path.with_name('.'+path.name+'.part');temporary.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n');temporary.replace(path)

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--cache',type=pathlib.Path,default=pathlib.Path('/tmp/tcr-mrdem-national'));parser.add_argument('--workers',type=int,default=3);parser.add_argument('--max-blocks',type=int,default=0);parser.add_argument('--spacing',type=float,default=30);parser.add_argument('--candidate-version',default='');args=parser.parse_args()
 if args.candidate_version and not all(c.isalnum() or c=='-' for c in args.candidate_version):raise ValueError('Invalid candidate version')
 suffix='-'+args.candidate_version if args.candidate_version else ''
 raw=gzip.decompress((ROOT/'assets/geodata'/('national-route-candidate'+suffix+'.json.gz')).read_bytes());candidate=json.loads(raw);points=np.array(densify(candidate['points'],args.spacing));candidate_hash=hashlib.sha256(raw).hexdigest()
 with urllib.request.urlopen(urllib.request.Request(URL,method='HEAD'),timeout=45) as response:headers=dict(response.headers)
 etag=headers.get('ETag') or headers.get('etag')
 if not etag:raise ValueError('Source ETag unavailable')
 version=hashlib.sha256(etag.encode()).hexdigest()[:16];cache=args.cache/version;cache.mkdir(parents=True,exist_ok=True)
 with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='30'),rasterio.open(URL) as source:
  if source.crs.to_epsg()!=3979 or source.count!=1 or source.block_shapes[0]!=(512,512) or abs(source.transform.a-30)>1e-8 or abs(source.transform.e+30)>1e-8:raise ValueError('Unexpected MRDEM grid metadata')
  affine=source.transform;width,height=source.width,source.height;scale,offset=source.scales[0],source.offsets[0];nodata=source.nodata
 to_dem=Transformer.from_crs(4617,3979,always_xy=True);x,y=to_dem.transform(points[:,0],points[:,1]);col,row=(~affine)*(x,y);col-=.5;row-=.5;ii=np.floor(col).astype(int);jj=np.floor(row).astype(int);u=col-ii;v=row-jj
 if np.any(ii<0) or np.any(jj<0) or np.any(ii>=width-1) or np.any(jj>=height-1):raise ValueError('Candidate lies outside source raster')
 needed=set()
 for di,dj in [(0,0),(1,0),(0,1),(1,1)]:needed.update(zip((jj+dj)//512,(ii+di)//512))
 blocks=sorted(needed);local=threading.local();errors=[];completed=[];records=[];progress=ROOT/'assets/geodata'/('national-elevation-progress'+suffix+'.json')
 metadata={'schemaVersion':1,'candidateContentSha256':candidate_hash,'sourceUrl':URL,'sourceETag':etag,'sourceLastModified':headers.get('Last-Modified') or headers.get('last-modified'),'sourceFullBytesNotDownloaded':int(headers.get('Content-Length') or headers.get('content-length')),'sourceCRS':'EPSG:3979','verticalDatum':'CGVD2013 orthometric metres','nativeResolutionMetres':30,'totalNeededBlocks':len(blocks),'sourceVertexCount':len(candidate['points']),'sampleSpacingMaximumMetres':args.spacing,'samplesRequested':len(points),'fullRouteComplete':False,'roadProfilesVerified':False,'license':'https://open.canada.ca/en/open-government-licence-canada'}
 metadata.update(candidateVersion=args.candidate_version or 'initial-directed',sourceRasterWidth=width,sourceRasterHeight=height,sourceAffineTransform=list(affine)[:6],sourceBandScaleApplied=scale,sourceBandOffsetApplied=offset,sourceNoData=nodata)
 def save_progress():dump(progress,{**metadata,'completedBlocks':len(completed),'errors':errors,'acquisitionComplete':len(completed)==len(blocks)})
 def read_block(key):
  by,bx=map(int,key);path=cache/f'{by}-{bx}.npy'
  if path.exists():data=np.load(path,allow_pickle=False)
  else:
   if not hasattr(local,'source'):
    local.environment=rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='30',GDAL_HTTP_MAX_RETRY='2',VSI_CACHE='TRUE',VSI_CACHE_SIZE='16777216',GDAL_CACHEMAX=32*1024*1024)
    local.environment.__enter__();local.source=rasterio.open(URL)
   data=local.source.read(1,window=Window(bx*512,by*512,512,512))
   temporary=path.with_suffix('.part')
   with temporary.open('wb') as output:np.save(output,data,allow_pickle=False)
   temporary.replace(path)
  if data.shape!=(512,512) or data.dtype!=np.float32:raise ValueError('Unexpected native raster block')
  return {'row':by,'column':bx,'pixelArraySha256':hashlib.sha256(data.tobytes()).hexdigest(),'pixelBytes':data.nbytes}
 save_progress();selected=blocks[:args.max_blocks] if args.max_blocks else blocks
 print('Native source blocks required',len(blocks),'selected',len(selected),'native pixel bytes',len(blocks)*512*512*4,flush=True)
 with concurrent.futures.ThreadPoolExecutor(max_workers=max(1,min(args.workers,4))) as pool:
  futures={pool.submit(read_block,key):key for key in selected}
  for future in concurrent.futures.as_completed(futures):
   key=futures[future]
   try:records.append(future.result());completed.append(key)
   except Exception as error:errors.append({'block':list(map(int,key)),'error':str(error)})
   if (len(completed)+len(errors))%20==0:save_progress();print('Completed',len(completed),'of',len(blocks),'errors',len(errors),flush=True)
 save_progress()
 if len(completed)!=len(blocks):
  print('Acquisition incomplete; preserved block cache and explicit unresolved progress',flush=True);return
 # Only 16 blocks are resident during interpolation. Raster block files are build-cache inputs.
 memo=collections.OrderedDict()
 def cell(r,c):
  key=(int(r)//512,int(c)//512)
  if key not in memo:
   memo[key]=np.load(cache/f'{key[0]}-{key[1]}.npy',allow_pickle=False)
   if len(memo)>16:memo.popitem(last=False)
  memo.move_to_end(key);return float(memo[key][int(r)%512,int(c)%512])
 heights=[]
 for i,j,a,b in zip(ii,jj,u,v):
  q=[cell(j,i),cell(j,i+1),cell(j+1,i),cell(j+1,i+1)]
  heights.append(None if any(value==nodata or not math.isfinite(value) for value in q) else (q[0]*(1-a)*(1-b)+q[1]*a*(1-b)+q[2]*(1-a)*b+q[3]*a*b)*scale+offset)
 vertical=VerticalTransform();valid=np.array([value if value is not None else 0 for value in heights]);lon,lat,ellipsoid=vertical.convert(points[:,0],points[:,1],valid);undulation=vertical.undulation(points[:,0],points[:,1])
 if not np.isfinite(undulation).all() or np.max(np.abs(undulation))>100 or np.max(np.abs(ellipsoid-valid))>100:raise ValueError('Geoid/ellipsoid unit or datum error exceeds Canadian model range')
 samples=[[heights[i],None if heights[i] is None else float(ellipsoid[i]),float(undulation[i]),float(lon[i]),float(lat[i]),float(points[i,2])] for i in range(len(points))]
 result={**metadata,'acquisitionComplete':True,'missingSamples':sum(h is None for h in heights),'sampleFields':['terrainCGVD2013Metres','terrainWGS84EllipsoidalMetres','geoidUndulationMetres','WGS84Longitude','WGS84Latitude','canonicalChainageMetres'],'samples':samples,'verticalTransformation':vertical.provenance(),'roadSurfaceStatus':'Terrain observations only. Bridge, tunnel and snowshed profiles require separate structure reconstruction. No height is certified drivable.','attribution':['Contains information licensed under the Open Government Licence – Canada.','Natural Resources Canada, CanElevation MRDEM 30 m DTM. In part produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.']}
 content=(json.dumps(result,separators=(',',':'),ensure_ascii=False)+'\n').encode();buffer=io.BytesIO()
 with gzip.GzipFile(filename='',fileobj=buffer,mode='wb',mtime=0,compresslevel=9) as output:output.write(content)
 target=ROOT/'assets/geodata'/('national-elevation-samples'+suffix+'.json.gz');target.write_bytes(buffer.getvalue())
 dump(ROOT/'assets/geodata'/('national-elevation-provenance'+suffix+'.json'),{**metadata,'acquisitionComplete':True,'completedBlocks':len(completed),'missingSamples':result['missingSamples'],'contentSha256':hashlib.sha256(content).hexdigest(),'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'bytes':target.stat().st_size,'verticalTransformation':vertical.provenance(),'blocks':sorted(records,key=lambda r:(r['row'],r['column']))})
 print('Acquired',len(samples),'terrain observations;',result['missingSamples'],'missing;',target.stat().st_size,'compressed bytes',flush=True)
if __name__=='__main__':main()
