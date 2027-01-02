"""Source-backed complete Schkam Lake profile; bounded targeted regeneration.

The old still body only spans the eastern lake. The exact source shoreline
repair recovered its west basin, where the stale profile selected tributaries
or terrain fallback. Regenerate one body from the complete fitted source lake
using the existing centreline, spacing, widths and native still-water estimator.
The result is an estimated level, not surveyed hydrometry.
"""
import argparse,base64,functools,json,re,sys
from pathlib import Path
import numpy as np
import shapely as sh
from pyproj import Transformer
from native_pond_stage import ROOT,GENERATED,bodies,digest,encode_body,row_digest

SOURCE=ROOT/'assets/geodata/schkam-lake-stage'
META=json.loads((SOURCE/'source.json').read_text())

@functools.cache
def native_grid():
    from profiles import frame
    route=(ROOT/META['sectionDir']/META['routeFile']).read_bytes()
    if digest(route)!=META['routeSha256']:raise ValueError('Schkam Lake source route changed')
    raw=(SOURCE/'mrdem-30-crop.f32').read_bytes()
    if digest(raw)!=META['cropSha256']:raise ValueError('Schkam Lake native crop checksum mismatch')
    h=np.frombuffer(raw,dtype='<f4').reshape(META['cropShape']);r0,c0,r1,c1=META['cropGlobalWindow'];a,b,c,d,e,f=META['transform']
    if h.shape!=(r1-r0,c1-c0) or not np.isfinite(h).all() or np.any(h==META['nodata']) or (a,b,d,e)!=(30,0,0,-30):raise ValueError('Schkam Lake native source layout changed')
    sys.path.insert(0,str(ROOT/'tools/geodata'))
    from vertical import VerticalTransform
    x=c+(np.arange(c0,c1)+.5)*a;y=f+(np.arange(r0,r1)+.5)*e;xx,yy=np.meshgrid(x,y)
    lon,lat=Transformer.from_crs(3979,4617,always_xy=True).transform(xx.ravel(),yy.ravel());lon,lat,ell=VerticalTransform().convert(lon,lat,h.ravel())
    O,basis=frame(json.loads(route)['origin']);forward=Transformer.from_crs(4979,4978,always_xy=True)
    local=(np.column_stack(forward.transform(lon,lat,ell))-O)@basis.T
    return lat,lon,ell,local

@functools.cache
def native_source():
    from profiles import evenodd,points
    section=ROOT/META['sectionDir']; route=(section/META['routeFile']).read_bytes()
    if digest(route)!=META['routeSha256'] or digest((ROOT/META['relationFile']).read_bytes())!=META['relationFileSha256']:
        raise ValueError('Schkam Lake source route or relation changed')
    polygons=[]
    for source in META['cells']:
        raw=(section/'land'/source['file']).read_bytes()
        if digest(raw)!=source['sha256']:raise ValueError('Schkam Lake fitted source cell changed')
        cell=json.loads(raw);row=cell['land'][source['row']]
        if row[0]!=1 or row_digest(row)!=source['rowSha256']:raise ValueError('Schkam Lake source row changed')
        polygons.append(evenodd([points(flat,np.array([cell['i'],cell['j']])*4096) for flat in row[1] if len(flat)>=4]))
    polygon=sh.union_all(polygons,grid_size=.5)
    if not polygon.is_valid or polygon.geom_type!='Polygon' or tuple(polygon.bounds)!=tuple(META['fittedBounds']) or polygon.area!=META['fittedAreaM2']:
        raise ValueError('Schkam Lake source shape changed')
    # The exact fitted source rows, bounds and area already ensure provenance;
    # canonical WKB additionally catches changed topology within the same extent.
    if digest(polygon.normalize().wkb)!=META['fittedNormalizedWkbSha256']:
        raise ValueError('Schkam Lake source topology changed')
    _,_,ell,local=native_grid()
    inside=sh.contains_xy(polygon,local[:,0],local[:,2]);values=ell[inside]
    if len(values)!=META['nativeFittedInsideCount']:raise ValueError('Schkam Lake native sample membership changed')
    return polygon,float(np.percentile(values,30)),values

def native_stage(route,polygon,xy):
    if route!=META['routeId'] or tuple(polygon.bounds)!=tuple(META['fittedBounds']):return None
    target,stage,_=native_source()
    if not polygon.equals(target):raise ValueError('Schkam Lake source geometry changed inside its bounds')
    if not all(target.covers(sh.Point(*p)) for p in xy):raise ValueError('Schkam Lake profile extends past source polygon')
    return stage

def complete_body():
    from profiles import centre,encode
    polygon,stage,_=native_source();line=centre(polygon)
    if line is None:raise ValueError('Schkam Lake source centreline missing')
    count=max(2,int(np.ceil(line.length/62))+1)
    xy=sh.get_coordinates(sh.line_interpolate_point(line,np.linspace(0,line.length,count)))
    widths=np.maximum(3.,sh.distance(sh.points(xy),polygon.boundary))
    if native_stage(META['routeId'],polygon,xy)!=stage:raise ValueError('Schkam Lake native source mismatch')
    encoded=base64.b64decode(encode([(xy,np.full(count,stage),widths,0)]),validate=True)
    if digest(encoded)!=META['expectedProfileSha256']:raise ValueError('Schkam Lake full profile changed')
    return encoded

def replace_profile(data):
    replacement=complete_body();old=encode_body(0,META['oldBodyPoints'])
    if digest(old)!=META['oldBodySha256']:raise ValueError('Schkam Lake old source profile changed')
    records=bodies(data)
    found=[i for i,(_,_,raw) in enumerate(records) if raw in (old,replacement)]
    if found!=[META['oldBodyIndex']]:raise ValueError('Schkam Lake old profile missing, moved or duplicated')
    index=found[0]
    return b''.join(replacement if i==index else raw for i,(_,_,raw) in enumerate(records)),index

def run(check=False):
    text=GENERATED.read_text();match=re.search(r'("'+re.escape(META['routeId'])+r'"\s*:\s*")([A-Za-z0-9+/=]+)(")',text)
    if not match:raise ValueError('Schkam Lake route missing from generated profiles')
    data=base64.b64decode(match.group(2),validate=True);new,index=replace_profile(data);result=text[:match.start(2)]+base64.b64encode(new).decode('ascii')+text[match.end(2):]
    if check and result!=text:raise ValueError('Schkam Lake profile needs regeneration')
    if not check:GENERATED.write_text(result)
    _,stage,values=native_source();print('Schkam Lake profile',index,'native estimate',stage,'m; source pixels',len(values),'min/max',float(values.min()),float(values.max()))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');run(parser.parse_args().check)
