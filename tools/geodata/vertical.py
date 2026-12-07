"""Explicit CGVD2013(CGG2013a) -> NAD83 ellipsoid -> WGS84 ellipsoid.

The generic NRN NAD83(CSRS) epoch is not specified; the published 1 m Helmert
operation is used and recorded. No sub-metre survey accuracy is claimed.
"""
import hashlib,pathlib,urllib.request
import numpy as np
import rasterio
from pyproj import CRS,Transformer

GEOID_URL='https://cdn.proj.org/ca_nrc_CGG2013an83.tif'
GEOID_SHA256='a129e9e9b023bb5c7133b3a91e41f1d528892fc28e99dcecb251cd71292968cb'

class VerticalTransform:
 def __init__(self,cache=pathlib.Path('/tmp/tcr-cgg2013a-nad83.tif')):
  if not cache.exists():
   with urllib.request.urlopen(GEOID_URL,timeout=45) as response:data=response.read()
   if hashlib.sha256(data).hexdigest()!=GEOID_SHA256:raise ValueError('Geoid source version changed; review before accepting')
   temporary=cache.with_suffix('.download');temporary.write_bytes(data);temporary.replace(cache)
  if hashlib.sha256(cache.read_bytes()).hexdigest()!=GEOID_SHA256:raise ValueError('Geoid cache checksum mismatch')
  with rasterio.open(cache) as source:
   self.scale=source.scales[0];self.offset=source.offsets[0]
   self.grid=source.read(1).astype(np.float64)*self.scale+self.offset;self.transform=source.transform
  self.to_wgs=Transformer.from_crs(CRS.from_epsg(4617).to_3d(),4979,always_xy=True)
 def undulation(self,lon,lat):
  lon=np.asarray(lon);lat=np.asarray(lat);col,row=(~self.transform)*(lon,lat);col-=.5;row-=.5
  i=np.floor(col).astype(int);j=np.floor(row).astype(int);u=col-i;v=row-j
  if np.any(i<0) or np.any(j<0) or np.any(i>=self.grid.shape[1]-1) or np.any(j>=self.grid.shape[0]-1):raise ValueError('Position outside CGG2013a grid')
  return self.grid[j,i]*(1-u)*(1-v)+self.grid[j,i+1]*u*(1-v)+self.grid[j+1,i]*(1-u)*v+self.grid[j+1,i+1]*u*v
 def convert(self,lon,lat,orthometric_height):
  return self.to_wgs.transform(lon,lat,np.asarray(orthometric_height)+self.undulation(lon,lat))
 def provenance(self):
  return {'model':'CGG2013a NAD83(CSRS)v6 geoid undulation','source':GEOID_URL,'sourceSha256':GEOID_SHA256,'sourceRasterScaleApplied':self.scale,'sourceRasterOffsetApplied':self.offset,'license':'https://open.canada.ca/en/open-government-licence-canada','method':'Apply GeoTIFF band scale/offset before bilinear geoid undulation N; NAD83 ellipsoidal h = CGVD2013 orthometric H + N; published NAD83(CSRS) to WGS84 (2) 3D Helmert','horizontalTransformationAccuracyMetres':1,'epochLimitation':'NRN generic NAD83(CSRS) source does not identify coordinate epoch; no sub-metre surveying claim'}
