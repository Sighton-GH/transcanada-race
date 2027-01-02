import {TANK_HILL} from './generated/tank-hill';
import {carriagewayWidthForLanes} from './carriageway';
import type {RouteCoordinate,RoutePackage,WorldRoute} from './route';

export interface TankHillRoute {readonly id?:string;readonly data?:{readonly tankHillModel?:boolean};readonly sections?:readonly {readonly route:TankHillRoute;readonly offsetM:number;readonly startM:number;readonly endM:number}[]}
const [from,to]=TANK_HILL.scope,[bridgeFrom,bridgeTo]=TANK_HILL.bridge;
export function tankHillSection(route:TankHillRoute,s:number):number|undefined{
 if(route.id===TANK_HILL.routeId&&route.data?.tankHillModel&&s>=from&&s<=to)return s;
 for(const sec of route.sections??[])if(sec.route.id===TANK_HILL.routeId&&sec.route.data?.tankHillModel&&s>=sec.startM&&s<=sec.endM){const local=s-sec.offsetM;if(local>=from&&local<=to)return local;}
}
export function applyTankHillModel(data:RoutePackage):void{
 if(data.id!==TANK_HILL.routeId||data.tankHillModel)return;
 const first=data.points.findIndex(q=>q.chainage===TANK_HILL.rows[0]![0]);
 if(first<0)throw Error('Tank Hill source station missing; regenerate its local overlay');
 for(const [i,[s,lat,lon,height,way]] of TANK_HILL.rows.entries()){
  const q=data.points[first+i];
  const source=TANK_HILL.sourceRows[i]!;
  if(!q||q.chainage!==s||q.chainage!==source[0]||q.lat!==source[1]||q.lon!==source[2]||q.height!==source[3])throw Error('Tank Hill local source route changed; rebuild its source overlay');
  // Keep exact endpoints and stations. The bounded profile connects the
  // original approach grades and source-backed rail clearance.
  if(i===0||i===TANK_HILL.rows.length-1)continue;
  Object.assign(q,{lat,lon,height,sourceId:'OSM:way:'+way,structure:s>=bridgeFrom&&s<=bridgeTo?'bridge':'road'});
 }
 data.moved=true;data.tankHillModel=true;
}
export function tankHillLaneWidth(s:number):number|undefined{
 if(s<from||s>to)return;
 const [a,b]=TANK_HILL.laneFull,share=Math.max(0,Math.min(1,(s-from)/(a-from),(to-s)/(to-b)));
 return carriagewayWidthForLanes(2+share);
}
export function tankHillExactStations(points:RouteCoordinate[]):RouteCoordinate[]{
 const knots=[...TANK_HILL.bridge,...TANK_HILL.laneFull].sort((a,b)=>a-b),result:RouteCoordinate[]=[];
 let k=0;
 for(let i=0;i<points.length;i++){
  const p=points[i]!,a=points[i-1];
  while(a&&k<knots.length&&knots[k]!<=p.chainage){
   const s=knots[k++]!;if(s<=a.chainage+1e-6||s>=p.chainage-1e-6)continue;
   const t=(s-a.chainage)/(p.chainage-a.chainage),mix=(x:number,y:number)=>x+(y-x)*t;
   result.push({...a,chainage:s,lat:mix(a.lat,p.lat),lon:mix(a.lon,p.lon),height:mix(a.height,p.height),width:tankHillLaneWidth(s)!,structure:s>=bridgeFrom&&s<=bridgeTo?'bridge':'road'});
  }
  const width=tankHillLaneWidth(p.chainage);
  result.push(width===undefined?p:{...p,width,structure:p.chainage>=bridgeFrom&&p.chainage<=bridgeTo?'bridge':'road'});
 }
 return result;
}
/** Easing's resampled distance grid can differ fractionally after a changed
 * path. Preserve every unchanged distant station exactly, with a bounded
 * smooth outer blend so earlier saves elsewhere cannot drift. */
export const TANK_HILL_MIGRATION_SCOPE=[from-200,to+200] as const;
export function tankHillBlendEased(old:RouteCoordinate[],next:RouteCoordinate[]):RouteCoordinate[]{
 const [lo,hi]=TANK_HILL_MIGRATION_SCOPE;
 const sample=(rows:RouteCoordinate[],s:number):RouteCoordinate=>{
  let a=0,b=rows.length-1;
  while(b-a>1){const m=(a+b)>>1;if(rows[m]!.chainage<=s)a=m;else b=m;}
  const p=rows[a]!,q=rows[b]!;
  if(s===p.chainage)return p;if(s===q.chainage)return q;
  const t=(s-p.chainage)/(q.chainage-p.chainage),mix=(x:number,y:number)=>x+(y-x)*t;
  return {...p,chainage:s,lat:mix(p.lat,q.lat),lon:mix(p.lon,q.lon),height:mix(p.height,q.height),width:mix(p.width,q.width)};
 };
 const result=old.filter(q=>q.chainage<lo),stations=[...new Set([...old.filter(q=>q.chainage<from||q.chainage>to),...next].filter(q=>q.chainage>=lo&&q.chainage<=hi).map(q=>q.chainage).concat(lo,hi))].sort((a,b)=>a-b);
 for(const s of stations){
  const p=sample(old,s),q=sample(next,s),t=Math.min(1,(s-lo)/(from-lo),(hi-s)/(hi-to)),w=t*t*(3-2*t),mix=(a:number,b:number)=>a+(b-a)*w;
  result.push(w===0?p:w===1?q:{...p,chainage:s,lat:mix(p.lat,q.lat),lon:mix(p.lon,q.lon),height:mix(p.height,q.height),width:mix(p.width,q.width)});
 }
 return result.concat(old.filter(q=>q.chainage>hi));
}
/** Exact common deck limits, not the 4km continuous OSM bridge tag. */
export function tankHillBridgeAt(route:WorldRoute,s:number):boolean|undefined{
 const local=tankHillSection(route,s);return local===undefined?undefined:local>=bridgeFrom-1e-6&&local<=bridgeTo+1e-6;
}
export function tankHillBridgeBounds(route:WorldRoute,start:number,end:number):number[]{
 const sections=route.sections.length?route.sections:[{route,offsetM:0,startM:0,endM:route.length}];
 return sections.filter(sec=>sec.route.id===TANK_HILL.routeId&&sec.route.data.tankHillModel).flatMap(sec=>[bridgeFrom+sec.offsetM,bridgeTo+sec.offsetM]).filter(s=>s>=start&&s<=end);
}
export function tankHillClearSpans(route:Pick<WorldRoute,'id'>):Array<readonly [number,number]>{
 return route.id===TANK_HILL.routeId?[TANK_HILL.railClear,...TANK_HILL.creekClear]:[];
}
/** Modelled track alignment retained under the new deck, with the contract's
 * 7.925m pier set-back and an extra metre for packed track/collider rounding. */
export function tankHillRailBelow(route:WorldRoute,x:number,z:number,s:number):boolean{
 if(!route.data.tankHillModel||route.id!==TANK_HILL.routeId||s<bridgeFrom-10||s>bridgeTo+10)return false;
 const line=TANK_HILL.railBed,clearance=7.925+1;
 for(let i=1;i<line.length;i++){
  const a=line[i-1]!,b=line[i]!,dx=b[0]-a[0],dz=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1)));
  if(Math.hypot(x-a[0]-dx*t,z-a[1]-dz*t)<clearance)return true;
 }
 return false;
}
