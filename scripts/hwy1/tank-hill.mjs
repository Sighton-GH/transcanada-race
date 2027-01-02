// Tank Hill 2025 rebuilt crossing. The final deck length and required clearances
// come from the project owner/design team; absolute final deck elevations and
// abutment survey are unavailable. Fit a bounded C1 profile to independently
// geolocated OSM highway/track and 2021 pre-flood rail approach observations.
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {LocalFrame} from '../../src/world/geodesy.ts';
const spec=JSON.parse(readFileSync('tools/hwy1/tank-hill-source.json'));
const world='assets/geodata/hwy1-hope-cache-creek/world';
const manifest=JSON.parse(readFileSync(world+'/route-manifest.json')),raw=readFileSync(world+'/'+manifest.route.url.split('/').pop());
if(createHash('sha256').update(raw).digest('hex')!==spec.routeSha256)throw Error('Tank Hill source route changed; audit again');
const route=JSON.parse(raw),frame=new LocalFrame(route.origin),rawPoints=route.points;
const ways=new Map(JSON.parse(gunzipSync(readFileSync('tools/road-links/highway-1-roads.json.gz'))).ways.map(w=>[w.id,w]));
const p=(lat,lon,height=route.origin.height)=>({lat,lon,...frame.toLocal({lat,lon,height})});
const mix=(a,b,t)=>a+(b-a)*t,clamp=(t,a=0,b=1)=>Math.max(a,Math.min(b,t)),smooth=t=>{t=clamp(t);return t*t*(3-2*t)};
const length=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
function measure(line){let d=0;return line.map((q,i)=>{if(i)d+=length(q,line[i-1]);return {...q,s:d};});}
const road=[],roots={};
for(const id of spec.sourceRoadWays){const way=ways.get(Math.abs(id));if(!way||way.tags.oneway==='yes')throw Error('Wrong source way '+id);const points=id<0?way.points.toReversed():way.points;
 const rows=points.map(([lat,lon])=>({...p(lat,lon),way:Math.abs(id)}));
 if(road.length&&length(road.at(-1),rows[0])>.15)throw Error('Disconnected source ways '+id);
 roots[Math.abs(id)]=road.length?road.length-1:0;if(road.length)road.push(...rows.slice(1));else road.push(...rows);
}
const line=measure(road),old=rawPoints.filter(q=>q.chainage>=119700&&q.chainage<=122000).map(q=>({...p(q.lat,q.lon),s:q.chainage,height:q.height}));
function project(line,q){let best={distance:Infinity,s:0};for(let i=1;i<line.length;i++){const a=line[i-1],b=line[i],dx=b.x-a.x,dz=b.z-a.z,t=clamp(((q.x-a.x)*dx+(q.z-a.z)*dz)/(dx*dx+dz*dz||1)),d=Math.hypot(q.x-a.x-dx*t,q.z-a.z-dz*t);if(d<best.distance)best={distance:d,s:mix(a.s,b.s,t)};}return best;}
function at(line,s){let i=1;while(i<line.length-1&&line[i].s<s)i++;const a=line[i-1],b=line[i],t=clamp((s-a.s)/(b.s-a.s||1));return {x:mix(a.x,b.x,t),z:mix(a.z,b.z,t),lat:mix(a.lat,b.lat,t),lon:mix(a.lon,b.lon,t),height:mix(a.height??0,b.height??0,t),way:a.way};}
const startNode=line[roots[1436947782]],sourceFrom=startNode.s,from=project(old,startNode).s,to=from+spec.builtDeckLengthM;
if(Number(ways.get(1436947782).tags.lanes)!==3||ways.get(1436947782).tags.bridge!=='yes')throw Error('Review Tank Hill source span');
const sourceAt=s=>at(line,sourceFrom+s-from),sourceStation=q=>{const hit=project(line,q);return {s:from+hit.s-sourceFrom,distance:hit.distance};};
const railWays=spec.railSource.osmWays;
if(railWays.some((w,i)=>i&&w.fromNode!==railWays[i-1].toNode)||railWays.reduce((sum,w)=>sum+w.points-1,1)!==spec.railSource.railCoordinates.length)throw Error('Disconnected Tank Hill source railway ways');
const rail=measure(spec.railSource.railCoordinates.map(([lat,lon])=>p(lat,lon))),railCross=p(...spec.railCrossing),cross=project(rail,railCross).s,centre=sourceStation(railCross).s;
// A later verified rail survey/OSM update moved this local connected track
// by up to several metres compared with the pinned packed land cells.
// Refit the actual source line used by land paint, sleepers and train pose,
// retaining its existing line identity and distance fields.
const railCells=[],sourceBrooks=[],[trackFrom,trackTo]=spec.railSource.railLandWindow;
for(const cellSpec of spec.railSource.landCells){
 const bytes=readFileSync(world+'/land/'+cellSpec.file);
 if(createHash('sha256').update(bytes).digest('hex')!==cellSpec.sha256)throw Error('Review Tank Hill source rail cell '+cellSpec.file);
 const cell=JSON.parse(bytes),changes=[];
 for(const [index,[half,flat]] of cell.rivers.entries()){
  let u=0,v=0;const rows=[];
  for(let k=0;k<flat.length;k+=2){u+=flat[k];v+=flat[k+1];rows.push({x:cell.i*4096+u*.5,z:cell.j*4096+v*.5});}
  sourceBrooks.push({i:cell.i,j:cell.j,index,half:Math.max(1.3,half/10),points:measure(rows)});
 }
 for(const [i,rec] of cell.rails.entries()){
  const [siding,bridge,flat,number,first,last]=rec;
  if(number!==spec.railSource.railLandLine||last<=trackFrom||first>=trackTo)continue;
  let u=0,v=0;const unpack=[];
  for(let k=0;k<flat.length;k+=2){u+=flat[k];v+=flat[k+1];unpack.push({x:cell.i*4096+u*.5,z:cell.j*4096+v*.5});}
  const oldRail=measure(unpack),length=oldRail.at(-1).s,along=(d)=>mix(first,last,d/length),
   dist=(m)=>length*(m-first)/(last-first);
  const knots=new Set(oldRail.map(q=>q.s));
  for(let m=Math.ceil(Math.max(first,trackFrom)/4)*4;m<Math.min(last,trackTo);m+=4)knots.add(dist(m));
  for(const m of [trackFrom,trackTo])if(m>first&&m<last)knots.add(dist(m));
  const next=[],stats=[];
  for(const d of [...knots].sort((a,b)=>a-b)){
   const oldPoint=at(oldRail,d),m=along(d),weight=smooth(Math.min(m-trackFrom,trackTo-m)/spec.railSource.railLandBlendM),hit=project(rail,oldPoint),fresh=at(rail,hit.s);
   if(weight>.99)stats.push(hit.distance);
   const x=Math.round((mix(oldPoint.x,fresh.x,weight)-cell.i*4096)*2),z=Math.round((mix(oldPoint.z,fresh.z,weight)-cell.j*4096)*2),prev=next.at(-1);
   if(!prev||prev[0]!==x||prev[1]!==z)next.push([x,z]);
  }
  const packed=[];u=0;v=0;for(const [x,z] of next){packed.push(x-u,z-v);u=x;v=z;}
  if(packed.length<4)throw Error('Collapsed Tank Hill rail path');
  changes.push({index:i,expected:rec,replacement:[siding,bridge,packed,number,first,last],maximumSourceShiftM:Math.max(0,...stats)});
 }
 if(!changes.length)throw Error('Missing Tank Hill rail cell replacement');
 railCells.push({i:cell.i,j:cell.j,sha256:cellSpec.sha256,changes});
}
const tileManifest=JSON.parse(readFileSync(world+'/stream-pilot/manifest.json'));
const samples=tileManifest.tiles.filter(t=>t.startChainage<=centre&&t.endChainage>=centre).flatMap(t=>JSON.parse(gunzipSync(readFileSync(world+'/'+t.path.slice(6)))).samples);
const geoidValues=samples.filter(q=>Math.abs(q[2]-centre)<100).map(q=>q[4]-q[3]).sort((a,b)=>a-b),geoid=geoidValues[Math.floor(geoidValues.length/2)];
if(!Number.isFinite(geoid)||Math.max(...geoidValues)-Math.min(...geoidValues)>.05)throw Error('Geoid source mismatch');
const profile=spec.railSource.profile.filter(q=>Math.abs(q.offsetM)>=30&&q.groundCount>=50&&q.groundMedian!==null);
// Both official LidarBC tiles are pre-flood: class-2 medians away from the
// demolished railway-over-road crossing constrain the approach formation.
// A small weighted mean removes individual 10m profile noise without
// treating the old road below the crossing as railway elevation.
const smoothed=profile.map(q=>{
 const neighbours=profile.filter(p=>Math.abs(p.offsetM-q.offsetM)<=20);
 const weights=neighbours.map(p=>1/(1+Math.abs(p.offsetM-q.offsetM)/10));
 return {...q,groundMedian:neighbours.reduce((sum,p,i)=>sum+p.groundMedian*weights[i],0)/weights.reduce((a,b)=>a+b,0)};
});
function railBedTop(d,rows=profile){let i=1;while(i<rows.length-1&&rows[i].offsetM<d)i++;const a=rows[i-1],b=rows[i],t=clamp((d-a.offsetM)/(b.offsetM-a.offsetM));return mix(a.groundMedian,b.groundMedian,t)+geoid+.25;}
const renderedRailPieces=railCells.flatMap(cell=>cell.changes.map(change=>{
 let u=0,v=0;const rows=[];for(let k=0;k<change.replacement[2].length;k+=2){u+=change.replacement[2][k];v+=change.replacement[2][k+1];rows.push({x:cell.i*4096+u*.5,z:cell.j*4096+v*.5});}return measure(rows);
}));
const renderedRailAt=p=>{
 let hit,dist=Infinity;
 for(const line of renderedRailPieces){const q=project(line,p);if(q.distance<dist){dist=q.distance;hit=at(line,q.s);}}
 if(!hit||dist>3)throw Error('Tank Hill rendered railway deviates from source: '+dist);
 return hit;
};
const [supportFrom,supportTo]=spec.railSource.railSupportSourceDistanceM,
 [coreFrom,coreTo]=spec.railSource.railObservedCoreM,[tieFrom,tieTo]=spec.railSource.modelTieIn.ends;
for(const tie of [tieFrom,tieTo]){
 const actual=renderedRailAt(at(rail,cross+tie.offsetM));
 if(Math.hypot(actual.x-tie.x,actual.z-tie.z)>.02)throw Error('Review regenerated Tank Hill rail tie-in');
}
const railTopRows=[],clearConstraints=[],clearStations=[];
for(let d=supportFrom;d<=supportTo;d+=4){
 const point=at(rail,cross+d),actual=renderedRailAt(point),top=Math.max(railBedTop(d),railBedTop(d,smoothed)),local=frame.toLocal({lat:point.lat,lon:point.lon,height:railBedTop(d,smoothed)-.5});
 let y=local.y;
 // At each end retain the previous formed model-ground tie-in, feathering
 // within the measured approach extent. This prevents a new ballast step
 // at a source-tile boundary without claiming a surveyed final rail grade.
 if(d<coreFrom)y=mix(tieFrom.nativeY,y,smooth((d-supportFrom)/(coreFrom-supportFrom)));
 if(d>coreTo)y=mix(tieTo.nativeY,y,smooth((supportTo-d)/(supportTo-coreTo)));
 railTopRows.push([actual.x,actual.z,y]);
 const near=sourceStation(point),half=spec.contractBridgeWidthM/2;
 if(near.distance<=half+1.5&&near.s>=from&&near.s<=to)clearConstraints.push({s:near.s,minimum:top+spec.minRailClearanceM+spec.maxGirderDepthM+.45});
 if(near.distance<=half+spec.minPierRailClearanceM+3&&near.s>=from&&near.s<=to)clearStations.push(near.s);
}
// Mapped narrow brooks still pass UNDER the railway. The inland-water
// runtime cuts those channels after railway ground formation, so a modelled
// short deck supports the exact rail grade there. Match the fresh stream
// ways to the actual packed water outline and retain the original flow.
const railCulverts=[];
for(const creek of spec.railSource.railCreekSources){
 const sourceCreek=measure(creek.coordinates.map(([lat,lon])=>p(lat,lon)));
 let best;
 for(let d=supportFrom;d<=supportTo;d+=.25){
  const q=renderedRailAt(at(rail,cross+d)),hit=project(sourceCreek,q);
  if(!best||hit.distance<best.distance)best={d,q,distance:hit.distance};
 }
 if(!best||best.distance>.75)throw Error('Review mapped creek '+creek.way+' rail opening');
 const matches=sourceBrooks.map(b=>({...b,distance:project(b.points,best.q).distance})).sort((a,b)=>a.distance-b.distance);
 const brook=matches[0];
 if(!brook||brook.distance>4)throw Error('No matching packed creek at Tank Hill '+creek.way);
 const hits=[];
 for(let d=best.d-20;d<=best.d+20;d+=.25){
  const q=renderedRailAt(at(rail,cross+d));
  if(project(brook.points,q).distance<=brook.half+1.2)hits.push(d);
 }
 if(!hits.length)throw Error('No water opening at Tank Hill '+creek.way);
 const opening=[Math.floor(hits[0])-2,Math.ceil(hits.at(-1))+2];
 if(opening[1]-opening[0]>18)throw Error('Review unusually broad rail culvert '+creek.way);
 railCulverts.push({way:creek.way,sourceCrossingM:best.d,opening,channelWidthM:brook.half*2,packedCell:[brook.i,brook.j],packedBrook:brook.index,sourceToPackedM:brook.distance});
}
if(clearConstraints.length<5||!clearStations.length)throw Error('Rail clearance source missing');
const minRail=Math.min(...clearConstraints.map(q=>q.s)),maxRail=Math.max(...clearConstraints.map(q=>q.s)),
  railClear=[Math.max(from,Math.min(...clearStations)-5),Math.min(to,Math.max(...clearStations)+5)];
const creekClear=[];
for(const {way,coordinates} of spec.creekSources){const creek=measure(coordinates.map(([lat,lon])=>p(lat,lon))),hits=[];
 for(let d=0;d<=creek.at(-1).s;d+=2){const q=sourceStation(at(creek,d));if(q.s>=from&&q.s<=to&&q.distance<=spec.contractBridgeWidthM/2+4)hits.push(q.s);}
 if(!hits.length)throw Error('Creek '+way+' missing in model span');creekClear.push([Math.max(from,Math.min(...hits)-3),Math.min(to,Math.max(...hits)+3)]);
}
const cubic=(s,a,b,y0,y1,m0,m1)=>{const h=b-a,t=clamp((s-a)/h),t2=t*t,t3=t2*t;
 return {height:(2*t3-3*t2+1)*y0+(t3-2*t2+t)*m0*h+(-2*t3+3*t2)*y1+(t3-t2)*m1*h,grade:(6*t2-6*t)*y0/h+(3*t2-4*t+1)*m0+(-6*t2+6*t)*y1/h+(3*t2-2*t)*m1};};
function profileAt(s,c){const{a,b,y0,y1,g0,g1,midY,midG}=c;return s<=centre?cubic(s,a,centre,y0,midY,g0,midG):cubic(s,centre,b,midY,y1,midG,g1);}
const oldHeight=s=>at(old,s).height;
const margin=.0017,maxGrade=spec.contractMaxGrade-margin;
let best;
for(let i=1;i<rawPoints.length-1;i++){const a=rawPoints[i].chainage;if(a<from-300||a>from-spec.westApproachWallM)continue;
 let j=i+1;while(j<rawPoints.length-2&&rawPoints[j].chainage<a+spec.contractProjectLengthM)j++;
 if(Math.abs(rawPoints[j-1].chainage-a-spec.contractProjectLengthM)<Math.abs(rawPoints[j].chainage-a-spec.contractProjectLengthM))j--;
 const b=rawPoints[j].chainage;if(b<to+spec.eastApproachWallM||Math.abs((b-a)-spec.contractProjectLengthM)>7)continue;
 const y0=rawPoints[i].height,y1=rawPoints[j].height,g0=(y0-rawPoints[i-1].height)/(a-rawPoints[i-1].chainage),g1=(rawPoints[j+1].height-y1)/(rawPoints[j+1].chainage-b);
 if(Math.abs(g0)>maxGrade||Math.abs(g1)>maxGrade)continue;
 const lowest=Math.ceil(Math.max(...clearConstraints.map(q=>q.minimum))*20)/20;
 for(let midY=lowest;midY<=lowest+3;midY+=.10)for(let midG=-.055;midG<=-.004;midG+=.0025){
  const c={a,b,y0,y1,g0,g1,midY,midG,i,j};
  if(clearConstraints.some(q=>profileAt(q.s,c).height<q.minimum))continue;
  let maxUp=0,maxAbs=0,area=0;
  for(let s=a;s<=b;s+=2){const q=profileAt(s,c);maxAbs=Math.max(maxAbs,Math.abs(q.grade));maxUp=Math.max(maxUp,q.grade);area+=Math.abs(q.height-oldHeight(s));}
  if(maxAbs>maxGrade)continue;
  // Prefer the nearly monotonic downhill route and smallest support change.
  const score=maxUp*1e6+area;if(!best||score<best.score)best={...c,score,maxAbs,maxUp};
 }
}
if(!best)throw Error('No profile meets official rail clearance + highway grade within project footprint');
const rows=[];
for(let i=best.i;i<=best.j;i++){const q=rawPoints[i],s=q.chainage,src=sourceAt(s),weight=smooth(Math.min(s-best.a,best.b-s)/100),height=profileAt(s,best).height;
 rows.push([s,mix(q.lat,src.lat,weight),mix(q.lon,src.lon,weight),height,src.way??1469475564]);}
const round=(n,d=3)=>Number(n.toFixed(d));
const model={routeId:spec.routeId,sourceSha256:spec.routeSha256,sourceRows:rawPoints.slice(best.i,best.j+1).map(q=>[q.chainage,q.lat,q.lon,q.height]),scope:[best.a,best.b],bridge:[from,to].map(n=>round(n)),laneFull:[best.a+180,best.b-180],railClear:railClear.map(n=>round(n)),creekClear:creekClear.map(a=>a.map(n=>round(n))),railBed:railTopRows.map(a=>a.map(n=>round(n))),railCells,railCulverts,railSupportFromM:supportFrom,railConstraints:clearConstraints.map(q=>[round(q.s),round(q.minimum)]),railCrossingM:round(centre),profile:{geoid:round(geoid,5),minRail:round(minRail),maxRail:round(maxRail),startGrade:best.g0,endGrade:best.g1,midY:best.midY,midGrade:best.midG,maximumGrade:best.maxAbs,maximumUphill:best.maxUp,first:best.i,last:best.j},rows:rows.map(([s,lat,lon,h,w])=>[s,round(lat,8),round(lon,8),round(h),w])};
const output='src/world/generated/tank-hill.ts',content='// Generated by scripts/hwy1/tank-hill.mjs — OSM ODbL + LidarBC OGL-BC; modelled final deck grade, not surveyed.\nexport const TANK_HILL = '+JSON.stringify(model)+' as const;\n';
if(process.argv.includes('--check')){if(readFileSync(output,'utf8')!==content)throw Error('Rebuild '+output);}else writeFileSync(output,content);
console.log(JSON.stringify({...model,rows:model.rows.length,sourceRows:model.sourceRows.length,railBed:model.railBed.length,railCells:model.railCells.map(c=>({i:c.i,j:c.j,changes:c.changes.map(q=>({index:q.index,maximumSourceShiftM:q.maximumSourceShiftM,oldPoints:q.expected[2].length/2,newPoints:q.replacement[2].length/2}))})),railConstraints:model.railConstraints.length},null,2));
