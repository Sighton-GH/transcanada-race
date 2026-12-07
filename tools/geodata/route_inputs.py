"""Shared exact geodesic densification; original source vertices are retained."""
import math
from pyproj import Geod

GEO=Geod(ellps='GRS80')

def densify(points,maximum_spacing):
 if not math.isfinite(maximum_spacing) or maximum_spacing<=0:raise ValueError('Spacing must be positive metres')
 result=[points[0][:]]
 for a,b in zip(points,points[1:]):
  length=b[2]-a[2]
  if length<=0:raise ValueError('Nonmonotonic source chainage')
  count=max(1,math.ceil(length/maximum_spacing))
  if count>1:
   for k,(lon,lat) in enumerate(GEO.npts(a[0],a[1],b[0],b[1],count-1),start=1):result.append([lon,lat,a[2]+length*k/count])
  result.append(b[:])
 return result
