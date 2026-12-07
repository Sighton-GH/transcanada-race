#!/usr/bin/env python3
"""Attach actual NRN/HRDEM upstream grid support without moving chainage zero."""
import gzip,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]

def main():
 manifest_path=ROOT/'public/world/route-manifest.json';manifest=json.loads(manifest_path.read_text());route=json.loads((ROOT/'public'/manifest['route']['url'].lstrip('/')).read_text())
 support=json.loads((ROOT/'assets/geodata/horseshoe-start-support.json').read_text())
 source=json.loads(gzip.decompress((ROOT/'assets/geodata/nrn-bc-horseshoe-source.geojson.gz').read_bytes()))
 upstream=next(f for f in source['features'] if f['properties']['primaryindex']==47277)
 if upstream['properties']['NID']!='a81bcf94294c11de879f000ea65e52d8' or upstream['properties']['RTNUMBER1']!='1':raise ValueError('Upstream source identity changed')
 endpoint=support['points'][-1];start=route['points'][0]
 if any(abs(endpoint[k]-start[k])>1e-9 for k in ['lat','lon','height','width','chainage']):raise ValueError('Support snapshot no longer matches current canonical start; reconstruct from preserved HRDEM observations')
 route['startApproach']=support['points'];raw=(json.dumps(route,separators=(',',':'),ensure_ascii=False)+'\n').encode();digest=hashlib.sha256(raw).hexdigest();path=ROOT/'public/world'/f'route-{digest[:16]}.json';path.write_bytes(raw)
 manifest['route'].update(url='/world/'+path.name,sha256=digest,bytes=len(raw));manifest_path.write_text(json.dumps(manifest,separators=(',',':'),ensure_ascii=False)+'\n')
 report_path=ROOT/'assets/geodata/horseshoe-build-report.json';report=json.loads(report_path.read_text());report.update(routeSha256=digest,routePackageBytes=len(raw),startApproachMetres=16,startApproachSourceId=support['sourceId'],startApproachMethod=support['heightMethod']);report_path.write_text(json.dumps(report,separators=(',',':'),ensure_ascii=False)+'\n')
 print(json.dumps({'routeSha256':digest,'routeBytes':len(raw),'canonicalRouteLengthUnchanged':manifest['totalLength'],'startApproachMetres':16},indent=2))
if __name__=='__main__':main()
