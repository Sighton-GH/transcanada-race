/** Frozen pre-lane-correction geometry. Decodes only near a migrated old pose. */
import {PORT_LANES_V15_LINKS,PORT_LANES_V15_MAIN} from './generated/port-lanes-v15';
import {PORT_NORTH_V14_ROWS} from './generated/port-collector-north-v14';
import {roadLinkGroups,groupIndex,type GroupPlan,type LinkPlan,type LinkRow} from './road-links';
import type {WorldRoute} from './route';
const scales=[1000,1000,1000,100000,100000,100000,1000,1000,1000,1000,1000,1000];
const rowsCache=new Map<string,LinkRow[]>();
export function portV15Rows(id:string):readonly LinkRow[]{
 let rows=rowsCache.get(id);if(rows)return rows;
 const item=PORT_LANES_V15_LINKS[id];if(!item)return [];
 const [,count,encoded]=item,bytes=atob(encoded),prev=Array<number>(12).fill(0);let k=0;rows=[];
 for(let i=0;i<count;i++){const q:number[]=[];for(let j=0;j<12;j++){let v=0,shift=0,b:number;do{if(k>=bytes.length||shift>28)throw Error('Invalid Port v15 archive');b=bytes.charCodeAt(k++);v|=(b&127)<<shift;shift+=7;}while(b&128);prev[j]!+=(v>>>1)^-(v&1);q.push(prev[j]!/scales[j]!);}
  const [x,z,y,nx,nz,tilt,left,right,laneLeft,laneRight,s,u]=q;rows.push({x:x!,z:z!,y:y!,nx:nx!,nz:nz!,tilt:tilt!,left:left!,right:right!,laneLeft:laneLeft!,laneRight:laneRight!,s:s!,u:u!,bridge:false,beside:false,hideLeft:false,hideRight:false,hideAll:false});
 }
 if(k!==bytes.length)throw Error('Trailing Port v15 archive');rowsCache.set(id,rows);return rows;
}
const groupsCache=new WeakMap<WorldRoute,Map<number,GroupPlan[]>>();
export function portV15Groups(route:WorldRoute,version:14|15=15):readonly GroupPlan[]{
 let byVersion=groupsCache.get(route);if(!byVersion)groupsCache.set(route,byVersion=new Map());const old=byVersion.get(version);if(old)return old;
 const groups:GroupPlan[]=[];for(const spec of roadLinkGroups(route)){const links:LinkPlan[]=[];
  for(const link of spec.links){const item=PORT_LANES_V15_LINKS[link.id];if(!item||item[0]!==spec.id)continue;let rows=[...portV15Rows(link.id)];const oldY=version===14?PORT_NORTH_V14_ROWS[link.id]:undefined;
   if(oldY){if(oldY.length!==rows.length)throw Error('Port v14/v15 row count mismatch');rows=rows.map((r,i)=>({...r,y:oldY[i]![1],tilt:oldY[i]![2]}));}
   links.push({spec:link,rows,grade:0,fromM:Math.min(...rows.map(r=>r.s)),toM:Math.max(...rows.map(r=>r.s))});
  }
  if(links.length){const group={spec,links,fromM:Math.min(spec.fromM,...links.map(l=>l.fromM)),toM:Math.max(spec.toM,...links.map(l=>l.toM))};groupIndex(group);groups.push(group);}
 }
 byVersion.set(version,groups);return groups;
}
export function portV15Main(s:number):readonly [number,number,number,number]|undefined{
 const {first,last,step,rows}=PORT_LANES_V15_MAIN;if(s<first||s>last)return undefined;const n=(s-first)/step,i=Math.min(rows.length-2,Math.floor(n)),t=n-i,a=rows[i]!,b=rows[i+1]!;
 return [0,1,2,3].map(k=>(a[k]!+(b[k]!-a[k]!)*t)/1000) as [number,number,number,number];
}
