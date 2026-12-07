#!/usr/bin/env python3
"""Independently verify build-tile integrity, scale, seams and publication blockers."""
import gzip,hashlib,json,pathlib,argparse
import numpy as np
from pyproj import Geod
ROOT=pathlib.Path(__file__).resolve().parents[2]
FOLDER=ROOT/'assets/geodata/national-packages'
GEO=Geod(ellps='WGS84')

def validate_tile(tile):
 if tile.get('kind')!='unverified-geographic-build-tile':raise ValueError('Unexpected build tile schema')
 if any(tile.get(key) is not False for key in ['fullRouteComplete','productionReady','collisionReady','roadSurfaceReady']):raise ValueError('Unverified build input must not advertise production readiness')
 samples=tile['samples']
 if len(samples)<2 or any(len(p)!=6 or p[5] is not None for p in samples):raise ValueError('Terrain observations must not masquerade as verified road or deck heights')
 points=np.array([p[:5] for p in samples],dtype=float)
 if not np.isfinite(points).all():raise ValueError('Nonfinite geographic observation')
 if np.max(np.abs(points[:,4]-points[:,3]))>100:raise ValueError('Ellipsoidal/orthometric difference exceeds Canadian geoid range; check source scale units')
 if abs(points[0,2]-tile['startChainage'])>.001 or abs(points[-1,2]-tile['endChainage'])>.001:raise ValueError('Incomplete tile extent')
 distances=GEO.inv(points[:-1,0],points[:-1,1],points[1:,0],points[1:,1])[2];chainages=np.diff(points[:,2])
 if np.any(chainages<=0) or max(chainages)>12.001:raise ValueError('Sample ordering or spacing violation')
 relative=np.abs(distances-chainages)/distances
 if max(relative)>.005:raise ValueError('Compressed or discontinuous tile geometry')
 reconstruction=tile.get('reconstructionCandidates')
 if reconstruction:
  if reconstruction.get('roadSurfaceVerified') is not False or reconstruction.get('productionReady') is not False:raise ValueError('Candidate reconstruction incorrectly promoted')
  if len(reconstruction['samples'])!=len(samples):raise ValueError('Candidate reconstruction samples are misaligned')
  for p in reconstruction['samples']:
   if len(p)!=3 or not isinstance(p[0],int) or (p[1] is None)!=(p[2] is None):raise ValueError('Invalid candidate reconstruction record')
   if p[1] is not None and (not np.isfinite(p[1:]).all() or abs(p[1]-p[2])>100):raise ValueError('Candidate reconstruction datum/units failure')
 return float(max(relative))

def main():
 global FOLDER
 parser=argparse.ArgumentParser();parser.add_argument('--candidate-version',default='');args=parser.parse_args()
 if args.candidate_version and not all(c.isalnum() or c=='-' for c in args.candidate_version):raise ValueError('Invalid candidate version')
 FOLDER=ROOT/'assets/geodata'/('national-packages'+('-'+args.candidate_version if args.candidate_version else ''))
 manifest=json.loads((FOLDER/'manifest.json').read_text());last_end=0;last_point=None;bytes_total=0;sample_total=0;max_error=0;max_bytes=0;ids=set()
 last_candidate=None;numeric_candidates=0
 for descriptor in manifest['tiles']:
  if descriptor['id'] in ids:raise ValueError('Duplicate tile identifier')
  ids.add(descriptor['id']);path=ROOT/descriptor['path'];raw=path.read_bytes()
  if len(raw)!=descriptor['bytes'] or hashlib.sha256(raw).hexdigest()!=descriptor['sha256']:raise ValueError('Compressed tile corruption')
  content=gzip.decompress(raw)
  if len(content)!=descriptor['contentBytes'] or hashlib.sha256(content).hexdigest()!=descriptor['contentSha256']:raise ValueError('Uncompressed tile corruption')
  if raw[4:8]!=b'\x00\x00\x00\x00' or len(raw)>24*1024*1024:raise ValueError('Non-deterministic or oversized tile')
  tile=json.loads(content);max_error=max(max_error,validate_tile(tile));points=tile['samples']
  if abs(tile['startChainage']-last_end)>.001:raise ValueError('Tile coverage hole or overlap')
  if last_point is not None and points[0]!=last_point:raise ValueError('Geographic/elevation seam mismatch')
  if 'reconstructionCandidates' in tile:
   proposals=tile['reconstructionCandidates']['samples']
   if last_candidate is not None and proposals[0]!=last_candidate:raise ValueError('Candidate reconstruction tile seam mismatch')
   last_candidate=proposals[-1];numeric_candidates+=sum(p[1] is not None for p in proposals)
  last_point=points[-1];last_end=tile['endChainage'];sample_total+=len(points);bytes_total+=len(raw);max_bytes=max(max_bytes,len(raw))
 if abs(last_end-manifest['canonicalLengthMetres'])>.001:raise ValueError('Tile coverage does not reach canonical endpoint')
 expected=list(range(25000,int(last_end)+1,25000));actual=[c['chainageMetres'] for c in manifest['checkpoints']]
 if expected!=actual:raise ValueError('Missing or moved 25km checkpoint')
 if any(c['recoverySurfaceVerified'] or c['recoverySnapshotVerified'] for c in manifest['checkpoints']):raise ValueError('Unverified recovery point incorrectly certified')
 if bytes_total!=manifest['totalPackageBytes']:raise ValueError('Package quota accounting mismatch')
 result={'schemaVersion':1,'scope':'Offline geographic build package integrity only','fullRouteComplete':False,'verifiedForProduction':False,'tileCount':len(ids),'samplesIncludingSharedSeams':sample_total,'canonicalLengthMetres':last_end,'checkpointCount':len(expected),'checkpointSpacingMetres':25000,'exactSharedSeams':True,'maxRelativeWGS84ToCanonicalLengthDifference':max_error,'totalCompressedTileBytes':bytes_total,'largestCompressedTileBytes':max_bytes,'roadHeightsClaimedVerified':0,'collisionTilesClaimedReady':0,'sourceTileIntegrityVerified':True,'remaining':['Author and validate source-supported road grades and all structure decks/covered road volumes.','Install actual streaming terrain/road/structure collision and verify continuous full-route traversal.','Complete source-backed whole-town networks and actual regional scenery.','Verify every mandatory visual, physical and gameplay release gate.']}
 result.update(candidateVersion=args.candidate_version or 'initial-directed',numericRoadReconstructionCandidateSamples=numeric_candidates,candidateProfilesPromotedToVerifiedSurfaces=0)
 (FOLDER/'audit-report.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()
