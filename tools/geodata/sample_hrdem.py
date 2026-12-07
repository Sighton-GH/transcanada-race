#!/usr/bin/env python3
"""Acquire only required 1 m LiDAR raster blocks for sourced road sample locations."""
import pathlib,json,hashlib,urllib.request
import rasterio
from pyproj import Transformer
ROOT=pathlib.Path(__file__).resolve().parents[2]
m=json.loads((ROOT/'public/world/route-manifest.json').read_text());points=json.loads((ROOT/('public'+m['route']['url'])).read_text())['points']
BASE='https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/2_3-mosaic-1m-'
result={'schemaVersion':1,'source':'Natural Resources Canada HRDEM Mosaic 1 m, tile 2_3','license':'https://open.canada.ca/en/open-government-licence-canada','heightDatum':'CGVD2013','sampleMethod':'Nearest 1 m raster cell at NAD83(CSRS)-to-WGS84 transformed NRN centreline samples','coordinatesSha256':hashlib.sha256(json.dumps([[p['lon'],p['lat']] for p in points],separators=(',',':')).encode()).hexdigest(),'sources':[],'samples':{}}
with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='45'):
 for kind in ['dtm','dsm']:
  url=BASE+kind+'.tif'
  headers=urllib.request.urlopen(urllib.request.Request(url,method='HEAD'),timeout=30).headers
  with rasterio.open(url) as src:
   transform=Transformer.from_crs(4326,src.crs,always_xy=True)
   samples=[float(v[0]) for v in src.sample([transform.transform(p['lon'],p['lat']) for p in points])]
   if any(v< -100 for v in samples):raise ValueError('Missing LiDAR coverage')
   result['samples'][kind]=samples;result['sources'].append({'type':kind,'url':url,'etag':headers.get('ETag'),'lastModified':headers.get('Last-Modified'),'nativeResolutionMetres':1,'sourceCRS':str(src.crs)})
path=ROOT/'assets/geodata/horseshoe-hrdem-samples.json';path.write_text(json.dumps(result,separators=(',',':'))+'\n');print(path,hashlib.sha256(path.read_bytes()).hexdigest())
