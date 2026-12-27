import {readFileSync,writeFileSync} from 'node:fs';import {join} from 'node:path';import {createRequire} from 'node:module';
const ROOT=process.cwd();const {build}=createRequire(join(ROOT,'package.json'))('esbuild');
const r=await build({stdin:{contents:`export {profileFaults} from './src/world/link-profile';export {brokenReturns} from './src/world/bridge-return';export {OSM_ROADSIDE_BY_ROUTE} from './src/world/osm-roadside-routes';export {loadOsmRoadside} from './src/world/osm-roadside';export {loadRaceWorld} from './src/world/race-world.ts';export {linkPlans,linkPoint,highwaySide,linkPavementAt,LINK_DECK_M} from './src/world/road-links.ts';export {wingsOf} from './src/world/road-link-meshes.ts';export {overpassPlans} from './src/world/highway-structures.ts';export {frameAt} from './src/world/interchanges.ts';`,resolveDir:ROOT,loader:'ts'},absWorkingDir:ROOT,bundle:true,write:false,format:'esm',platform:'node',target:'node22',logLevel:'error'});
const m=await import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));
const legs=JSON.parse(readFileSync('tools/legs/highway-1-legs.json','utf8')).legs.map(l=>({p:l.servedAt,f:l.world})).sort((a,b)=>b.p.length-a.p.length);
const fetcher=async i=>{const p=String(i),l=legs.find(l=>p.startsWith(l.p));return new Response(Uint8Array.from(readFileSync(join(l.f,p.slice(l.p.length)))));};globalThis.fetch=fetcher;
import {outline,duplicates} from '../src/world/outline.mjs';
import {parseArgs} from 'node:util';
const {values:{leg,from='0',to='Infinity'}}=parseArgs({options:{leg:{type:'string'},from:{type:'string'},to:{type:'string'}}});
const race=await m.loadRaceWorld(fetcher);
async function inspect(sec){
  const route=sec.world.route, faults=[];
  function report(s,lateral,fault,size,cause,id){
    const km=(s+sec.offsetM)/1000;
    if(km>=Number(from)&&km<=Number(to))faults.push({leg:route.id,km,side:lateral<0?'left':lateral>0?'right':'centre',fault,size,cause,id});
  }
  for(const group of m.linkPlans(route))for(const link of group.links){
    const rows=link.rows, wings=m.wingsOf(route,link);
    function emit(i,kind,size,cause){
      const r=rows[i],f=m.frameAt(route,r.s);
      report(r.s,(r.x-f.x)*f.nx+(r.z-f.z)*f.nz,kind,size,cause,link.spec.id);
    }
    if(['road','ramp'].includes(link.spec.kind)){
      for(const f of m.profileFaults(rows))emit(f.i,f.kind,f.size,'height constraints');
    }
    for(const side of [-1,1])for(const i of m.brokenReturns(rows,wings[side]))
      emit(i,'missing wing '+side,rows[i].u-rows[i-1].u,'blocked footing');
    for(let i=1;i<rows.length-1;i++)if(rows[i].bridge&&!rows[i-1].bridge&&!rows[i+1].bridge)
      emit(i,'isolated deck',1,'span shorter than a station');
  }
  const source=m.OSM_ROADSIDE_BY_ROUTE[route.id];
  if(source){
    const osm=await m.loadOsmRoadside(source,sec.fetch),seen=[];
    if(!osm)throw Error('Missing roadside '+route.id);
    for(const b of osm.buildingsIn(sec.startM-sec.offsetM,sec.endM-sec.offsetM)){
      const shape=outline(b.ring.map(p=>route.frame.toLocal({...p,height:0})));
      while(seen.length&&seen[0].s<b.chainage-500)seen.shift();
      for(const q of seen)if(duplicates(q.shape,shape)){
        const f=m.frameAt(route,b.chainage),p=shape.ring[0];
        report(b.chainage,(p.x-f.x)*f.nx+(p.z-f.z)*f.nz,'overlap','>50%','duplicate source '+q.id,b.id);
      }
      seen.push({s:b.chainage,shape,id:b.id});
    }
  }
  return faults;
}
const sections=race.sections.filter(s=>(!leg||leg===s.world.route.id)&&s.endM>=1000*Number(from)&&s.startM<=1000*Number(to));
if(!sections.length||Number(from)>Number(to))throw Error('Empty audit selection');
const faults=(await Promise.all(sections.map(inspect))).flat();
writeFileSync('audit-map.json',JSON.stringify(faults,null,2));
for(const f of faults)console.log(f.km.toFixed(3),f.side,f.fault,f.size,f.cause,f.leg,f.id);
if(faults.length)process.exitCode=1;
