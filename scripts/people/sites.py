"""Paste this file into a single Colab cell. Re-run to resume cached tiles.
OSM contributors, ODbL 1.0. Fetch only public infrastructure. No imagery or names.
"""
import argparse
import json
import math
from pathlib import Path
import time
import urllib.parse
import urllib.request
import sys
try:
    from pyproj import Transformer
except ImportError:
    import subprocess
    subprocess.check_call([sys.executable,'-m','pip','install','pyproj'])
    from pyproj import Transformer

import importlib.util
colab=importlib.util.find_spec('google') is not None and importlib.util.find_spec('google.colab') is not None
# Compact query windows and origins from the bundled route packages.
# Keep a local checkout authoritative for future route extensions.
windows=[{'id': 'hope', 'routeId': 'nrn-bc-hope-offline-v1', 'origin': {'lat': 49.37332865898518, 'lon': -123.27204873213584, 'height': -5.721105338074267}, 'boxes': {0: '49.28101,-123.28243,49.37733,-123.02027', 1: '49.18761,-123.03778,49.28895,-122.76907', 2: '49.08840,-122.78103,49.19560,-122.46285', 3: '49.02951,-122.47480,49.09638,-122.16015', 4: '49.06050,-122.17208,49.15934,-121.87568', 5: '49.15082,-121.88759,49.29481,-121.66091', 6: '49.28685,-121.67285,49.38556,-121.43567'}}, {'id': 'hope-cache-creek', 'routeId': 'hwy1-hope-cache-creek-dev-v1', 'origin': {'lon': -121.56118784999995, 'lat': 50.12972105000006, 'height': 199.6326942912198}, 'boxes': {0: '49.37684,-121.46735,49.56788,-121.40232', 1: '49.55893,-121.43711,49.76029,-121.38690', 2: '49.75238,-121.47969,49.95600,-121.41104', 3: '49.94810,-121.58456,50.16173,-121.46771', 4: '50.15383,-121.58480,50.27571,-121.39507', 5: '50.26781,-121.41256,50.46033,-121.29791', 6: '50.45241,-121.36309,50.66498,-121.27499', 7: '50.65709,-121.36350,50.81575,-121.30507'}}, {'id': 'cache-creek-kamloops', 'routeId': 'hwy1-cache-creek-kamloops-dev-v1', 'origin': {'lon': -120.78673629999999, 'lat': 50.76443618571436, 'height': 358.5339786091158}, 'boxes': {0: '50.75938,-121.32551,50.81575,-120.98972', 1: '50.73066,-121.00156,50.77995,-120.69470', 2: '50.65672,-120.70659,50.73860,-120.40068', 3: '50.64850,-120.41253,50.67873,-120.28710'}}, {'id': 'kamloops-salmon-arm', 'routeId': 'hwy1-kamloops-salmon-arm-dev-v1', 'origin': {'lon': -119.67185816874994, 'lat': 50.82512225625004, 'height': 419.0245548469898}, 'boxes': {0: '50.64311,-120.29901,50.68447,-119.94593', 1: '50.64025,-119.95777,50.78970,-119.70494', 2: '50.78179,-119.71685,50.89672,-119.43666', 3: '50.71069,-119.44849,50.88340,-119.30965', 4: '50.68859,-119.33736,50.71861,-119.22238'}}, {'id': 'salmon-arm-revelstoke', 'routeId': 'hwy1-salmon-arm-revelstoke-dev-v1', 'origin': {'lon': -118.74671149999998, 'lat': 50.95972550000005, 'height': 367.2255098097009}, 'boxes': {0: '50.70729,-119.23434,50.83999,-118.98801', 1: '50.83204,-118.99989,50.96698,-118.73326', 2: '50.92837,-118.74515,51.00740,-118.47510', 3: '50.92368,-118.48831,51.01453,-118.19119'}}, {'id': 'revelstoke-golden', 'routeId': 'hwy1-revelstoke-golden-dev-v1', 'origin': {'lon': -117.44378650816321, 'lat': 51.331991038775556, 'height': 1090.6020204864278}, 'boxes': {0: '50.98768,-118.20319,51.09172,-117.91517', 1: '51.08381,-117.92709,51.22991,-117.66970', 2: '51.22199,-117.68159,51.34149,-117.43327', 3: '51.33358,-117.48844,51.51624,-117.39580', 4: '51.46092,-117.40767,51.50014,-117.11658', 5: '51.29619,-117.12846,51.46884,-116.93335'}}, {'id': 'golden-banff', 'routeId': 'hwy1-golden-banff-dev-v1', 'origin': {'lon': -116.2825193125, 'lat': 51.4536593375, 'height': 1627.4122966457783}, 'boxes': {0: '51.22333,-116.94535,51.31047,-116.62430', 1: '51.21289,-116.63616,51.38538,-116.50400', 2: '51.37744,-116.51587,51.46262,-116.20093', 3: '51.27745,-116.21278,51.44651,-115.96797', 4: '51.15256,-115.97984,51.28539,-115.68236', 5: '51.15253,-115.69420,51.21283,-115.52850'}}]

manifest=Path('tools/legs/highway-1-legs.json')
legs=json.loads(manifest.read_text())['legs'] if manifest.exists() else windows
ecef=Transformer.from_crs(4979,4978,always_xy=True)
groups=[
    'nwr[highway=bus_stop]', 'nwr[highway=rest_area]', 'nwr[tourism=viewpoint]',
    'node[highway=crossing]', 'way[highway=footway][bridge=yes]',
    'way[highway=cycleway]', 'way[cycleway=shoulder][bicycle=yes]'
]


def request(box,endpoint):
    query='[out:json][timeout:80];('+''.join(s+'('+box+');' for s in groups)+');out geom;'
    req=urllib.request.Request(endpoint,data=urllib.parse.urlencode({'data':query}).encode(),
                               headers={'User-Agent':'TransCanadaRace-OSM/1.0'})
    with urllib.request.urlopen(req,timeout=100) as res:
        data=json.load(res)
    if data.get('remark'):
        raise RuntimeError(data['remark'])
    time.sleep(3)
    return data['elements']


def restored(path):
    if not path.is_file():
        return None
    try:
        rows=json.loads(path.read_text())
        if isinstance(rows,list) and all(isinstance(row,list) and len(row)==5
                and isinstance(row[0],str) and all(isinstance(v,(int,float)) and math.isfinite(v)
                for v in row[1:]) for row in rows):
            return rows
    except (OSError,ValueError):
        pass
    print('Rebuilding incomplete cache',path.name,flush=True)
    return None


def section(leg,endpoint,cache):
    root=Path(leg.get('world','.'))
    origin=leg.get('origin') or json.loads(next(root.glob('terrain-*.json')).read_text())['origin']
    lat,lon=map(math.radians,(origin['lat'],origin['lon']))
    center=ecef.transform(origin['lon'],origin['lat'],origin['height'])
    def point(p):
        x,y,z=[a-b for a,b in zip(ecef.transform(p['lon'],p['lat'],origin['height']),center)]
        return (round(-x*math.sin(lon)+y*math.cos(lon),1),
                round(z*math.cos(lat)-(x*math.cos(lon)+y*math.sin(lon))*math.sin(lat),1))
    route=[] if 'boxes' in leg else json.loads(next(root.glob('route-[0-9a-f]*.json')).read_text())['points']
    tiles={}
    for p in route:
        tiles.setdefault(int(p['chainage']/25000),[]).append(p)
    for key in leg.get('boxes',{}):
        tiles[key]=[]
    out=set()
    for key,points in tiles.items():
        name=cache/(leg['id']+'-'+str(key)+'.json')
        rows=restored(name)
        if rows is None:
            y=[p['lat'] for p in points];x=[p['lon'] for p in points]
            box=leg.get('boxes',{}).get(key) or ','.join(f'{n:.5f}' for n in (min(y)-.004,min(x)-.006,max(y)+.004,max(x)+.006))
            rows=[]
            for attempt in range(5):
                try:
                    elements=request(box,endpoint)
                    break
                except (OSError,RuntimeError,ValueError):
                    if attempt==4:
                        raise
                    time.sleep(8*2**attempt)
            for el in elements:
                tags=el.get('tags',{})
                if tags.get('access') in ('no','private') or tags.get('foot')=='no':
                    continue
                kind=tags.get('highway',tags.get('tourism',''))
                if kind in ('motorway','motorway_link') or tags.get('motorroad')=='yes':continue
                if tags.get('cycleway')=='shoulder':kind='shoulder'
                pts=el.get('geometry', [el] if 'lat' in el else [])
                if not pts:continue
                if kind in ('cycleway','footway','shoulder'):
                    for a,b in zip(pts,pts[1:]):
                        A,B=point(a),point(b)
                        if math.dist(A,B)>=8:rows.append([kind,*A,*B])
                else:
                    X,Z=zip(*(point(p) for p in pts))
                    x,z=round(sum(X)/len(X),1),round(sum(Z)/len(Z),1)
                    rows.append([kind,x,z,x,z])
            temp=name.with_suffix('.tmp')
            temp.write_text(json.dumps(rows))
            temp.replace(name)
        out.update(map(tuple,rows))
    return sorted(out)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--endpoint',default='https://overpass-api.de/api/interpreter')
    parser.add_argument('--offline',action='store_true',help='Rebuild only from already cached map tiles')
    args=parser.parse_args([] if colab or 'ipykernel' in sys.modules else None)
    cache=Path('artifacts/temp/people-sites')
    if colab:
        from google.colab import files
        if Path('/content/drive/MyDrive').is_dir():
            cache=Path('/content/drive/MyDrive/people-sites')
    cache.mkdir(exist_ok=True,parents=True)
    sites={}
    for leg in legs:
        checkpoint=cache/(leg['id']+'.section')
        previous=restored(checkpoint)
        if not args.offline and previous is not None:
            sites[leg['routeId']]=previous
            print(leg['id'],'restored',flush=True)
            continue
        rows=sorted({tuple(row) for f in cache.glob(leg['id']+'-*.json') if f.stem.rsplit('-',1)[0]==leg['id']
                     for row in (restored(f) or [])}) if args.offline else section(leg,args.endpoint,cache)
        sites[leg['routeId']]=rows
        if not args.offline:
            tmp=checkpoint.with_suffix('.pending')
            tmp.write_text(json.dumps(rows))
            tmp.replace(checkpoint)
        print(leg['id'],len(rows),'saved',flush=True)
    source='// Generated by scripts/people/sites.py from available OSM tiles. OSM contributors, ODbL 1.0.\n'
    source+='export const PEOPLE_SITES: Readonly<Record<string, readonly [string,number,number,number,number][]>>='
    source+=json.dumps(sites,separators=(',',':'))+';\n'
    if len(source)>2000000:raise RuntimeError('Reduce site coverage before shipping')
    target=Path('src/world/generated/people-sites.ts') if manifest.exists() else Path('people-sites.ts')
    target.parent.mkdir(parents=True,exist_ok=True)
    target.write_text(source)
    if colab:
        files.download(str(target))
