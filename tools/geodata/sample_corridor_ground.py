#!/usr/bin/env python3
"""Acquire native HRDEM ground observations at actual adaptive mesh vertices."""
import gzip,hashlib,io,json,math,pathlib,urllib.request
import numpy as np
import rasterio
from rasterio.windows import Window
from pyproj import Transformer
from build_horseshoe import local_frame

ROOT=pathlib.Path(__file__).resolve().parents[2]
URL='https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/2_3-mosaic-1m-dtm.tif'

def main():
 request_path=ROOT/'assets/geodata/road-corridor-height-requests.json';request_bytes=request_path.read_bytes();request=json.loads(request_bytes);points=request['points'];origin=request['origin'];to_dem=Transformer.from_crs(4326,3979,always_xy=True)
 with urllib.request.urlopen(urllib.request.Request(URL,method='HEAD'),timeout=30) as response:headers=dict(response.headers)
 etag=headers.get('ETag') or headers.get('etag');cache=ROOT.parent/'transcanada-geodata-cache'/'hrdem-corridor'/hashlib.sha256(str(etag).encode()).hexdigest()[:16];cache.mkdir(parents=True,exist_ok=True)
 lon=np.array([p['lon'] for p in points]);lat=np.array([p['lat'] for p in points]);x,y=to_dem.transform(lon,lat)
 with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='30',GDAL_HTTP_MAX_RETRY='2',GDAL_CACHEMAX=64*1024*1024):
  with rasterio.open(URL) as source:
   if source.crs.to_epsg()!=3979 or abs(source.transform.a-1)>.0001:raise ValueError('Unexpected HRDEM source grid')
   columns,rows=(~source.transform)*(x,y);columns-=.5;rows-=.5;i=np.floor(columns).astype(int);j=np.floor(rows).astype(int);u=columns-i;v=rows-j;bh,bw=source.block_shapes[0]
   needed=set()
   for di,dj in [(0,0),(1,0),(0,1),(1,1)]:needed.update(zip((j+dj)//bh,(i+di)//bw))
   blocks={};records=[];print('HRDEM corridor source blocks',len(needed),'for',len(points),'vertices',flush=True)
   for index,(by,bx) in enumerate(sorted(needed)):
    by,bx=int(by),int(bx);path=cache/f'{by}-{bx}.npy'
    if path.exists():data=np.load(path,allow_pickle=False)
    else:
     data=source.read(1,window=Window(bx*bw,by*bh,bw,bh));np.save(path,data,allow_pickle=False)
    if data.shape!=(bh,bw):raise ValueError('Incomplete HRDEM raster block')
    blocks[(by,bx)]=data;records.append({'blockRow':by,'blockColumn':bx,'pixelArraySha256':hashlib.sha256(data.tobytes()).hexdigest()})
    if index%20==0:print('Read source blocks',index+1,'of',len(needed),flush=True)
   def values(row,col):
    return np.array([float(blocks[(int(r)//bh,int(c)//bw)][int(r)%bh,int(c)%bw]) for r,c in zip(row,col)])
   h=values(j,i)*(1-u)*(1-v)+values(j,i+1)*u*(1-v)+values(j+1,i)*(1-u)*v+values(j+1,i+1)*u*v
 if not np.isfinite(h).all() or np.any(h<-100) or np.any(h>3000):raise ValueError('Invalid or missing native ground samples')
 frame=local_frame(origin);local=frame(lon,lat,h);flat=[]
 for index,p in enumerate(points):flat.extend([p['x'],round(float(local[1,index]),6),p['z']])
 result={'schemaVersion':1,'sourceId':'nrcan-hrdem-mosaic-1m-2_3-dtm-corridor','sourceUrl':URL,'sourceETag':etag,'sourceLastModified':headers.get('Last-Modified') or headers.get('last-modified'),'acquiredDate':'2026-12-07','requestContentSha256':hashlib.sha256(request_bytes).hexdigest(),'sourceCRS':'EPSG:3979','sourceVerticalDatum':'CGVD2013 orthometric metres','nativeResolutionMetres':1,'origin':origin,'heightConvention':'Same explicitly documented development local-frame datum convention as current road; source ground is converted into local up, with original requested horizontal mesh coordinates preserved.','sampleMethod':'Native1m raster bilinear interpolation at actual adaptive mesh geographic coordinates; no smoothing or road clearance cut is applied to source observations.','points':flat,'orthometricObservations':h.tolist(),'pointCount':len(points),'blockCount':len(needed),'blockProvenance':records,'license':'https://open.canada.ca/en/open-government-licence-canada','attribution':'Natural Resources Canada, CanElevation HRDEM Mosaic1m DTM, source tile2_3. Contains information licensed under the Open Government Licence – Canada.'}
 content=(json.dumps(result,separators=(',',':'),ensure_ascii=False)+'\n').encode();buffer=io.BytesIO()
 with gzip.GzipFile(filename='',fileobj=buffer,mode='wb',mtime=0,compresslevel=9) as output:output.write(content)
 target=ROOT/'assets/geodata/horseshoe-corridor-ground.json.gz';target.write_bytes(buffer.getvalue());print('Acquired corridor observations:',len(points),'vertices;',target.stat().st_size,'compressed bytes',flush=True)
if __name__=='__main__':main()
