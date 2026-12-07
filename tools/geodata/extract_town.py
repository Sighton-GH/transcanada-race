#!/usr/bin/env python3
"""Preserve whole source-named road inventories without clipping to a highway buffer.

Source place-name membership is an acquisition filter, not municipal boundary or
public-access certification. Those verification tasks remain explicit in inventory.
"""
import argparse,pathlib,sqlite3,shapely,json,hashlib
from shapely.geometry import mapping
ROOT=pathlib.Path(__file__).resolve().parents[2]
FIELDS=['NID','ROADSEGID','DATASETNAM','ACCURACY','ACQTECH','PROVIDER','CREDATE','REVDATE','ROADCLASS','RTNUMBER1','NBRLANES','STRUCTTYPE','L_STNAME_C','L_PLACENAM','R_PLACENAM','TRAFFICDIR','ROADJURIS','CLOSING']
def main():
 p=argparse.ArgumentParser();p.add_argument('--nrn',type=pathlib.Path,default=pathlib.Path('/tmp/nrn-bc/NRN_BC_14_0_GPKG_en.gpkg'));p.add_argument('--name',default='West Vancouver');a=p.parse_args();c=sqlite3.connect(a.nrn);c.row_factory=sqlite3.Row;t=c.execute("select table_name from gpkg_contents where table_name like '%ROADSEG%'").fetchone()[0]
 features=[]
 for row in c.execute(f'SELECT * FROM {t} WHERE L_PLACENAM=? OR R_PLACENAM=?',(a.name,a.name)):
  b=row['geom'];envelope=(b[3]>>1)&7;shape=shapely.from_wkb(b[8+[0,32,48,48,64][envelope]:]);props={k:row[k] for k in FIELDS};props['sourceId']=f"{t}:{row['NID']}:{row['primaryindex']}"
  features.append({'type':'Feature','properties':props,'geometry':mapping(shape)})
 slug=a.name.lower().replace(' ','-');out=ROOT/f'assets/geodata/town-{slug}-source.geojson';out.write_text(json.dumps({'type':'FeatureCollection','name':a.name+' complete NRN place-name acquisition','crs':{'type':'name','properties':{'name':'EPSG:4617'}},'features':features},separators=(',',':'))+'\n')
 inventory={'schemaVersion':1,'id':slug,'name':a.name,'province':'BC','sourceDataset':a.nrn.name,'sourcePath':str(out.relative_to(ROOT)),'sourceSha256':hashlib.sha256(out.read_bytes()).hexdigest(),'sourceFeatureCount':len(features),'acquisitionRule':'Every NRN source feature whose left or right place name equals the named municipality; no corridor-distance clipping','boundary':{'status':'NOT RUN','required':'Obtain official named municipal polygon and verify all public drivable road segments against it'},'publicAccessVerification':'NOT RUN','junctionGraphVerification':'NOT RUN','terrainAndCollisionCoverage':'NOT RUN','fullTownPlayable':False,'releaseGate':'G24','license':'https://open.canada.ca/en/open-government-licence-canada'}
 path=ROOT/f'assets/geodata/town-{slug}-inventory.json';path.write_text(json.dumps(inventory,indent=2)+'\n');print(json.dumps(inventory,indent=2))
if __name__=='__main__':main()
