"""Offline check of the selected bare-ground observations against saved open Sentinel-2 crops.
Requires NumPy and GDAL Python bindings. No network calls or credentials."""
import hashlib
import json
from pathlib import Path
import numpy as np
from osgeo import osr

HERE=Path(__file__).resolve().parent
manifest=json.loads((HERE/'crop-manifest.json').read_text())
selected=json.loads((HERE/'observations.json').read_text())
acquisitions=json.loads((HERE/'source-items.json').read_text())
assert len(manifest['results'])==len(acquisitions)==2
src=osr.SpatialReference();src.ImportFromEPSG(32611);src.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
dst=osr.SpatialReference();dst.ImportFromEPSG(4326);dst.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
convert=osr.CoordinateTransformation(src,dst)
seen=set()
for o in selected['observations']:
    x,y=o['utmTopLeft'];assert (x,y) not in seen;seen.add((x,y))
    polygon=[convert.TransformPoint(X,Y)[:2] for X,Y in [(x,y),(x+10,y),(x+10,y-10),(x,y-10),(x,y)]]
    assert np.allclose(polygon,o['cornersLonLat'],rtol=0,atol=1e-8)
for i,c in enumerate(manifest['results']):
    stac=next(a for a in acquisitions if a['id']==c['id'])
    assert stac['properties']['datetime']==c['datetime']==selected['dates'][i]
    f=HERE/c['cropFile'];assert hashlib.sha256(f.read_bytes()).hexdigest()==c['cropSha256']
    with np.load(f,allow_pickle=False) as a:
        for key,m in c['assets'].items():
            assert stac['assets'][key]['href']==m['href']
            assert hashlib.sha256(a[key].tobytes()).hexdigest()==m['sha256']
            assert list(a[key].shape)==m['shape'] and str(a[key].dtype)==m['dtype']
        x0,y0,x1,y1=c['bboxUTM11']
        for o in selected['observations']:
            x,y=o['utmTopLeft']
            # Top-left y falls on the northern edge of the row, so use its centre.
            r=int((y1-(y-5))/10);col=int((x+5-x0)/10)
            assert 0<=r<120 and 0<=col<120
            red=int(a['red'][r,col]);nir=int(a['nir'][r,col]);assert red and nir
            red=red*.0001-.1;nir=nir*.0001-.1;value=(nir-red)/(nir+red)
            qa=int(a['scl'][r//2,col//2])
            assert qa==o['scl'][i]==5 and -.05<=value<.25 and abs(value-o['ndvi'][i])<=.00000501
assert len(seen)==selected['sampleCount']==193
print('Verified 193 unique two-date observations from hash-verified source crops; no network access.')
