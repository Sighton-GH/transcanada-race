"""Colab: run with a route GeoJSON LineString or a route JSON points file as argv[1].
Outputs one gzip for build-surroundings.mjs --furniture furniture.json.gz.
© OpenStreetMap contributors, ODbL 1.0. Retain only classification tags.
"""
import gzip,json,sys,time,urllib.parse,urllib.request
from pathlib import Path

def query(points):
    path=','.join(f'{v:.5f}' for point in points for v in point)
    near=f'(around:250,{path})'
    filters=['highway~"^(bus_stop|stop|crossing|traffic_signals)$"',
             'emergency=fire_hydrant','amenity~"^(bench|waste_basket|school)$"',
             'natural=tree','leisure~"^(park|playground|pitch)$"',
             'industrial~"^(port|sawmill)$"','landuse~"^(quarry|railway)$"',
             'power~"^(plant|substation)$"']
    return '[out:json][timeout:120];('+''.join(f'nwr[{f}]{near};' for f in filters)+');out center;'

def collect(points):
    rows={}
    for i in range(0,len(points),100):
        payload=urllib.parse.urlencode({'data':query(points[max(0,i-1):i+100])}).encode()
        for attempt in range(4):
            try:
                with urllib.request.urlopen('https://overpass-api.de/api/interpreter',payload,timeout=155) as res:
                    reply=json.load(res)
                if reply.get('remark'):raise ValueError(reply['remark'])
                break
            except (OSError,ValueError):
                if attempt==3:raise
                time.sleep(20*2**attempt)
        for e in reply['elements']:
            p=e.get('center',e)
            tags={k:v for k,v in e.get('tags',{}).items() if k in ('highway','emergency','amenity','natural','leisure','industrial','landuse','power','crossing')}
            rows[e['type'][0]+str(e['id'])]=[p['lat'],p['lon'],tags]
        time.sleep(3)
    return rows

if __name__=='__main__':
    data=json.loads(Path(sys.argv[1]).read_text())
    pts=[(p['lat'],p['lon']) for p in data['points']] if 'points' in data else [(p[1],p[0]) for p in data.get('geometry',data)['coordinates']]
    if not pts:raise ValueError('Empty route')
    import math
    path=[pts[0]]
    for a,b in pts[1:]:
        if math.hypot(a-path[-1][0],(b-path[-1][1])*.66)>.0006:path.append((a,b))
    if path[-1]!=pts[-1]:path.append(pts[-1])
    output=gzip.compress(json.dumps(collect(path),separators=(',',':')).encode(),mtime=0)
    if len(output)>3000000:raise ValueError('Over 3 MB. Narrow the query radius.')
    Path('furniture.json.gz').write_bytes(output)
