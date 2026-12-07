#!/usr/bin/env python3
"""Attach checked observations to current terrain without modifying road geometry."""
import argparse,gzip,hashlib,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--attach',action='store_true',help='Update the runtime manifest after the preceding runtime increment is integrated');args=parser.parse_args()
 source_path=ROOT/'assets/geodata/horseshoe-corridor-ground.json.gz';source=json.loads(gzip.decompress(source_path.read_bytes()));requests=(ROOT/'assets/geodata/road-corridor-height-requests.json').read_bytes()
 if hashlib.sha256(requests).hexdigest()!=source['requestContentSha256']:raise ValueError('Adaptive terrain geometry changed; re-acquire source samples for its actual vertices')
 manifest_path=ROOT/'public/world/route-manifest.json';manifest=json.loads(manifest_path.read_text());terrain=json.loads((ROOT/'public'/manifest['terrain']['url'].lstrip('/')).read_text())
 if terrain['origin']!=source['origin']:raise ValueError('Corridor source local frame mismatch')
 terrain['corridorGround']={'sourceId':source['sourceId'],'points':source['points']};raw=(json.dumps(terrain,separators=(',',':'),ensure_ascii=False)+'\n').encode();digest=hashlib.sha256(raw).hexdigest()
 if not args.attach:
  print(json.dumps({'readyToAttach':True,'terrainSha256':digest,'terrainBytes':len(raw),'sourceGroundSamples':source['pointCount'],'runtimeManifestChanged':False},indent=2));return
 path=ROOT/'public/world'/f'terrain-{digest[:16]}.json';path.write_bytes(raw)
 manifest['terrain'].update(url='/world/'+path.name,sha256=digest,bytes=len(raw))
 caveat='Native HRDEM1m ground is sampled at <=8m adaptive near-road vertices. The clearance cut beneath the reconstructed road is an explicit engineering reconstruction, not a surveyed road cut; distant terrain remains MRDEM30m.'
 if caveat not in manifest['knownLimitations']:manifest['knownLimitations'].append(caveat)
 manifest_path.write_text(json.dumps(manifest,separators=(',',':'),ensure_ascii=False)+'\n')
 report_path=ROOT/'assets/geodata/horseshoe-build-report.json';report=json.loads(report_path.read_text());report.update(terrainSha256=digest,terrainPackageBytes=len(raw),nativeCorridorGroundSampleCount=source['pointCount'],nativeCorridorGroundResolutionMetres=1,corridorSourceSha256=hashlib.sha256(source_path.read_bytes()).hexdigest(),terrainClearanceReconstruction=caveat);report_path.write_text(json.dumps(report,separators=(',',':'),ensure_ascii=False)+'\n')
 print(json.dumps({'terrainSha256':digest,'terrainBytes':len(raw),'sourceGroundSamples':source['pointCount'],'sourceGroundNativeResolutionMetres':1},indent=2))
if __name__=='__main__':main()
