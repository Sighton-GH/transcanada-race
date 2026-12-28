import {routeSpec,config,json} from './route-input.mjs';
import {routeForSpec,routeProjector} from './corridor-sections.mjs';
import {writeFileSync} from 'node:fs';
import {basename} from 'node:path';
/** Reproject inventory chainages. Survey chainages and game offsets differ. */
const survey=routeSpec.survey?json(routeSpec.survey):null;
const records=(survey?.structures??[]).filter(s=>s.kind==='wildlife-overpass'||s.kind==='avalanche-path');
const route=records.length?routeForSpec(survey):null;
function point(s){
 let a=0,b=route.points.length-1;
 while(b-a>1){const k=(a+b)>>1;if(route.points[k].chainage<s)a=k;else b=k;}
 const p=route.points[a],q=route.points[b],u=(s-p.chainage)/(q.chainage-p.chainage);
 if(!(u>=0&&u<=1))throw Error('Outside survey at '+s);
 return {lat:p.lat+u*(q.lat-p.lat),lon:p.lon+u*(q.lon-p.lon)};
}
const legs=routeSpec.legs.map(l=>{
 const r=json(l.world+'/'+basename(json(l.world+'/route-manifest.json').route.url));
 return {id:l.routeId,length:r.points.at(-1).chainage,project:routeProjector(r,300),sites:[]};
});
function locate(s){
 const p=point(s);
 const match=legs.map(l=>({l,h:l.project(p)})).filter(q=>q.h&&q.h.distance<250).sort((a,b)=>a.h.distance-b.h.distance)[0];
 if(!match)throw Error('Unmatched protection survey at '+s);
 return match;
}
for(const s of records){
 const width=s.toM-s.fromM;
 if(!Number.isFinite(width)||width<=0)throw Error('Invalid survey span at '+s.fromM);
 if(s.kind==='wildlife-overpass'){
   const {l,h}=locate((s.fromM+s.toM)/2);
   l.sites.push(['crossing',h.chainage,width]);
   continue;
 }
 const n=Math.ceil(width/10),step=width/n;
 let previous;
 for(let i=0;i<n;i++){
   const {l,h}=locate(s.fromM+(i+.5)*step);
   const lo=Math.max(0,h.chainage-step/2),hi=Math.min(l.length,h.chainage+step/2);
   if(previous?.l===l&&lo<=previous.hi+step&&hi>=previous.lo-step){
     previous.lo=Math.min(previous.lo,lo);previous.hi=Math.max(previous.hi,hi);
   }else{
     previous={l,lo,hi,span:['avalanche',0,0]};
     l.sites.push(previous.span);
   }
   previous.span[1]=(previous.lo+previous.hi)/2;
   previous.span[2]=previous.hi-previous.lo;
 }
}
for(const {routeId,kind,s,width} of config.protection??[]){
 const l=legs.find(l=>l.id===routeId);
 if(!l||!['avalanche','crossing'].includes(kind)||!Number.isFinite(s)||s<0||s>l.length||!Number.isFinite(width)||!(width>0))throw Error('Invalid protection record');
 l.sites=l.sites.filter(([k,c])=>k!==kind||Math.abs(c-s)>1);
 l.sites.push([kind,s,width]);
}
const data=Object.fromEntries(legs.map(l=>[l.id,l.sites]));
writeFileSync('src/world/generated/protection-sites.ts',"export const sites:Record<string,['crossing'|'avalanche',number,number][]>="+JSON.stringify(data)+";\n");
