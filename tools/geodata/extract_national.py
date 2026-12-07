#!/usr/bin/env python3
"""Extract source-labelled NRN TCH graph; report gaps, never generate shortcuts.
This produces a research/validation input, not a claim of drivable coverage.
"""
from __future__ import annotations
import argparse,hashlib,json,math,pathlib,sqlite3,struct,collections
import shapely
from shapely.geometry import mapping
from pyproj import Geod
import networkx as nx
ROOT=pathlib.Path(__file__).resolve().parents[2]
PROVINCES=['bc','ab','sk','mb','on','qc','nb','pe']
GEO=Geod(ellps='GRS80')
BRANCHES={'bc':['1'],'ab':['1'],'sk':['1'],'mb':['1','100'],'on':['17','417'],'qc':['40','20','85','185'],'nb':['2','16'],'pe':['1']}
FIELDS=['primaryindex','NID','ROADSEGID','DATASETNAM','ACCURACY','ACQTECH','PROVIDER','CREDATE','REVDATE','ROADCLASS','RTNUMBER1','RTNUMBER2','RTENAME1EN','RTENAME1FR','NBRLANES','PAVSTATUS','STRUCTID','STRUCTTYPE','L_STNAME_C','L_PLACENAM','R_PLACENAM','TRAFFICDIR']
def json_file(p,x):
 p.parent.mkdir(parents=True,exist_ok=True)
 temporary=p.with_name('.'+p.name+'.part')
 temporary.write_text(json.dumps(x,separators=(',',':'),ensure_ascii=False)+'\n')
 temporary.replace(p)
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
 parser=argparse.ArgumentParser();parser.add_argument('--cache',type=pathlib.Path,default=pathlib.Path('/tmp'));args=parser.parse_args()
 g=nx.Graph();features=[];sources=[];directions=collections.Counter()
 for province in PROVINCES:
  archive=args.cache/f'nrn-{province}.zip';db=next((args.cache/f'nrn-{province}').rglob('*_en.gpkg'))
  conn=sqlite3.connect(db);conn.row_factory=sqlite3.Row
  table=conn.execute("select table_name from gpkg_contents where table_name like '%ROADSEG%'").fetchone()[0]
  cols=[r[1] for r in conn.execute(f'pragma table_info({table})')]
  terms=[f"({n} like '%Trans%Canada%' or {n} like '%Transcanad%')" for n in cols if n.startswith('RTENAME')]
  terms.extend([f"({n} like '%Trans%Canada%' or {n} like '%Transcanad%') AND ROADCLASS in ('Expressway / Highway','Freeway','Arterial','Ramp')" for n in ['L_STNAME_C','R_STNAME_C'] if n in cols])
  terms.extend([f"{n} in ({','.join(repr(v) for v in BRANCHES[province])})" for n in cols if n.startswith('RTNUMBER')])
  if province=='ab':terms.append("((L_PLACENAM='Calgary' AND L_STNAME_C like '16 Avenue%') OR L_STNAME_C='1 Highway') AND ROADCLASS in ('Expressway / Highway','Arterial','Ramp')")
  count=0
  for row in conn.execute(f"select * from {table} where {' or '.join(terms)}"):
   blob=row['geom'];env=(blob[3]>>1)&7;geom=shapely.from_wkb(blob[8+[0,32,48,48,64][env]:])
   lines=list(geom.geoms) if geom.geom_type=='MultiLineString' else [geom]
   for lineid,line in enumerate(lines):
    co=list(line.coords);props={k:(row['primaryindex' if 'primaryindex' in cols else 'fid'] if k=='primaryindex' else row[k]) for k in FIELDS};props.update(province=province,sourceId=f"{table}:{row['NID']}:{props['primaryindex']}:{lineid}")
    f={'type':'Feature','properties':props,'geometry':mapping(line)}
    idx=len(features);features.append(f);count+=1;directions[props['TRAFFICDIR']]+=1
    a=tuple(round(v,7) for v in co[0][:2]);b=tuple(round(v,7) for v in co[-1][:2]);length=sum(GEO.inv(*p[:2],*q[:2])[2] for p,q in zip(co,co[1:]))
    if not g.has_edge(a,b) or g[a][b]['weight']>length:g.add_edge(a,b,index=idx,weight=length)
  sources.append({'province':province,'dataset':db.name,'url':f'https://geo.statcan.gc.ca/nrn_rrn/{province}/nrn_rrn_{province}_GPKG.zip','archiveSha256':digest(archive),'archiveBytes':archive.stat().st_size,'selectedFeatureCount':count,'license':'https://open.canada.ca/en/open-government-licence-canada'})
  print(province,count,flush=True)
 start=min(g,key=lambda p:(p[0]+123.2720333)**2+(p[1]-49.373323)**2)
 pe_nodes={tuple(round(v,7) for v in p[:2]) for f in features if f['properties']['province']=='pe' for p in [f['geometry']['coordinates'][0],f['geometry']['coordinates'][-1]]}
 end=min(pe_nodes,key=lambda p:(p[0]+63.68)**2+(p[1]-46.25)**2)
 components=sorted(nx.connected_components(g),key=len,reverse=True)
 startcomp=nx.node_connected_component(g,start)
 haspath=nx.has_path(g,start,end)
 report={'schemaVersion':1,'productionCoverage':False,'sourceCRS':'EPSG:4617','selection':'NRN route name fields matching Trans-Canada or Transcanadienne, plus source route numbers for the selected mainline branch where name tags are absent, source street names matching Trans-Canada, and source-named Calgary 16 Avenue / Alberta 1 Highway arterial/expressway where route fields are absent. Candidate graph, not verified lane graph.','nodeCount':len(g),'edgeCount':g.number_of_edges(),'featureCount':len(features),'componentSizes':[len(x) for x in components],'startNode':start,'endNode':end,'startComponentNodeCount':len(startcomp),'sourceDirectionCounts':dict(directions),'hasExactConnectedPath':haspath,'endpointRoundingDegrees':1e-7,'sources':sources}
 if haspath:
  path=nx.shortest_path(g,start,end,weight='weight');ordered=[]
  for a,b in zip(path,path[1:]):
   f=features[g[a][b]['index']];co=f['geometry']['coordinates'];reverse=tuple(round(v,7) for v in co[0][:2])!=a
   ordered.append({'sourceId':f['properties']['sourceId'],'index':g[a][b]['index'],'reverse':reverse,'length':g[a][b]['weight']})
  report['candidateLengthMetres']=nx.path_weight(g,path,'weight');report['candidateSegmentCount']=len(ordered)
  json_file(ROOT/'assets/geodata/national-route-candidate.json',{'schemaVersion':1,'verifiedForProduction':False,'segments':ordered})
 else:
  report['failure']='No connected path using selected source endpoints. No geometry fabricated to fill gaps.'
  report['startComponentBounds']=[min(p[0] for p in startcomp),min(p[1] for p in startcomp),max(p[0] for p in startcomp),max(p[1] for p in startcomp)]
 json_file(ROOT/'assets/geodata/national-tch-source.geojson',{'type':'FeatureCollection','name':'NRN route-labelled candidate network','crs':{'type':'name','properties':{'name':'EPSG:4617'}},'features':features})
 json_file(ROOT/'assets/geodata/national-source-report.json',report)
 print(json.dumps({k:report[k] for k in ['nodeCount','edgeCount','featureCount','startComponentNodeCount','hasExactConnectedPath']},indent=2))
 if haspath:print('CANDIDATE METRES',report['candidateLengthMetres'],flush=True)
 else:print(report['failure'],report['startComponentBounds'],flush=True)
if __name__=='__main__':main()
