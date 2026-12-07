#!/usr/bin/env python3
"""Acquire official BC municipal polygons; never use a distance-cut town boundary."""
import gzip,hashlib,io,json,pathlib,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[2]
CATALOGUE='https://catalogue.data.gov.bc.ca/dataset/municipalities-legally-defined-administrative-areas-of-bc'
API='https://catalogue.data.gov.bc.ca/api/3/action/package_show?id=municipalities-legally-defined-administrative-areas-of-bc'
SERVICE='https://openmaps.gov.bc.ca/geo/pub/WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_MUNICIPALITIES_SP/ows?'

def main():
 with urllib.request.urlopen(API,timeout=45) as response:catalogue=json.load(response)['result']
 if 'government' not in str(catalogue.get('license_title','')).lower() or 'british columbia' not in str(catalogue.get('license_title','')).lower():raise ValueError('Review unexpected municipal-boundary licence before redistribution')
 query={'service':'WFS','version':'2.0.0','request':'GetFeature','typeNames':'pub:WHSE_LEGAL_ADMIN_BOUNDARIES.ABMS_MUNICIPALITIES_SP','outputFormat':'application/json','srsName':'EPSG:4617','count':'1000'}
 url=SERVICE+urllib.parse.urlencode(query)
 with urllib.request.urlopen(url,timeout=60) as response:raw=response.read()
 data=json.loads(raw)
 if not data.get('features') or len(data['features'])!=int(data.get('numberMatched',data.get('totalFeatures',-1))):raise ValueError('Missing or truncated municipal polygons')
 buffer=io.BytesIO()
 with gzip.GzipFile(filename='',fileobj=buffer,mode='wb',mtime=0,compresslevel=9) as output:output.write(raw)
 path=ROOT/'assets/geodata/bc-municipal-boundaries-source.geojson.gz';path.write_bytes(buffer.getvalue())
 metadata={'schemaVersion':1,'acquiredDate':'2026-12-07','catalogue':CATALOGUE,'catalogueMetadataModified':catalogue.get('metadata_modified'),'query':url,'sourcePath':str(path.relative_to(ROOT)),'featureCount':len(data['features']),'sourceContentSha256':hashlib.sha256(raw).hexdigest(),'sourceSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'sourceBytes':path.stat().st_size,'sourceEncoding':'gzip','exportCRS':'EPSG:4617','license':catalogue.get('license_url'),'licenseTitle':catalogue.get('license_title'),'attribution':'Contains information licensed under the Open Government Licence – British Columbia.','purpose':'Named official municipal polygon inputs; polygon road inclusion and public-access validation are separate required stages'}
 (ROOT/'assets/geodata/bc-municipal-boundaries-provenance.json').write_text(json.dumps(metadata,indent=2)+'\n')
 print(json.dumps(metadata,indent=2))
if __name__=='__main__':main()
