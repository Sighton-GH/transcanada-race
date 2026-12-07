#!/usr/bin/env python3
"""Rebuild the source-backed development excerpt; never claim it is Canada.

Requires acquired NRN BC GeoPackage and streamed MRDEM. Only download the
permitted raster window; the nationwide COG is never downloaded in full.
"""
from __future__ import annotations
import argparse,hashlib,json,math,pathlib,sqlite3,struct,sys
import networkx as nx
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.warp import transform_bounds
from rasterio.enums import Resampling
from pyproj import Geod,Transformer
import shapely
from shapely.geometry import mapping
ROOT=pathlib.Path(__file__).resolve().parents[2]
GEO=Geod(ellps='WGS84')
MRDEM='https://canelevation-dem.s3.ca-central-1.amazonaws.com/mrdem-30/mrdem-30-dtm.tif'
NRN='https://geo.statcan.gc.ca/nrn_rrn/bc/nrn_rrn_bc_GPKG.zip'
BBOX=(-123.30,49.34,-123.20,49.39)
FIELDS=['primaryindex','NID','ROADSEGID','DATASETNAM','ACCURACY','ACQTECH','PROVIDER','CREDATE','REVDATE','ROADCLASS','RTNUMBER1','RTENAME1EN','NBRLANES','PAVSTATUS','STRUCTID','STRUCTTYPE','L_STNAME_C','L_PLACENAM','R_PLACENAM','TRAFFICDIR']

def dump(p,data):
 p.parent.mkdir(parents=True,exist_ok=True)
 p.write_text(json.dumps(data,separators=(',',':'),ensure_ascii=False)+'\n')

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def nrn_extract(path):
 c=sqlite3.connect(path);c.row_factory=sqlite3.Row
 t=c.execute("select table_name from gpkg_contents where table_name like '%ROADSEG%'").fetchone()[0]
 fs=[]
 for r in c.execute(f'select * from {t}'):
  g=r['geom'];env=(g[3]>>1)&7
  if not env:continue
  xmin,xmax,ymin,ymax=struct.unpack('<dddd',g[8:40])
  if xmax<BBOX[0] or xmin>BBOX[2] or ymax<BBOX[1] or ymin>BBOX[3]:continue
  geometry=shapely.from_wkb(g[8+[0,32,48,48,64][env]:])
  fs.append({'type':'Feature','properties':{k:r[k] for k in FIELDS},'geometry':mapping(geometry)})
 return {'type':'FeatureCollection','name':'NRN_BC_14_0_Horseshoe_Bay_excerpt','crs':{'type':'name','properties':{'name':'EPSG:4617'}},'features':fs}

def choose_route(fs):
 g=nx.Graph()
 for i,f in enumerate(fs):
  if f['properties']['RTNUMBER1']!='1':continue
  co=f['geometry']['coordinates'];a=tuple(co[0][:2]);b=tuple(co[-1][:2])
  length=sum(GEO.inv(*p[:2],*q[:2])[2] for p,q in zip(co,co[1:]))
  if g.has_edge(a,b):
   if g[a][b]['weight']<=length:continue
  g.add_edge(a,b,weight=length,index=i)
 start=min(g,key=lambda p:(p[0]+123.271)**2+(p[1]-49.373)**2)
 connected=nx.node_connected_component(g,start)
 end=min(connected,key=lambda p:(p[0]+123.2)**2+(p[1]-49.35)**2)
 path=nx.shortest_path(g,start,end,weight='weight');segments=[]
 for a,b in zip(path,path[1:]):
  f=fs[g[a][b]['index']];co=f['geometry']['coordinates']
  if tuple(co[0][:2])!=a:co=co[::-1]
  segments.append({'properties':f['properties'],'coordinates':co})
 return segments

def local_frame(origin):
 tr=Transformer.from_crs(4979,4978,always_xy=True)
 o=np.array(tr.transform(origin['lon'],origin['lat'],origin['height']))
 phi,lam=math.radians(origin['lat']),math.radians(origin['lon'])
 rotation=np.array([[-math.sin(lam),math.cos(lam),0],[math.cos(phi)*math.cos(lam),math.cos(phi)*math.sin(lam),math.sin(phi)],[-math.sin(phi)*math.cos(lam),-math.sin(phi)*math.sin(lam),math.cos(phi)]])
 def local(lon,lat,h):
  # Orthometric values share a consistent datum here. See datum limitation.
  v=np.array(tr.transform(lon,lat,h));return rotation@(v-(o if v.ndim==1 else o[:,None]))
 return local

def main():
 p=argparse.ArgumentParser();p.add_argument('--nrn',type=pathlib.Path,default=pathlib.Path('/tmp/nrn-bc/NRN_BC_14_0_GPKG_en.gpkg'));p.add_argument('--terrain-cache',type=pathlib.Path,default=pathlib.Path('/tmp/tcr-mrdem-horseshoe.tif'));args=p.parse_args()
 source=nrn_extract(args.nrn);source_path=ROOT/'assets/geodata/nrn-bc-horseshoe-source.geojson';dump(source_path,source)
 segments=choose_route(source['features']);to_wgs=Transformer.from_crs(4617,4326,always_xy=True)
 samples=[];chainage=0
 for segment in segments:
  props=segment['properties'];sid=f"nrn-bc-14:{props['NID']}:{props['primaryindex']}"
  co=[to_wgs.transform(*q[:2]) for q in segment['coordinates']]
  for a,b in zip(co,co[1:]):
   az,_,distance=GEO.inv(*a,*b);steps=max(1,math.ceil(distance/12))
   for k in range(steps):
    if samples and k==0:
     old=samples[-1]
     if GEO.inv(old['lon'],old['lat'],*a)[2]<1e-4:continue
    lon,lat,_=GEO.fwd(*a,az,distance*k/steps)
    if samples:chainage+=GEO.inv(samples[-1]['lon'],samples[-1]['lat'],lon,lat)[2]
    samples.append({'lat':lat,'lon':lon,'height':0,'chainage':chainage,'width':max(7.2,min(18,float(props['NBRLANES'])*3.6+2)),'sourceId':sid,'structure':{'Bridge':'bridge','Tunnel':'tunnel','None':'road'}.get(props['STRUCTTYPE'],'unknown')})
  lon,lat=co[-1]
  if not samples or GEO.inv(samples[-1]['lon'],samples[-1]['lat'],lon,lat)[2]>1e-4:
   if samples:chainage+=GEO.inv(samples[-1]['lon'],samples[-1]['lat'],lon,lat)[2]
   samples.append({**samples[-1],'lat':lat,'lon':lon,'chainage':chainage})
 # Native-resolution window; use cached source after first permitted COG read.
 if not args.terrain_cache.exists():
  with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',GDAL_HTTP_TIMEOUT='45'):
   with rasterio.open(MRDEM) as src:
    bounds=transform_bounds('EPSG:4326',src.crs,-123.32,49.30,-123.1,49.42)
    window=from_bounds(*bounds,transform=src.transform).round_offsets().round_lengths()
    elevations=src.read(1,window=window);profile=src.profile.copy();profile.update(width=elevations.shape[1],height=elevations.shape[0],transform=src.window_transform(window),driver='GTiff',compress='deflate')
    with rasterio.open(args.terrain_cache,'w',**profile) as out:out.write(elevations,1)
 with rasterio.open(args.terrain_cache) as src:
  elevations=src.read(1);to_dem=Transformer.from_crs(4326,src.crs,always_xy=True);from_dem=Transformer.from_crs(src.crs,4326,always_xy=True)
  def sample_height(lon,lat):
   x,y=to_dem.transform(lon,lat);col,row=(~src.transform)*(x,y);col-=0.5;row-=0.5;i,j=math.floor(col),math.floor(row);u,v=col-i,row-j
   if not (0<=i<src.width-1 and 0<=j<src.height-1):raise ValueError('Road outside elevation coverage')
   val=float(elevations[j,i]*(1-u)*(1-v)+elevations[j,i+1]*u*(1-v)+elevations[j+1,i]*(1-u)*v+elevations[j+1,i+1]*u*v)
   if not math.isfinite(val) or val< -100:raise ValueError('Missing elevation sample')
   return val
  for s in samples:s['height']=sample_height(s['lon'],s['lat'])
  # LiDAR DSM preserves bridge decks; DTM is used away from known structures.
  # NRN centreline uncertainty and vehicles in DSM require a declared robust road-profile reconstruction.
  hrdem_path=ROOT/'assets/geodata/horseshoe-hrdem-samples.json'
  if not hrdem_path.exists():raise ValueError('Acquire HRDEM road samples with sample_hrdem.py before packaging')
  hd=json.loads(hrdem_path.read_text())
  coordinates_hash=hashlib.sha256(json.dumps([[s['lon'],s['lat']] for s in samples],separators=(',',':')).encode()).hexdigest()
  if hd['coordinatesSha256']!=coordinates_hash:raise ValueError('HRDEM sample coordinates do not match this NRN build')
  dtm,dsm=hd['samples']['dtm'],hd['samples']['dsm']
  bridge_samples=[s['chainage'] for s in samples if s['structure']=='bridge']
  raw=[]
  for i,s in enumerate(samples):
   near_bridge=bool(bridge_samples) and min(abs(s['chainage']-b) for b in bridge_samples)<150
   raw.append(dsm[i] if s['structure']=='bridge' or (near_bridge and dsm[i]-dtm[i]>1) else dtm[i])
  # 45 m median rejects transient LiDAR vehicle/overpass spikes; 20 m Gaussian
  # reduces sub-source-scale vertical noise without altering horizontal geometry.
  chainages=np.array([s['chainage'] for s in samples]);raw=np.array(raw)
  median=np.array([np.median(raw[np.abs(chainages-c)<=45]) for c in chainages])
  for i,s in enumerate(samples):
   distance=chainages-s['chainage'];mask=np.abs(distance)<=60;weights=np.exp(-.5*(distance[mask]/20)**2)
   # Local linear regression preserves grade at excerpt edges (unlike simple averaging).
   design=np.stack([np.ones(mask.sum()),distance[mask]],axis=1)
   coefficients=np.linalg.lstsq(design*weights[:,None]**.5,median[mask]*weights**.5,rcond=None)[0]
   s['height']=float(coefficients[0])
  bridge_ranges=[];i=0
  while i<len(samples):
   if samples[i]['structure']!='bridge':i+=1;continue
   a=i
   while i<len(samples) and samples[i]['structure']=='bridge':i+=1
   b=min(len(samples)-1,i)
   bridge_ranges.append({'startChainage':samples[a]['chainage'],'endChainage':samples[b]['chainage'],'heightMethod':'HRDEM 1 m DSM deck samples with declared robust road-profile reconstruction; not surveyed'})
  max_grade=max(abs((b['height']-a['height'])/(b['chainage']-a['chainage'])) for a,b in zip(samples,samples[1:]))
  if max_grade>0.15:raise ValueError(f'Unresolved implausible road grade {max_grade:.4f}')
  origin={k:samples[0][k] for k in ['lat','lon','height']};local=local_frame(origin)
  columns=256;rows=256;grid=src.read(1,out_shape=(rows,columns),resampling=Resampling.bilinear);positions=[]
  for j in range(rows):
   for i in range(columns):
    x,y=src.transform*((i+.5)*src.width/columns,(j+.5)*src.height/rows);lon,lat=from_dem.transform(x,y);h=float(grid[j,i]);q=local(lon,lat,h);positions.extend(round(float(v),4) for v in q)
  terrain={'schemaVersion':1,'id':'horseshoe-mrdem-30-render-grid','sourceId':'nrcan-mrdem-30-dtm','origin':origin,'columns':columns,'rows':rows,'positions':positions,'heightDatum':'CGVD2013 orthometric metres; local-frame datum offset not applied (development limitation)','nativeResolutionMetres':30,'renderGridSpacingMetres':[src.width*30/columns,src.height*30/rows],'waterLevelLocal':-origin['height'],'sourceBounds':list(src.bounds)}
  terrain_temp=ROOT/'public/world/terrain-tmp.json';dump(terrain_temp,terrain);td=digest(terrain_temp);terrain_path=terrain_temp.with_name(f'terrain-{td[:16]}.json');terrain_temp.rename(terrain_path)
 route={'schemaVersion':1,'id':'nrn-bc-horseshoe-development-v1','title':'Horseshoe Bay · source-backed development section','fullRouteComplete':False,'elevationStatus':'HRDEM 1 m source-derived road/deck heights with robust profile reconstruction; MRDEM 30 m scenery; vertical datum conversion and surveyed-grade validation pending','sourceIds':['statcan-nrn-bc-14','nrcan-mrdem-30-dtm','nrcan-hrdem-mosaic-1m-2_3'],'origin':origin,'points':samples}
 support_path=ROOT/'assets/geodata/horseshoe-start-support.json'
 if support_path.exists():
  support=json.loads(support_path.read_text());endpoint=support['points'][-1]
  if any(abs(endpoint[k]-samples[0][k])>1e-9 for k in ['lat','lon','height','width','chainage']):raise ValueError('Starting-grid support no longer meets canonical start; rebuild source-supported profile')
  route['startApproach']=support['points']
 route_temp=ROOT/'public/world/route-tmp.json';dump(route_temp,route);rd=digest(route_temp);route_path=route_temp.with_name(f'route-{rd[:16]}.json');route_temp.rename(route_path)
 attribution=['Natural Resources Canada, CanElevation HRDEM Mosaic 1 m DTM/DSM, source tile 2_3. Contains information licensed under the Open Government Licence – Canada.','Contains information licensed under the Open Government Licence – Canada.','Adapted from Statistics Canada, National Road Network, British Columbia edition 14.0. This does not constitute an endorsement by Statistics Canada of this product.','Natural Resources Canada, CanElevation MRDEM 30 m DTM. In part produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved.']
 limitations=['Only a '+str(round(chainage/1000,3))+' km source-backed development excerpt is packaged. Full Horseshoe Bay–PEI campaign remains incomplete.','NRN centreline, not surveyed lane boundaries; lane width uses documented 3.6 m engineering estimate and source lane count.','NRN direction is Unknown for this excerpt; authoritative lane direction and junction topology require verification.','MRDEM 30 m scenery; HRDEM 1 m DTM/DSM road/deck samples reconstructed with 45 m median and 20 m Gaussian regression. Asphalt and bridge grades need independent validation.','CGVD2013 road heights temporarily enter the local frame with a constant datum offset; geoid transformation and road-grade validation remain open.','All local-town roads are preserved in a separate source excerpt, but full town inventory, boundary coverage and drivable networks are not yet complete.','Photorealistic road/terrain art and geographic collision traversal remain unverified.']
 manifest={'schemaVersion':1,'id':'horseshoe-development-v1','title':route['title'],'fullRouteComplete':False,'totalLength':chainage,'coverage':'Horseshoe Bay to West Vancouver excerpt; not full Canada','route':{'id':route['id'],'url':'/world/'+route_path.name,'sha256':rd,'bytes':route_path.stat().st_size,'startChainage':0,'endChainage':chainage},'terrain':{'url':'/world/'+terrain_path.name,'sha256':td,'bytes':terrain_path.stat().st_size},'attribution':attribution,'knownLimitations':limitations}
 dump(ROOT/'public/world/route-manifest.json',manifest)
 report={'schemaVersion':1,'routeLengthMetres':chainage,'sourceSegmentCount':len(segments),'sampleCount':len(samples),'sourceFeatureCount':len(source['features']),'fullRouteComplete':False,'sourceSha256':digest(source_path),'routeSha256':rd,'terrainSha256':td,'routePackageBytes':route_path.stat().st_size,'terrainPackageBytes':terrain_path.stat().st_size,'bridgeRanges':bridge_ranges,'maxReconstructedGrade':max_grade,'hrdemSamplesSha256':digest(hrdem_path),'sourceCRS':'EPSG:4617','exportCRS':'EPSG:4326','terrainCRS':'EPSG:3979','coordinateTransform':to_wgs.get_last_used_operation().description,'transformAccuracyMetres':to_wgs.get_last_used_operation().accuracy,'limitations':limitations}
 dump(ROOT/'assets/geodata/horseshoe-build-report.json',report)
 print(json.dumps({k:report[k] for k in ['routeLengthMetres','sourceSegmentCount','sampleCount','sourceFeatureCount','routePackageBytes','terrainPackageBytes']},indent=2))
if __name__=='__main__':main()
