#!/usr/bin/env python3
"""Build a source-backed national candidate; never fill a geographic gap.

Only endpoints on independently acquired datasets may be reconciled, within a
3 m source-error allowance (up to 5 m only when both sources report at least that
horizontal accuracy) and with parallel adjoining centreline tangents. Every
adjustment is recorded. This is a candidate centreline, not lane/release approval.
"""
import pathlib,json,math,hashlib,collections,gzip,argparse,io
import numpy as np
import networkx as nx
from shapely.geometry import Point
from shapely.strtree import STRtree
from pyproj import Geod,Transformer
ROOT=pathlib.Path(__file__).resolve().parents[2]
GEO=Geod(ellps='GRS80');XY=Transformer.from_crs(4617,3979,always_xy=True)

def load(name):
 p=ROOT/'assets/geodata'/name
 if p.exists():return json.loads(p.read_text())
 return json.loads(gzip.decompress(p.with_suffix(p.suffix+'.gz').read_bytes()))
def write(name,obj):
 p=ROOT/'assets/geodata'/name;temporary=p.with_name('.'+p.name+'.part');temporary.write_text(json.dumps(obj,separators=(',',':'),ensure_ascii=False)+'\n');temporary.replace(p);return p

def main():
 parser=argparse.ArgumentParser();parser.add_argument('--via-ottawa',action='store_true');parser.add_argument('--output-tag',default='');args=parser.parse_args()
 if args.output_tag and not all(ch.isalnum() or ch=='-' for ch in args.output_tag):raise ValueError('Invalid output version tag')
 if args.via_ottawa and not args.output_tag:raise ValueError('Ottawa branch must be preserved as a distinct versioned candidate')
 suffix='-'+args.output_tag if args.output_tag else ''
 fs=load('national-tch-source.geojson')['features'];sources=[]
 for f in fs:sources.append({'id':f['properties']['sourceId'],'dataset':'nrn-'+f['properties']['province'],'province':f['properties']['province'],'direction':f['properties']['TRAFFICDIR'],'properties':f['properties'],'coordinates':f['geometry']['coordinates']})
 for f in load('manitoba-2024-mainline-source.geojson')['features']:
  lines=[f['geometry']['coordinates']] if f['geometry']['type']=='LineString' else f['geometry']['coordinates']
  for part,co in enumerate(lines):sources.append({'id':f"mb-2024:{f['properties']['OBJECTID']}:{part}",'dataset':'mb-2024','province':'mb','direction':'Unknown','properties':f['properties'],'coordinates':co})
 graph=nx.Graph();coordinates={};endpoints=set()
 for index,feature in enumerate(sources):
  if feature['properties'].get('ROADCLASS') in ['Service Lane','Local / Strata','Alleyway / Lane','Resource / Recreation']:continue
  co=feature['coordinates'];keys=[(round(p[0],7),round(p[1],7)) for p in co];endpoints.update([keys[0],keys[-1]])
  a=np.array(co);distances=GEO.inv(a[:-1,0],a[:-1,1],a[1:,0],a[1:,1])[2]
  for k,p in zip(keys,co):coordinates.setdefault(k,(p[0],p[1]))
  penalty=1.05 if feature['dataset']=='nrn-mb' else 1
  for segment,(a,b,distance) in enumerate(zip(keys,keys[1:],distances)):
   if a==b:continue
   if not graph.has_edge(a,b) or graph[a][b]['cost']>float(distance)*penalty:graph.add_edge(a,b,length=float(distance),cost=float(distance)*penalty,source=index,segment=segment,forward=(a,b))
 print('Graph constructed',len(graph),graph.number_of_edges(),flush=True)
 nodes=list(graph);arr=np.array(nodes);xx,yy=XY.transform(arr[:,0],arr[:,1]);metrics=np.stack([xx,yy],axis=1);node_index={p:i for i,p in enumerate(nodes)}
 tree=STRtree([Point(xy) for xy in metrics]);union=nx.utils.UnionFind(nodes)
 components=list(nx.connected_components(graph));component={p:i for i,c in enumerate(components) for p in c}
 def tangent(p):
  neighbor=next(iter(graph[p]));return metrics[node_index[neighbor]]-metrics[node_index[p]]
 snaps=[]
 for p in sorted(endpoints):
  if graph.degree(p)!=1:continue
  i=node_index[p];sidx=graph[p][next(iter(graph[p]))]['source'];s=sources[sidx]
  candidates=tree.query(Point(metrics[i]),predicate='dwithin',distance=5)
  for j in sorted(candidates,key=lambda j:float(np.linalg.norm(metrics[int(j)]-metrics[i]))):
   q=nodes[int(j)]
   if p==q or union[p]==union[q]:continue
   qidx=graph[q][next(iter(graph[q]))]['source'];qs=sources[qidx]
   if s['dataset']==qs['dataset']:continue
   if component[p]==component[q] and s['province']==qs['province']:continue
   v,w=tangent(p),tangent(q)
   alignment=abs(float(np.dot(v,w)))/max(1e-9,float(np.linalg.norm(v)*np.linalg.norm(w)))
   distance=GEO.inv(*coordinates[p],*coordinates[q])[2]
   accuracyA=s['properties'].get('ACCURACY',-1);accuracyB=qs['properties'].get('ACCURACY',-1)
   allowance=max(3,min(5,accuracyA,accuracyB))
   if alignment<.95 or distance>allowance:continue
   union.union(p,q);snaps.append({'a':coordinates[p],'b':coordinates[q],'distanceMetres':distance,'sourceA':s['id'],'sourceB':qs['id'],'reportedAccuracyA':accuracyA,'reportedAccuracyB':accuracyB,'allowanceMetres':allowance,'tangentAlignment':alignment,'reason':'Different licensed source editions; 3 m default or <=5 m when both reported accuracies support it; no new road geometry'})
   break
 print('Source-error reconciliations',len(snaps),flush=True)
 # Rebuild topology with documented snapped anchors, retaining each physical source edge.
 canonical={p:union[p] for p in nodes};merged=nx.Graph()
 for a,b,edge in graph.edges(data=True):
  ca,cb=canonical[a],canonical[b]
  if ca==cb:continue
  e={**edge,'originalA':a,'originalB':b}
  if not merged.has_edge(ca,cb) or merged[ca][cb]['cost']>edge['cost']:merged.add_edge(ca,cb,**e)
 start0=min(nodes,key=lambda p:(p[0]+123.2720333)**2+(p[1]-49.373323)**2)
 pe_nodes={tuple(round(v,7) for v in p[:2]) for f in sources if f['province']=='pe' for p in f['coordinates']}
 end0=min(pe_nodes,key=lambda p:(p[0]+63.68)**2+(p[1]-46.25)**2)
 start,end=canonical[start0],canonical[end0];waypoint_records=[];waypoints=[]
 if args.via_ottawa:
  # Select an actual eastbound source vertex on the NRN-designated Trans-Canada
  # Highway417 through Ottawa. The search coordinate selects a source vertex;
  # it is never inserted or used to synthesize a new road connection.
  choices=[]
  for feature in sources:
   properties=feature['properties'];direction=feature['direction'];co=feature['coordinates']
   if feature['province']!='on' or 'ottawa' not in str(properties.get('L_PLACENAM','')).lower() or not any(str(properties.get('RTNUMBER'+str(n)))=='417' for n in range(1,6)):continue
   east=(co[-1][0]-co[0][0])*(1 if direction=='Same direction' else -1 if direction=='Opposite direction' else 0)
   if east<=0:continue
   for vertex in co:
    key=tuple(round(v,7) for v in vertex[:2])
    if key in canonical:choices.append((GEO.inv(-75.72,45.39,*vertex[:2])[2],feature,key))
  if not choices:raise ValueError('No actual known-eastbound Ottawa Highway417 source vertices')
  distance,feature,key=min(choices,key=lambda item:item[0]);waypoints.append(canonical[key]);waypoint_records.append({'id':'ottawa-highway417','sourceId':feature['id'],'sourceCoordinate':coordinates[key],'sourcePlaceName':feature['properties']['L_PLACENAM'],'sourceRouteNumber':'417','sourceDirection':feature['direction'],'selectorCoordinate':[-75.72,45.39],'selectorDistanceMetres':distance,'reason':'Choose the lawful continuous Trans-Canada branch passing through the capital chapter; no inserted geometry'})
 ordered_stops=[start,*waypoints,end];connected=all(nx.has_path(merged,a,b) for a,b in zip(ordered_stops,ordered_stops[1:]));component_start=nx.node_connected_component(merged,start)
 directed=nx.DiGraph()
 for a,b,edge in graph.edges(data=True):
  ca,cb=canonical[edge['forward'][0]],canonical[edge['forward'][1]]
  if ca==cb:continue
  direction=sources[edge['source']]['direction'].lower()
  for u,v,allowed in [(ca,cb,direction!='opposite direction'),(cb,ca,direction!='same direction')]:
   if allowed and (not directed.has_edge(u,v) or directed[u][v]['cost']>edge['cost']):directed.add_edge(u,v,**edge)
 directed_connected=all(nx.has_path(directed,a,b) for a,b in zip(ordered_stops,ordered_stops[1:]))
 selected_graph=directed if directed_connected else merged
 reachable=nx.descendants(directed,start)|{start}
 print('Directed reachable',len(reachable),'bounds',min(p[0] for p in reachable),min(p[1] for p in reachable),max(p[0] for p in reachable),max(p[1] for p in reachable),flush=True)
 print('Known-direction connected candidate',directed_connected,flush=True)
 report={'schemaVersion':1,'verifiedForProduction':False,'fullRouteComplete':False,'hasConnectedSourceCandidate':connected,'hasKnownDirectionConnectedCandidate':directed_connected,'nodeCount':len(merged),'edgeCount':merged.number_of_edges(),'maximumPermittedEndpointReconciliationMetres':5,'maxObservedEndpointReconciliationMetres':max((r['distanceMetres'] for r in snaps),default=0),'reconciliations':snaps,'start':start0,'end':end0,'knownDirectionReachableNodeCount':len(reachable),'knownDirectionReachableBounds':[min(p[0] for p in reachable),min(p[1] for p in reachable),max(p[0] for p in reachable),max(p[1] for p in reachable)],'startComponentNodeCount':len(component_start),'startComponentBounds':[min(p[0] for p in component_start),min(p[1] for p in component_start),max(p[0] for p in component_start),max(p[1] for p in component_start)],'directionValidation':'Known source one-way directions enforced where a directed path exists. Unknown directions, junction and lane-level verification remain mandatory.'}
 report.update(candidateVersion=args.output_tag or 'initial-directed',mandatorySourceWaypoints=waypoint_records)
 if connected:
  path=[]
  for a,b in zip(ordered_stops,ordered_stops[1:]):
   partial=nx.shortest_path(selected_graph,a,b,weight='cost');path.extend(partial if not path else partial[1:])
  if len(path)!=len(set(path)):raise ValueError('Versioned branch repeats a canonical graph node; source waypoint must be reconsidered')
  ordered=[];length=0;positions=[];last_source=None;chunks=[];per_province=collections.defaultdict(float);violations=collections.Counter()
  frontier=[]
  for a,b in zip(path,path[1:]):
   if a in reachable and b not in reachable:
    e=merged[a][b];f=sources[e['source']]
    frontier.append({'from':a,'to':b,'source':f['id'],'properties':f['properties'],'direction':f['direction'],'forward':canonical[e['forward'][0]]==a})
  report['knownDirectionFrontiers']=frontier
  print('Direction frontiers',frontier,flush=True)
  for a,b in zip(path,path[1:]):
   edge=selected_graph[a][b];feature=sources[edge['source']];co=feature['coordinates'];p0=co[edge['segment']][:2];p1=co[edge['segment']+1][:2]
   forward=canonical[edge['forward'][0]]==a
   if not forward:p0,p1=p1,p0
   direction=feature['direction'].lower()
   if (direction=='same direction' and not forward) or (direction=='opposite direction' and forward):violations['contraryToKnownSourceDirection']+=1
   elif direction not in ['same direction','opposite direction','both directions']:violations['unknownSourceDirection']+=1
   if positions:
    gap=GEO.inv(*positions[-1][:2],*p0)[2]
    if gap>5.01:raise ValueError(f'Unresolved source geometry gap {gap} m')
    if gap>.001:
     # Endpoint equality only; replace the previous endpoint by the next source anchor.
     positions[-1][:2]=p0
   else:positions.append([*p0,0])
   length+=GEO.inv(*p0,*p1)[2];positions.append([*p1,length]);per_province[feature['province']]+=edge['length']
   if last_source!=feature['id']:
    chunks.append({'sourceId':feature['id'],'dataset':feature['dataset'],'province':feature['province'],'startVertex':len(positions)-2,'endVertex':len(positions)-1,'startChainage':length-edge['length'],'endChainage':length,'direction':feature['direction'],'reversed':not forward,'structure':feature['properties'].get('STRUCTTYPE','Unknown'),'structureId':feature['properties'].get('STRUCTID','Unknown'),'roadClass':feature['properties'].get('ROADCLASS','Unknown'),'sourceLaneCount':feature['properties'].get('NBRLANES',-1),'sourceAccuracyMetres':feature['properties'].get('ACCURACY',-1)});last_source=feature['id']
   else:chunks[-1]['endVertex']=len(positions)-1;chunks[-1]['endChainage']=length
  # Recalculate after explicit endpoint reconciliations so final chainage exactly matches geometry.
  chainage=0
  for i,p in enumerate(positions):
   if i:chainage+=GEO.inv(*positions[i-1][:2],*p[:2])[2]
   p[2]=chainage
  per_province=collections.defaultdict(float)
  for chunk in chunks:
   chunk['startChainage']=positions[chunk['startVertex']][2];chunk['endChainage']=positions[chunk['endVertex']][2]
   per_province[chunk['province']]+=chunk['endChainage']-chunk['startChainage']
  candidate_nodes={tuple(round(v,7) for v in p[:2]) for p in positions}
  for snap in snaps:
   snap['onCandidate']=tuple(round(v,7) for v in snap['a']) in candidate_nodes or tuple(round(v,7) for v in snap['b']) in candidate_nodes
  candidate={'schemaVersion':1,'verifiedForProduction':False,'fullRouteComplete':False,'coordinateReferenceSystem':'EPSG:4617','coordinates':'longitude, latitude, cumulative geodesic metres','points':positions,'sourceSections':chunks,'attribution':['Contains information licensed under the Open Government Licence – Canada.','Contains information from the Government of Manitoba, licensed under the OpenMB Information and Data Use License (Manitoba.ca/OpenMB)'],'knownLimitations':['Unknown source direction/junction/bridge-deck/lane-level verification incomplete; known one-way directions enforced when a directed candidate exists.','No complete terrain, scenery, town or collision packages exist for this candidate.','Endpoint reconciliations are recorded source-error corrections, not surveyed alignments.']}
  candidate.update(candidateVersion=args.output_tag or 'initial-directed',mandatorySourceWaypoints=waypoint_records)
  output=write('national-route-candidate'+suffix+'.json',candidate);report.update(candidateLengthMetres=chainage,candidateVertexCount=len(positions),candidateSourceSections=len(chunks),candidateSha256=hashlib.sha256(output.read_bytes()).hexdigest(),provinceLengths=dict(per_province),directionAudit=dict(violations))
  if suffix:
   raw=output.read_bytes();buffer=io.BytesIO()
   with gzip.GzipFile(fileobj=buffer,filename='',mode='wb',mtime=0,compresslevel=9) as archive:archive.write(raw)
   compressed_path=output.with_suffix(output.suffix+'.gz');compressed_path.write_bytes(buffer.getvalue());output.unlink()
  print('Connected candidate',chainage/1000,'km',len(positions),'vertices',dict(violations),flush=True)
 else:
  report['failure']='No continuous source-backed candidate after documented source-accuracy endpoint reconciliation. No source gaps filled.'
  print(report['failure'],report['startComponentBounds'],flush=True)
 write('national-reconciliation-report'+suffix+'.json',report)
if __name__=='__main__':main()
