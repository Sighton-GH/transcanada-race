#!/usr/bin/env python3
"""Full source-road extraction for every current Manitoba municipality crossed.

Current official municipal polygons resolve spatial inclusion even where the
alternative Manitoba mainline source has no settlement-name fields. Old NRN
names and current merged municipality names are retained, not guessed aliases.
"""
import collections, gzip, hashlib, io, json, pathlib, sqlite3, struct
import shapely
from shapely.geometry import LineString, box, mapping, shape
from shapely.strtree import STRtree
from extract_national import FIELDS
from structure_requests import ROOT, candidate, encode

def main():
    route,digest=candidate(); line=LineString([p[:2] for p in route['points']])
    boundary_path=ROOT/'assets/geodata/mb-municipal-boundaries-valid.geojson.gz'; boundary_bytes=boundary_path.read_bytes(); boundaries=json.loads(gzip.decompress(boundary_bytes))['features']
    topology_audit=json.loads((ROOT/'assets/geodata/mb-boundary-topology-audit.json').read_bytes())
    if topology_audit['derivedSha256']!=hashlib.sha256(boundary_bytes).hexdigest() or not topology_audit['allDerivedGeometriesValid']:raise ValueError('Missing official polygon ring-normalization evidence')
    included=[]
    for feature in boundaries:
        polygon=shape(feature['geometry'])
        if not polygon.is_valid: raise ValueError('Invalid official Manitoba polygon; must be reconciled, not silently repaired')
        if not polygon.intersects(line):continue
        properties=feature['properties'];identifier='mb-municipality-'+str(properties['MUNI_NO'])
        included.append({'id':identifier,'sourceBoundaryObjectId':properties['OBJECTID'],'sourceMunicipalityNumber':properties['MUNI_NO'],'officialName':properties['MUNI_NAME'],'municipalityType':properties['MUNI_TYPE'],'polygon':polygon,'features':[]})
    tree=STRtree([item['polygon'] for item in included]);fields=FIELDS+['R_STNAME_C','PAVSURF','UNPAVSURF','CLOSING','ROADJURIS']
    connection=sqlite3.connect(next(pathlib.Path('/tmp/nrn-mb').rglob('*_en.gpkg')));connection.row_factory=sqlite3.Row
    table=connection.execute("select table_name from gpkg_contents where table_name like '%ROADSEG%'").fetchone()[0]
    scanned=0;without_envelope=0
    for row in connection.execute(f'select * from {table} order by primaryindex'):
        scanned+=1;blob=row['geom'];envelope=(blob[3]>>1)&7;byte_order='<' if blob[3]&1 else '>'
        if envelope:
            xmin,xmax,ymin,ymax=struct.unpack(byte_order+'dddd',blob[8:40]);possible=tree.query(box(xmin,ymin,xmax,ymax))
            if not len(possible):continue
            geometry=shapely.from_wkb(blob[8+[0,32,48,48,64][envelope]:])
        else:
            without_envelope+=1;geometry=shapely.from_wkb(blob[8:]);possible=tree.query(geometry)
        properties={key:row[key] for key in fields};properties.update(sourceId=f"{table}:{row['NID']}:{row['primaryindex']}:0",province='mb')
        feature={'type':'Feature','properties':properties,'geometry':mapping(geometry)}
        for index in possible:
            item=included[int(index)]
            if geometry.intersects(item['polygon']):item['features'].append(feature)
    output=[]
    for item in included:
        features=item.pop('features');item.pop('polygon');content=encode({'type':'FeatureCollection','name':item['officialName'],'crs':{'type':'name','properties':{'name':'EPSG:4617'}},'features':features});buffer=io.BytesIO()
        with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as stream:stream.write(content)
        compressed=buffer.getvalue()
        if len(compressed)>24*1024*1024:raise ValueError('Source town archive exceeds per-object budget')
        path=ROOT/'assets/geodata'/f"town-polygon-{item['id']}-source.geojson.gz";path.write_bytes(compressed)
        item.update(sourcePath=str(path.relative_to(ROOT)),sourceSha256=hashlib.sha256(compressed).hexdigest(),sourceContentSha256=hashlib.sha256(content).hexdigest(),sourceBytes=len(compressed),sourceEncoding='gzip',roadCount=len(features),roadClasses=dict(collections.Counter(f['properties']['ROADCLASS'] for f in features)),sourcePlaceNames=sorted({f['properties'][side] for f in features for side in ['L_PLACENAM','R_PLACENAM'] if f['properties'].get(side) not in [None,'None','Unknown']}),selection='Every complete NRN source segment intersecting the entire official municipal polygon; no distance clipping',fullSourcePolygonExtraction=True,fullTownPlayable=False,publicAccessVerified=False,junctionGraphVerified=False,collisionCoverageVerified=False)
        output.append(item);print(item['officialName'],len(features),'source roads',len(compressed),'bytes',flush=True)
    report={'schemaVersion':1,'kind':'whole-municipality-source-road-inventory','province':'mb','candidateContentSha256':digest,'boundarySourcePath':str(boundary_path.relative_to(ROOT)),'boundarySourceSha256':hashlib.sha256(boundary_bytes).hexdigest(),'sourceRoadDataset':'NRN Manitoba 6.0','sourceRoadsScanned':scanned,'sourceRoadsWithoutEnvelopeHandled':without_envelope,'officialBoundaryCount':len(boundaries),'includedMunicipalityCount':len(included),'sourceRoadMembershipCount':sum(item['roadCount'] for item in output),'fullTownPlayable':False,'publicAccessVerified':False,'fullInventoryVerified':False,'municipalities':output,'attribution':['Contains information licensed under the Open Government Licence – Canada.','Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)'],'remaining':['Reconcile NRN 6.0 with roads added or changed in the official Manitoba 2024 source.','Resolve unincorporated settlements outside legal municipal polygons and include their complete adopted boundaries.','Crosswalk obsolete NRN place names to current official amalgamated municipality names using spatial evidence.','Verify actual public access, junctions, lane direction, road profiles, collision and complete town scenery.']}
    (ROOT/'assets/geodata/manitoba-town-inventory.json').write_bytes(encode(report));print('Included complete municipal source polygons',len(included),'memberships',report['sourceRoadMembershipCount'],flush=True)

if __name__=='__main__':main()
