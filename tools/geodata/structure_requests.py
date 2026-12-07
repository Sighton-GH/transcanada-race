#!/usr/bin/env python3
"""Exact canonical structure samples; never substitute DSM roofs for tunnel roads."""
import bisect, gzip, hashlib, json, math, pathlib
from pyproj import Geod

ROOT = pathlib.Path(__file__).resolve().parents[2]
GEO = Geod(ellps='GRS80')

def encode(value):
    return (json.dumps(value,separators=(',',':'),ensure_ascii=False,allow_nan=False)+'\n').encode()

def candidate(version=''):
    if version and not all(c.isalnum() or c=='-' for c in version): raise ValueError('Invalid candidate version')
    suffix='-'+version if version else ''
    raw = gzip.decompress((ROOT/'assets/geodata'/('national-route-candidate'+suffix+'.json.gz')).read_bytes())
    return json.loads(raw), hashlib.sha256(raw).hexdigest()

def groups(data):
    result=[]
    for section in data['sourceSections']:
        if section['structure'] in ['None','Unknown']: continue
        if result and result[-1]['structureId']==section['structureId'] and result[-1]['structure']==section['structure'] and abs(result[-1]['endChainage']-section['startChainage'])<1e-5:
            group=result[-1]; group['endChainage']=section['endChainage']; group['endVertex']=section['endVertex']; group['sourceIds'].append(section['sourceId'])
        else:
            group={key:section[key] for key in ['structure','structureId','province','startChainage','endChainage','startVertex','endVertex']}
            group['sourceIds']=[section['sourceId']]; result.append(group)
    for group in result:
        group['id']='structure-'+hashlib.sha256('|'.join(group['sourceIds']).encode()).hexdigest()[:20]
    return result

def requests(data, spacing=4.0, offsets=(-2.,-1.,0.,1.,2.)):
    if not 0<spacing<=12: raise ValueError('Structure sample spacing must be in (0,12] metres')
    points=data['points']; chainages=[p[2] for p in points]; length=chainages[-1]
    result=[]; structures=groups(data)
    def position(c):
        index=min(len(points)-2,max(0,bisect.bisect_right(chainages,c)-1));a,b=points[index:index+2]
        azimuth,_,distance=GEO.inv(*a[:2],*b[:2]); lon,lat,_=GEO.fwd(*a[:2],azimuth,distance*(c-a[2])/(b[2]-a[2]))
        return lon,lat,azimuth
    for group in structures:
        start,end=group['startChainage'],group['endChainage']; count=math.ceil((end-start)/spacing)
        cs={start+(end-start)*i/count for i in range(count+1)}
        cs.update(p[2] for p in points[group['startVertex']:group['endVertex']+1])
        cs.update(max(0,min(length,c)) for c in [start-40,start-20,start-8,end+8,end+20,end+40])
        group['requestStart']=len(result)
        for c in sorted(cs):
            lon,lat,azimuth=position(c)
            for offset in offsets:
                x,y,_=GEO.fwd(lon,lat,azimuth+90,offset)
                result.append([group['id'],c,offset,x,y])
        group['requestEnd']=len(result)
    return structures,result

if __name__=='__main__':
    data,digest=candidate(); structure,points=requests(data)
    print(json.dumps({'candidateContentSha256':digest,'structureGroups':len(structure),'observationRequests':len(points)}))
