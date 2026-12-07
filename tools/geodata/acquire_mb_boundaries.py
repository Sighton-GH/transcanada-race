#!/usr/bin/env python3
"""Acquire complete official Manitoba municipal polygons with verified licence metadata."""
import gzip, hashlib, io, json, pathlib, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
CATALOGUE_ID = 'ca91c981-d6ed-edbc-1a03-00808f3d46a7'
CATALOGUE = 'https://open.canada.ca/data/en/dataset/' + CATALOGUE_ID
SERVICE = 'https://services.arcgis.com/mMUesHYPkXjaFGfS/arcgis/rest/services/MUNICIPALITY/FeatureServer/0'

def get(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()

def main():
    catalogue = json.loads(get('https://open.canada.ca/data/api/action/package_show?id=' + CATALOGUE_ID))['result']
    if catalogue.get('license_id') != 'mb-omb':
        raise ValueError('Unexpected Manitoba licence; review terms before redistribution')
    info = json.loads(get(SERVICE + '?f=pjson'))
    count = json.loads(get(SERVICE + '/query?' + urllib.parse.urlencode({'f':'json','where':'1=1','returnCountOnly':'true'})))['count']
    query = {'f':'geojson','where':'1=1','outFields':'*','returnGeometry':'true','outSR':'4617','resultRecordCount':'2000','orderByFields':'OBJECTID'}
    url = SERVICE + '/query?' + urllib.parse.urlencode(query)
    raw = get(url); data = json.loads(raw)
    if len(data.get('features',[])) != count or data.get('exceededTransferLimit'):
        raise ValueError('Incomplete Manitoba municipal polygon response')
    ids = [f['properties']['OBJECTID'] for f in data['features']]
    if len(set(ids)) != count or any(f['geometry']['type'] not in ['Polygon','MultiPolygon'] for f in data['features']):
        raise ValueError('Duplicate or non-polygon Manitoba records')
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as output:
        output.write(raw)
    target = ROOT/'assets/geodata/mb-municipal-boundaries-source.geojson.gz'; target.write_bytes(buffer.getvalue())
    result = {'schemaVersion':1,'acquiredDate':'2026-12-07','catalogue':CATALOGUE,'catalogueMetadataModified':catalogue.get('metadata_modified'),'query':url,'serviceDescription':info.get('description'),'sourcePath':str(target.relative_to(ROOT)),'sourceBytes':target.stat().st_size,'sourceSha256':hashlib.sha256(target.read_bytes()).hexdigest(),'sourceContentBytes':len(raw),'sourceContentSha256':hashlib.sha256(raw).hexdigest(),'sourceEncoding':'gzip','featureCount':count,'exportCRS':'EPSG:4617','license':catalogue.get('license_url'),'licenseTitle':catalogue.get('license_title'),'attribution':'Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)','limitations':['Official source warns shorelines and road allowances can overlap adjacent boundaries.','Polygon extraction does not establish public access or playable-town completion.']}
    (ROOT/'assets/geodata/mb-municipal-boundaries-provenance.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k!='serviceDescription'},indent=2))

if __name__ == '__main__': main()
