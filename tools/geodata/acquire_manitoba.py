#!/usr/bin/env python3
"""Acquire authoritative Manitoba mainline data for NRN seam reconciliation.

OpenMB licence terms were reviewed at first acquisition. Preserve its attribution.
The acquired data does not itself establish a production-ready route.
"""
import urllib.request,urllib.parse,json,pathlib,hashlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
BASE='https://services.arcgis.com/mMUesHYPkXjaFGfS/arcgis/rest/services/Manioba_Road_Network_2024/FeatureServer/0/query?'
q={'f':'geojson','where':"Road_Number_Signed IN ('1','100','101')",'outFields':'*','returnGeometry':'true','outSR':'4617','resultRecordCount':2000}
url=BASE+urllib.parse.urlencode(q);data=urllib.request.urlopen(url,timeout=45).read();j=json.loads(data)
if not j.get('features') or j.get('exceededTransferLimit') or j.get('error'):raise ValueError('Missing or truncated Manitoba source response')
p=ROOT/'assets/geodata/manitoba-2024-mainline-source.geojson';p.write_bytes(data)
proof={'schemaVersion':1,'catalogue':'https://open.canada.ca/data/en/dataset/7b5742c6-e34b-505a-ee55-b093ef32e797','query':url,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'featureCount':len(j['features']),'sourceCRS':'EPSG:26914','exportCRS':'EPSG:4617','license':'https://manitoba.ca/asset_library/en/legal/OpenMB-Information-Data-Use-Licence.pdf','attribution':'Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)','status':'Acquired for source-backed gap analysis; not yet integrated into production route'}
(ROOT/'assets/geodata/manitoba-2024-provenance.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps(proof,indent=2))
