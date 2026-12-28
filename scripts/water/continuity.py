"""Tie nearby, compatible water stations in adjacent package frames."""
import numpy as np
from scipy.spatial import cKDTree

def join_channels(packages,forward,inverse):
    def sample(package):
        origin,basis,bodies=package
        coords=[]
        refs=[]
        for i,(xy,h,width,kind) in enumerate(bodies):
            # Recover horizontal position before applying ellipsoid water level.
            xyz=origin+np.column_stack((xy[:,0],np.zeros(len(h)),xy[:,1]))@basis
            lon,lat,_=inverse.transform(*xyz.T)
            coords.extend(np.column_stack(forward.transform(lon,lat,h)))
            refs.extend((i,j) for j in range(len(h)))
        return np.asarray(coords),refs
    ties=[]
    last=None
    for package in packages:
        locations,refs=sample(package)
        if last is not None and len(locations) and len(last[0]):
            points,old,prior=last
            distance,index=cKDTree(locations).query(points,distance_upper_bound=45)
            reverse=cKDTree(points).query(locations)[1]
            for k,d in enumerate(distance):
                if not np.isfinite(d) or reverse[index[k]]!=k:continue
                a,i=old[k];b,j=refs[index[k]]
                xy,h,w,kind=prior[2][a];uv,y,r,other=package[2][b]
                if kind!=other or max(w[i],r[j])>4*min(w[i],r[j]):continue
                if d>max(10,min(44,w[i]+r[j])) or abs(h[i]-y[j])>min(12,3+.3*w[i]):continue
                if kind:
                    s=xy[min(i+1,len(h)-1)]-xy[max(0,i-1)]
                    t=uv[min(j+1,len(y)-1)]-uv[max(0,j-1)]
                    if s@t<.65*np.linalg.norm(s)*np.linalg.norm(t):continue
                ties.append((h,i,y,j,kind))
        last=locations,refs,package
    # Global lower envelope. Each contact has a strictly local floor so a
    # spurious chain through nearby channels cannot drain an entire valley.
    floors={id(h):h.copy()-min(12,3+float(np.median(w))*.3)
            for _,_,bodies in packages for _,h,w,_ in bodies}
    for _ in range(12):
        changed=0
        for h,i,y,j,kind in ties:
            level=min(h[i],y[j])
            for values,k in ((h,i),(y,j)):
                if values[k]<=level+.002:continue
                begin=k if kind else 0
                target=np.maximum(floors[id(values)][begin:],np.minimum(values[begin:],level))
                values[begin:]=target
                changed+=1
        if not changed:break
    unresolved=sum(abs(a[i]-b[j])>.01 for a,i,b,j,_ in ties)
    print('Adjacent package ties',len(ties),'unresolved (local floor)',unresolved)
    return unresolved
