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
 return {id:l.routeId,project:routeProjector(r,300),sites:[]};
});
for(const s of records){
 const p=point((s.fromM+s.toM)/2);
 const match=legs.map(l=>({l,h:l.project(p)})).filter(q=>q.h&&q.h.distance<250).sort((a,b)=>a.h.distance-b.h.distance)[0];
 if(!match)continue;
 match.l.sites.push([s.kind==='wildlife-overpass'?'crossing':'avalanche',Math.round(match.h.chainage),s.toM-s.fromM]);
}
for(const {routeId,kind,s,width} of config.protection??[]){
 const l=legs.find(l=>l.id===routeId);
 if(!l||!['avalanche','crossing'].includes(kind)||!Number.isFinite(s)||!(width>0))throw Error('Invalid protection record');
 l.sites.push([kind,s,width]);
}
const data=Object.fromEntries(legs.map(l=>[l.id,l.sites]));
writeFileSync('src/world/generated/protection-sites.ts',"export const sites:Record<string,['crossing'|'avalanche',number,number][]>="+JSON.stringify(data)+";\n");
