#!/usr/bin/env python3
"""Inventory source-named corridor settlements and entire official BC polygons.

No distance limit clips a town. Every NRN segment intersecting an adopted polygon
is retained in full, including cross-boundary links and unresolved access classes.
"""
import collections,gzip,hashlib,json,pathlib,re,sqlite3,struct,unicodedata
import shapely
from shapely.geometry import shape,LineString,box,mapping
from shapely.strtree import STRtree
from extract_national import FIELDS

ROOT=pathlib.Path(__file__).resolve().parents[2]
def load(name):return json.loads(gzip.decompress((ROOT/'assets/geodata'/name).read_bytes()))
def normalize(name):return re.sub('[^a-z0-9]','',unicodedata.normalize('NFKD',name).encode('ascii','ignore').decode().lower())
def name_key(name):return normalize(re.sub(r' - (City|District)$','',name))

def main():
 candidate=load('national-route-candidate.json.gz');features=load('national-tch-source.geojson.gz')['features'];source={f['properties']['sourceId']:f['properties'] for f in features};towns={}
 for section in candidate['sourceSections']:
  properties=source.get(section['sourceId'],{})
  for side in ['L_PLACENAM','R_PLACENAM']:
   name=properties.get(side)
   if not name or name in ['None','Unknown']:continue
   key=(section['province'],name)
   town=towns.setdefault(key,{'id':section['province']+'-'+normalize(name),'sourceName':name,'province':section['province'],'firstRouteChainageMetres':section['startChainage'],'lastRouteChainageMetres':section['endChainage'],'sourceRoadIds':set(),'boundaryIds':[],'fullTownPlayable':False,'publicAccessVerified':False,'boundaryStatus':'UNRESOLVED'})
   town['firstRouteChainageMetres']=min(town['firstRouteChainageMetres'],section['startChainage']);town['lastRouteChainageMetres']=max(town['lastRouteChainageMetres'],section['endChainage']);town['sourceRoadIds'].add(section['sourceId'])
 bdata=load('bc-municipal-boundaries-source.geojson.gz');route=LineString([p[:2] for p in candidate['points']]);bc_names={name_key(name) for province,name in towns if province=='bc'};boundaries=[]
 for feature in bdata['features']:
  properties=feature['properties'];polygon=shape(feature['geometry']);name=properties['ADMIN_AREA_ABBREVIATION']
  if name_key(name) not in bc_names and not polygon.intersects(route):continue
  identifier='bc-municipality-'+str(properties['LGL_ADMIN_AREA_ID']);record={'id':identifier,'officialName':properties['ADMIN_AREA_NAME'],'sourceAbbreviation':name,'sourceBoundaryId':properties['LGL_ADMIN_AREA_ID'],'boundaryLastUpdated':properties['WHEN_UPDATED'],'polygon':polygon,'geometry':feature['geometry'],'roadCount':0,'roadClasses':collections.Counter(),'jurisdictionValues':collections.Counter(),'sourceContentHash':hashlib.sha256(),'sourcePath':ROOT/'assets/geodata'/f'town-polygon-{identifier}-source.geojson.gz','first':True}
  for (province,town_name),town in towns.items():
   if province=='bc' and name_key(town_name)==name_key(name):town['boundaryIds'].append(identifier);town['boundaryStatus']='OFFICIAL POLYGON ACQUIRED; access and drivable coverage unverified'
  boundaries.append(record)
 tree=STRtree([b['polygon'] for b in boundaries]);fields=FIELDS+['R_STNAME_C','PAVSURF','UNPAVSURF','CLOSING','ROADJURIS']
 for b in boundaries:
  b['stream']=gzip.GzipFile(filename='',fileobj=b['sourcePath'].open('wb'),mode='wb',mtime=0,compresslevel=9)
  header=('{"type":"FeatureCollection","name":'+json.dumps(b['officialName'])+',"crs":{"type":"name","properties":{"name":"EPSG:4617"}},"features":[').encode();b['stream'].write(header);b['sourceContentHash'].update(header)
 database=next(pathlib.Path('/tmp/nrn-bc').rglob('*_en.gpkg'));connection=sqlite3.connect(database);connection.row_factory=sqlite3.Row;table=connection.execute("select table_name from gpkg_contents where table_name like '%ROADSEG%'").fetchone()[0];scanned=0
 for row in connection.execute(f'select * from {table} order by primaryindex'):
  scanned+=1;blob=row['geom'];envelope=(blob[3]>>1)&7
  if not envelope:continue
  xmin,xmax,ymin,ymax=struct.unpack('<dddd',blob[8:40]);possible=tree.query(box(xmin,ymin,xmax,ymax))
  if len(possible)==0:continue
  geometry=shapely.from_wkb(blob[8+[0,32,48,48,64][envelope]:]);properties={key:row[key] for key in fields};properties.update(sourceId=f"{table}:{row['NID']}:{row['primaryindex']}:0",province='bc')
  encoded=json.dumps({'type':'Feature','properties':properties,'geometry':mapping(geometry)},separators=(',',':'),ensure_ascii=False).encode()
  for index in possible:
   b=boundaries[int(index)]
   if not geometry.intersects(b['polygon']):continue
   content=encoded if b['first'] else b','+encoded;b['first']=False;b['stream'].write(content);b['sourceContentHash'].update(content);b['roadCount']+=1;b['roadClasses'][row['ROADCLASS']]+=1;b['jurisdictionValues'][row['ROADJURIS']]+=1
  if scanned%25000==0:print('Scanned',scanned,'source rows',flush=True)
 output=[]
 for b in boundaries:
  b['stream'].write(b']}\n');b['sourceContentHash'].update(b']}\n');b['stream'].close();path=b['sourcePath'];raw=path.read_bytes()
  if len(raw)>24*1024*1024:raise ValueError('Town source archive must be split before distribution')
  record={key:b[key] for key in ['id','officialName','sourceAbbreviation','sourceBoundaryId','boundaryLastUpdated','roadCount','roadClasses','jurisdictionValues']}
  record.update(sourcePath=str(path.relative_to(ROOT)),sourceSha256=hashlib.sha256(raw).hexdigest(),sourceContentSha256=b['sourceContentHash'].hexdigest(),sourceBytes=len(raw),sourceEncoding='gzip',boundarySource='assets/geodata/bc-municipal-boundaries-source.geojson.gz',selection='Every full NRN source segment intersecting the official municipal polygon; no town distance clipping',fullSourcePolygonExtraction=True,fullTownPlayable=False,publicAccessVerified=False,junctionGraphVerified=False,collisionCoverageVerified=False,attribution=['Contains information licensed under the Open Government Licence – Canada.','Contains information licensed under the Open Government Licence – British Columbia.'])
  output.append(record);print('Polygon',b['sourceAbbreviation'],b['roadCount'],'roads',len(raw),'bytes',flush=True)
 for town in towns.values():town['sourceRoadIds']=sorted(town['sourceRoadIds'])
 inventory={'schemaVersion':1,'fullInventoryVerified':False,'fullTownPlayable':False,'scope':'Source-named settlements on current national candidate, plus all matching/intersected official BC municipal polygons. Remaining provinces and unincorporated/ambiguous boundaries remain mandatory.','inclusionCriteria':'Actual canonical-source left/right place names; all matching BC municipality polygons and polygons intersected by the true route. An included town is never truncated by a corridor buffer.','townCandidates':sorted(towns.values(),key=lambda t:(t['firstRouteChainageMetres'],t['id'])),'officialBoundaryExtractions':output,'remaining':['Resolve official polygons for other provinces and all unincorporated/ambiguous settlements.','Manitoba alternative source lacks settlement names on some sections; spatial polygon reconciliation is required to complete inventory.','Verify public access and restrictions: NRN jurisdiction/closure values are not a complete public-access authority.','Validate complete junction/lane networks, road surfaces, collision and seamless highway transitions.','Acquire any public roads newer than the NRN source snapshot.']}
 (ROOT/'assets/geodata/national-town-inventory.json').write_text(json.dumps(inventory,indent=2,ensure_ascii=False)+'\n')
 print('Inventory',len(towns),'source-named candidates;',len(output),'complete BC polygon source extracts',flush=True)
if __name__=='__main__':main()
