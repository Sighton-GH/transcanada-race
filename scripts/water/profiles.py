"""Offline compilation of the shipped OSM water and package elevation samples.
Requires Python 3.11+, numpy, scipy, pyproj, shapely >=2.1. Run at repository root.
"""
from pathlib import Path
import tempfile,subprocess
import functools,json,gzip,math,base64
import numpy as np
import shapely as sh
from pyproj import Transformer
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra,connected_components
from scipy.optimize import isotonic_regression
from scipy.ndimage import median_filter,gaussian_filter1d

import os
spec=json.load(open(os.environ.get('TCR_ROUTE','tools/legs/highway-1.json')))
legs=spec if 'legs' in spec else json.load(open(spec['legsFile']))
forward=Transformer.from_crs(4979,4978,always_xy=True)
inverse=Transformer.from_crs(4978,4979,always_xy=True)
def frame(p):
    x,y,h=p['lon'],p['lat'],p['height']
    a,b=np.radians([x,y])
    return np.array(forward.transform(x,y,h)),np.array([[-np.sin(a),np.cos(a),0],[np.cos(a)*np.cos(b),np.sin(a)*np.cos(b),np.sin(b)],[-np.cos(a)*np.sin(b),-np.sin(a)*np.sin(b),np.cos(b)]])
def parts(g):
    if g.geom_type=='Polygon':
        if g.area>2:yield g
    elif hasattr(g,'geoms'):
        for a in g.geoms:yield from parts(a)
def points(flat,o):
    return np.cumsum(np.reshape(flat,(-1,2)),axis=0)*.5+o
def evenodd(lines):
    """The area inside an outline by the even-odd rule, as the game fills it (land-map.ts). Its lines are the banks as they were
    mapped: often each is only a part of the ring, so no line may be closed on its own."""
    a=np.vstack([l[:-1] for l in lines]);b=np.vstack([l[1:] for l in lines])
    faces=sh.get_parts(sh.polygonize([sh.unary_union([sh.LineString(l) for l in lines])]))
    inside=[]
    for face in faces:
        at=face.representative_point();x,y=at.x,at.y
        row=(a[:,1]>y)!=(b[:,1]>y);u,v=a[row],b[row]
        cuts=u[:,0]+(v[:,0]-u[:,0])*(y-u[:,1])/(v[:,1]-u[:,1])
        if len(cuts)%2==0 and (cuts<x).sum()%2:inside.append(face)
    return sh.union_all(inside) if inside else None
# So far past its own survey a package still reads the next one's, metres.
NEXT_M=12000
@functools.cache
def loaded(name):
    return survey(next(l for l in legs['legs'] if l['id']==name))
def load(leg):
    return loaded(leg['id'])
def survey(leg):
    folder=Path(leg['world'])
    ground=json.load(open(folder/'route-manifest.json'))['terrain']['url'].rsplit('/',1)[-1]
    origin,basis=frame(json.load(open(folder/ground))['origin'])
    samples=[]
    for file in sorted((folder/'stream-pilot').glob('*.bin')):
        tile=json.load(gzip.open(file))
        t,m=frame(tile['pilotMeshOrigin'])
        for item in tile['pilotSurfaces']:
            if item['kind']!='terrain':continue
            offset=np.reshape(item['positions'],(-1,3))@m
            coords=offset@basis.T+(t-origin)@basis.T
            height=inverse.transform(*(offset+t).T)[2]
            samples.append(np.column_stack([coords[:,[0,2]],height]))
    polygons=[];lines=[]
    for file in sorted((folder/'land').glob('*.json')):
        cell=json.load(open(file));o=np.array([cell['i'],cell['j']])*4096
        for k,outlines,*_ in cell['land']:
            if k!=1:continue
            g=evenodd([points(flat,o) for flat in outlines if len(flat)>=4])
            if g is not None:polygons.append(g)
        for half,flat in cell['rivers']:
            if len(flat)>=4:lines.append(sh.LineString(points(flat,o)))
    roads=np.fromfile(Path(road_dir)/(leg["routeId"]+".bin"),dtype="<f8").reshape(-1,2)
    if not samples:raise ValueError((leg["id"],"no terrain surfaces"))
    terrain=np.vstack(samples)
    valid=np.isfinite(terrain).all(axis=1)
    if not valid.all():print(leg["id"],"omitted nonfinite terrain",int((~valid).sum()))
    samples=[terrain[valid]]
    if not valid.any():raise ValueError((leg["id"],"all terrain samples missing"))
    return origin,basis,np.vstack(samples),roads,list(parts(sh.union_all(polygons,grid_size=.5))),lines
def centre(g):
    """Longest path through the interior Voronoi edges, not a road projection."""
    if g.length<480:return None
    step=max(4,min(55,g.area/g.length*.48))
    ring=g.simplify(step*.18).segmentize(step)
    vor=sh.voronoi_polygons(ring,only_edges=True)
    edges=sh.get_parts(vor)
    sh.prepare(g)
    inside=edges[sh.contains(g,edges)]
    if len(inside)<2:return None
    coords,idx=np.unique(sh.get_coordinates(inside).round(2),axis=0,return_inverse=True)
    a,b=idx.reshape(-1,2).T
    lengths=np.linalg.norm(coords[b]-coords[a],axis=1)
    graph=coo_matrix((lengths,(a,b)),shape=(len(coords),len(coords))).tocsr()
    _,labels=connected_components(graph,directed=False)
    i=np.flatnonzero(labels==np.bincount(labels).argmax())[0]
    for _ in range(2):
        dist,prev=dijkstra(graph,directed=False,indices=i,return_predecessors=True)
        i=np.argmax(np.where(np.isfinite(dist),dist,-1))
    if dist[i]<180:return None
    path=[coords[i]]
    while prev[i]>=0:
        i=prev[i];path.append(coords[i])
    return sh.LineString(path).simplify(5)

def downhill(h,trust,up):
    """The line that only rises (or only falls) and lies closest to the readings. Distances count and not their squares, so a
    stretch that was measured on the valley's side can't pull the river's level with it; readings that are too high, on a bank,
    are likelier than readings that are too low."""
    x=isotonic_regression(h,weights=trust,increasing=up).x
    for _ in range(60):
        r=h-x
        x=isotonic_regression(h,weights=trust*np.where(r>0,.35,.65)/np.maximum(np.abs(r),.4),increasing=up).x
    # A reading that is far off counts as wrong, not as more wrong: a side of the valley says nothing about the way a river runs.
    r=np.clip(h-x,-12,12)
    return x,float(np.sum(trust*np.where(r>0,.35*r,-.65*r)))

def profile(xy,h,width,still,seen=None):
    """Water levels at the stations of a line. `seen` tells which stations have ground of their own: the others only follow."""
    seen=np.ones(len(h),bool) if seen is None or not seen.any() else seen
    if still:return np.full(len(h),np.percentile(h[seen],30))
    # Remove isolated high banks before the fit.
    h=median_filter(h,size=min(7,2*((len(h)-1)//2)+1),mode='nearest')
    trust=np.where(seen,1.,1e-6)
    # Which way a river runs is what all its readings say together, not what stands at its two ends.
    rise,fall=downhill(h,trust,True),downhill(h,trust,False)
    return gaussian_filter1d(rise[0] if rise[1]<=fall[1] else fall[0],1.4,mode='nearest')

def settle(xy,height,width):
    """A wide river nowhere falls faster than 12 m in a kilometre: above that the readings were of the valley's side."""
    if np.median(width)<45:return height
    height=height.copy();step=np.linalg.norm(np.diff(xy,axis=0),axis=1)
    for i in range(len(height)-2,-1,-1):height[i]=min(height[i],height[i+1]+.012*step[i])
    return height

def fork(xy,h,seen):
    """Where two rivers meet in one outline the longest line through it comes down the one and goes up the other: the station
    of the meeting, or None. One direction for all of it would lay both rivers at the height of their middle reaches."""
    n=len(h);short=max(48,n//8)
    if n<2*short+12 or seen.sum()<40:return None
    along=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(xy,axis=0),axis=1))])
    h=median_filter(h,size=7,mode='nearest');trust=np.where(seen,1.,1e-6)
    one=min(downhill(h,trust,True)[1],downhill(h,trust,False)[1])
    def cost(k):
        down,up=downhill(h[:k],trust[:k],False),downhill(h[k:],trust[k:],True)
        # Both have to be rivers: some of each was measured, and each falls towards the meeting.
        falls=down[0][0]-down[0][-1],up[0][-1]-up[0][0]
        if min(seen[:k].mean(),seen[k:].mean())<.2:return np.inf
        if min(seen[:k].sum(),seen[k:].sum())<12 or min(falls)<3 or falls[0]>.02*along[k] or falls[1]>.02*(along[-1]-along[k]):return np.inf
        return down[1]+up[1]
    step=max(1,n//48)
    coarse=range(short,n-short,step);best=min(coarse,key=cost)
    best=min(range(max(short,best-step),min(n-short,best+step+1),max(1,step//6)),key=cost)
    return best if cost(best)<.7*one else None

def beside(leg):
    """The survey and the road of the packages before and after, in this one's frame: a river runs on past the end of the package,
    and only the next one has measured it there."""
    if 'legs' not in legs or leg not in legs['legs']:return
    k=legs['legs'].index(leg);o,r=load(leg)[:2]
    for other in legs['legs'][max(0,k-1):k]+legs['legs'][k+1:k+2]:
        O,R,P,Q,*_=load(other)
        def into(x,z,h):
            xyz=O+np.column_stack((x,np.zeros(len(x)),z))@R
            lon,lat,_=inverse.transform(*xyz.T)
            return (np.column_stack(forward.transform(lon,lat,h))-o)@r.T
        yield np.column_stack([into(P[:,0],P[:,1],P[:,2])[:,[0,2]],P[:,2]]),into(Q[:,0],Q[:,1],np.zeros(len(Q)))[:,[0,2]]
def compile_leg(leg):
    o,r,p,q,areas,lines=load(leg)
    low,high=p[:,:2].min(axis=0)-NEXT_M,p[:,:2].max(axis=0)+NEXT_M
    own=cKDTree(q[:,:2])
    for P,Q in beside(leg):
        p=np.vstack([p,P[((P[:,:2]>low)&(P[:,:2]<high)).all(axis=1)]]);q=np.vstack([q,Q])
    tree=cKDTree(p[:,:2]);road=cKDTree(q[:,:2])
    # Mask pavement samples from either carriageway before fitting the bed.
    outside=road.query(p[:,:2])[0]>=18
    if outside.sum()<16:raise ValueError((leg["id"],"missing off-road terrain"))
    p=p[outside];tree=cKDTree(p[:,:2])
    bodies=[]; skips=0
    def keep(xy,height,width,kind):
        """Every line runs downstream."""
        if height[0]<height[-1]:xy=xy[::-1];height=height[::-1];width=width[::-1]
        bodies.append((xy,settle(xy,height,width) if kind==1 else height.copy(),width,kind))
    def add(g,line,brook):
        nonlocal skips
        if line is None:
            # Small pond. Place its reference inside the outline.
            point=np.array(g.representative_point().coords)[0]
            xy=np.array([point,point+[.25,0]])
        else:
            count=max(2,math.ceil(line.length/(44 if brook else 62))+1)
            xy=sh.get_coordinates(sh.line_interpolate_point(line,np.linspace(0,line.length,count)))
        if own.query(xy)[0].min()>2800 and (brook or g.area<1e6):skips+=1;return
        width=np.full(len(xy),2.) if brook else np.maximum(3.,sh.distance(sh.points(xy),g.boundary))
        dist,idx=tree.query(xy,k=7 if brook else 16)
        h=np.percentile(p[idx,2],35 if brook else 20,axis=1)
        ok=dist[:,0]<np.clip(width*.9,90,150)
        seen=ok
        # Water with an outline can still be read inside it, further down.
        if brook and not ok.any():
            skips+=1
            return
        if ok.any():h=np.interp(np.arange(len(h)),np.flatnonzero(ok),h[ok])
        basin=None
        corridor=None
        if not brook and g.area>25000:
            # Use terrain inside the polygon even if the valley centre is
            # outside the strip surveyed by this package.
            x,z,X,Z=g.bounds
            idx=tree.query_ball_point([(x+X)/2,(z+Z)/2],np.hypot(X-x,Z-z)*.5)
            near=p[idx]
            inside=near[sh.contains_xy(g,near[:,0],near[:,1])]
            if len(inside)>12:
                stations=cKDTree(xy).query(inside[:,:2])[1]
                order=np.argsort(stations)
                groups=np.split(inside[order,2],np.flatnonzero(np.diff(stations[order]))+1)
                h=np.interp(np.arange(len(xy)),np.unique(stations),[np.percentile(group,23) for group in groups])
                seen=np.isin(np.arange(len(xy)),stations)
                if len(inside)>100:
                    # On wide impounded reaches a long unsampled arm can make
                    # the cross-section sequence mostly bank elevations. Bound
                    # its influence by the observed low-water stratum.
                    low,mid=np.percentile(inside[:,2],[8,50])
                    if np.median(width)>90 and mid-low<7 and np.percentile(h,50)>mid+9:
                        corridor=(low-.3,mid)

                    bins,counts=np.unique(np.round(inside[:,2]*2),return_counts=True)
                    mode=bins[np.argmax(counts)]/2
                    if max(counts)>.22*len(inside) and np.percentile(inside[:,2],10)>mode-2:
                        basin=np.median(inside[np.abs(inside[:,2]-mode)<.5,2])
        if not brook and not ok.any() and not seen.any() and np.ptp(h)>60:
            # Only the mountains around it were surveyed, not the valley it lies in.
            print(leg['id'],'left out: nobody measured near it',round(g.area/1e6,2),flush=True)
            return
        good=np.flatnonzero(np.isfinite(h))
        if not len(good):
            print(leg["id"],"omitted water without a local datum")
            return
        if len(good)<len(h):h=np.interp(np.arange(len(h)),good,h[good])
        span=np.percentile(h,85)-np.percentile(h,15)
        # Long narrow bodies with a measurable fall are channels. A broad
        # connected basin keeps one level, including its arms and islands.
        still=not brook and (line is None or span<1.3 or line.length<np.median(width)*8 or
                (g.area/g.length>325 or (basin is not None and span<4)) or (np.percentile(width,80)>360 and span<9))
        meeting=None if brook or still or corridor is not None or g.area<2e5 else fork(xy,h,seen)
        if meeting is not None:
            print(leg['id'],round(g.area/1e6,1),'two rivers meet at station',meeting,'of',len(xy),flush=True)
            for part in (slice(0,meeting+1),slice(meeting,None)):
                keep(xy[part],profile(xy[part],h[part],width[part],False,seen[part]),width[part],1)
            # Both arrive at one level.
            (_,a,*_),(_,b,*_)=bodies[-2:]
            low=min(a[-1],b[-1]);np.minimum.at(a,len(a)-1,low);np.minimum.at(b,len(b)-1,low)
            return
        height=profile(xy,h,width,still,seen)
        if not brook and line is not None:
            # Low, frequent readings are more reliable than isolated mountains
            # sampled at the edge of a wide reservoir.
            if still and len(h)>20:
                bins=np.round(h*2)
                mode=np.unique(bins,return_counts=True)
                frequent=mode[0][np.argmax(mode[1])]
                if max(mode[1])>len(h)*.12:height[:]=np.median(h[bins==frequent])
        if still and basin is not None: height[:]=basin
        if corridor is not None and not still:
            lo,hi=corridor
            # Retain the measured downstream direction with clipped samples.
            height=profile(xy,np.clip(h,lo,hi),width,False,seen)
            if np.ptp(height)<.1:height[:]=lo
        if not brook and g.area>1e6:
            print(leg['id'],round(g.area/1e6,1),round(g.area/g.length),len(xy),round(np.median(width)),round(span,2),'lake' if still else 'river',round(height[0],1),round(height[-1],1),flush=True)
        keep(xy,height,width,0 if still else 2 if brook else 1)
    for g in sorted(areas,key=lambda a:-a.area):add(g,centre(g),False)
    # Join clipped, repeated linework without joining tributaries at a fork.
    merged=sh.line_merge(sh.union_all(lines,grid_size=.5))
    for line in sh.get_parts(merged):
        if line.length>1:add(None,line,True)
    print(leg['id'],'profiles',len(bodies),sum(len(a) for a,*_ in bodies),'distant',skips,flush=True)
    return o,r,bodies

def given(leg):
    """The levels that a made road brings along, instead of a reading of the banks."""
    folder=Path(leg['world']);file=json.load(open(folder/'route-manifest.json'))['terrain']['url'].rsplit('/',1)[-1]
    o,r=frame(json.load(open(folder/file))['origin']);bodies=[]
    for body in json.load(open(spec['generator']['waterLevels']))['bodies']:
        lat,lon,h,half=np.array(body['points'],float).T
        xy=((np.column_stack(forward.transform(lon,lat,h))-o)@r.T)[:,[0,2]]
        bodies.append((xy,np.minimum.accumulate(h),half,body['kind']))
    return o,r,bodies

def encode(bodies):
    out=bytearray()
    def number(v):
        v=2*int(v) if v>=0 else -2*int(v)-1
        while v>=128:
            out.append(128+v%128);v//=128
        out.append(v)
    for xy,h,width,kind in bodies:
        if not np.isfinite(h).all() or np.any(np.diff(h)>1e-5):raise ValueError("Invalid downstream levels")
        number(3*len(h)+kind)
        prev=np.zeros(4,dtype=int)
        for point in np.rint(np.column_stack((xy*2,h*100,width))).astype(int):
            for v in (point-prev):number(v)
            prev=point
    return base64.b64encode(out).decode('ascii')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as road_dir:
        if (spec.get('generator') or {}).get('waterLevels'):
            packages=[given(leg) for leg in legs["legs"]]
        else:
            subprocess.run(["node","scripts/water/roads.mjs",road_dir],check=True)
            from continuity import join_channels
            packages=[compile_leg(leg) for leg in legs["legs"]]
            join_channels(packages,forward,inverse)
        data={leg["routeId"]:encode(package[2]) for leg,package in zip(legs["legs"],packages)}
    Path('src/world/generated/water-courses.ts').write_text(
        '// Generated by python3 scripts/water/profiles.py. OSM contributors (ODbL), package elevation sources in docs/DATA-PROVENANCE.md.\n'
        +'export const COURSES:Readonly<Record<string,string>>='+json.dumps(data,indent=2)+';\n')
