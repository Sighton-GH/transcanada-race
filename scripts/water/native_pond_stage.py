"""Bounded native-source still-water estimate for a mapped far pond.

The ordinary profile generator estimates a still-water level at the 30th
percentile of available terrain; the earlier pond was measured only from
coarse points hundreds of metres away. Preserve that estimator and exact
mapped geometry but use the retained native raster inside this specific ring.
This is an estimated water level, not surveyed hydrometry.
"""
import argparse,base64,functools,gzip,hashlib,json,re,sys
from pathlib import Path
import numpy as np
import shapely as sh
from pyproj import Transformer

ROOT=Path(__file__).resolve().parents[2]
SOURCE=ROOT/'assets/geodata/revelstoke-051-pond'
GENERATED=ROOT/'src/world/generated/water-courses.ts'
META=json.loads((SOURCE/'source.json').read_text())

def digest(raw):return hashlib.sha256(raw).hexdigest()
def row_digest(value):return digest(json.dumps(value,separators=(',',':')).encode())

@functools.cache
def native_source():
    raw=(SOURCE/'mrdem-30-crop.f32').read_bytes()
    if digest(raw)!=META['cropSha256']:raise ValueError('Native pond crop checksum mismatch')
    mapped=json.loads(gzip.decompress((ROOT/'tools/surroundings/land-cells.json.gz').read_bytes()))[META['routeId']][META['cell']]
    row=mapped['land'][META['rawLandRow']];packed=row[1][META['ring']]
    if row[0]!=1 or row_digest(row)!=META['rawLandRowSha256'] or row_digest(packed)!=META['ringSha256']:
        raise ValueError('Native pond source boundary changed; review stage support')
    ring=np.cumsum(np.reshape(packed,(-1,2)),axis=0)*.5+np.array([mapped['i'],mapped['j']])*4096
    polygon=sh.Polygon(ring)
    if not polygon.is_valid or tuple(polygon.bounds)!=tuple(META['ringBounds']):raise ValueError('Native pond geometry changed')
    h=np.frombuffer(raw,dtype='<f4').reshape(META['cropShape']);r0,c0,r1,c1=META['cropGlobalWindow'];a,b,c,d,e,f=META['transform']
    if h.shape!=(r1-r0,c1-c0) or not np.isfinite(h).all() or np.any(h==META['nodata']) or (a,b,d,e)!=(30,0,0,-30):raise ValueError('Native pond source layout changed')
    # Match the existing native terrain pipeline (NAD83(CSRS) + CGG2013a -> WGS84).
    sys.path.insert(0,str(ROOT/'tools/geodata'))
    from vertical import VerticalTransform
    x=c+(np.arange(c0,c1)+.5)*a;y=f+(np.arange(r0,r1)+.5)*e;xx,yy=np.meshgrid(x,y)
    lon,lat=Transformer.from_crs(3979,4617,always_xy=True).transform(xx.ravel(),yy.ravel());lon,lat,ell=VerticalTransform().convert(lon,lat,h.ravel())
    origin=json.loads((ROOT/'assets/geodata/hwy1-revelstoke-golden/world/route-d32a8b38abcf79b6.json').read_text())['origin']
    forward=Transformer.from_crs(4979,4978,always_xy=True);O=np.array(forward.transform(origin['lon'],origin['lat'],origin['height']));a,b=np.radians([origin['lon'],origin['lat']]);basis=np.array([[-np.sin(a),np.cos(a),0],[np.cos(a)*np.cos(b),np.sin(a)*np.cos(b),np.sin(b)],[-np.cos(a)*np.sin(b),-np.sin(a)*np.sin(b),np.cos(b)]])
    local=(np.column_stack(forward.transform(lon,lat,ell))-O)@basis.T;inside=sh.contains_xy(polygon,local[:,0],local[:,2]);values=ell[inside]
    if len(values)!=11:raise ValueError('Native pond sample membership changed; review the source')
    # Use the same percentile as profile(..., still=True), without unrelated
    # coarse-bank measurements. The wire format stores centimetres.
    stage=float(np.percentile(values,30));return polygon,stage,values

def native_stage(route,polygon,xy):
    if route!=META['routeId'] or tuple(polygon.bounds)!=tuple(META['ringBounds']):return None
    target,stage,_=native_source()
    if not polygon.equals(target):raise ValueError('Mapped pond has matching bounds but an altered source ring')
    if not all(target.covers(sh.Point(*p)) for p in xy):raise ValueError('Water stations extend beyond the native source body')
    return stage

def integer(data,at):
    n=0;shift=0
    while at<len(data):
        b=data[at];at+=1;n|=(b&127)<<shift;shift+=7
        if not b&128:return ((n>>1)^-(n&1)),at
        if shift>35:raise ValueError('Invalid water course integer')
    raise ValueError('Truncated water course integer')

def number(value):
    n=2*value if value>=0 else -2*value-1;out=bytearray()
    while n>=128:out.append(128+n%128);n//=128
    out.append(n);return bytes(out)

def bodies(data):
    at=0;out=[]
    while at<len(data):
        start=at;header,at=integer(data,at);count,kind=divmod(header,3)
        if count<2:raise ValueError('Invalid water body station count')
        previous=[0]*4;points=[]
        for _ in range(count):
            for j in range(4):delta,at=integer(data,at);previous[j]+=delta
            points.append(previous.copy())
        out.append((kind,points,data[start:at]))
    return out

def encode_body(kind,points):
    previous=[0]*4;out=bytearray(number(3*len(points)+kind))
    for point in points:
        for j in range(4):out.extend(number(point[j]-previous[j]))
        previous=point
    return bytes(out)

def replace_native_body(data):
    """Targeted deterministic regeneration: preserve bytes of every other
    body and the exact x/z/width of the one source-matched stationary pond."""
    polygon,stage,_=native_source();height=round(stage*100);found=[];out=[]
    for i,(kind,points,original) in enumerate(bodies(data)):
        if kind==0 and all(polygon.covers(sh.Point(p[0]/2,p[1]/2)) for p in points):
            if not all(p[2] in (META['oldProfileStageCentiM'],height) for p in points) or len(set(p[2] for p in points))!=1:
                raise ValueError('Unexpected native pond predecessor profile')
            found.append(i);out.append(encode_body(kind,[[p[0],p[1],height,p[3]] for p in points]))
        else:out.append(original)
    if len(found)!=1:raise ValueError('Expected exactly one native-source pond profile')
    return b''.join(out),found[0],height

def run(check=False):
    text=GENERATED.read_text();pattern=re.compile(r'("'+re.escape(META['routeId'])+r'"\s*:\s*")([A-Za-z0-9+/=]+)(")');match=pattern.search(text)
    if not match:raise ValueError('Native pond route missing in generated profiles')
    data=base64.b64decode(match.group(2),validate=True);new,index,height=replace_native_body(data)
    encoded=base64.b64encode(new).decode();result=text[:match.start(2)]+encoded+text[match.end(2):]
    if check and result!=text:raise ValueError('Native pond profile needs regeneration')
    if not check:GENERATED.write_text(result)
    _,_,values=native_source();print('Native pond profile',index,'stage estimate',height/100,'m; source pixels',len(values),'min/max',float(values.min()),float(values.max()))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--check',action='store_true');run(parser.parse_args().check)
