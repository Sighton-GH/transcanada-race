import {legsFile} from './route-input.mjs';
import {inspectLand} from './audit-land.mjs';
import {readFileSync} from 'node:fs';
const packages=JSON.parse(readFileSync(legsFile,'utf8')).legs;
import {m,fetcher} from './map-source.mjs';
import {writeFileSync} from 'node:fs';
import {outline,duplicates} from '../src/world/outline.mjs';
import {parseArgs} from 'node:util';
const {values:{leg,trial='',from='0',to='Infinity'}}=parseArgs({options:{trial:{type:'string'},leg:{type:'string'},from:{type:'string'},to:{type:'string'}}});
const selected=packages.find(p=>p.id===leg||p.routeId===leg||p.world.split('/').at(-2)===leg);
Object.assign(m.trials,m.select('?try='+trial));
Object.assign(m.pack4,m.selectPack4("?try="+trial));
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
    m.inspectLink(link.spec.kind,rows,wings,emit);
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
  inspectLand(route,packages.find(p=>p.routeId===route.id).world,m.courseAt(route.id),report);
  await m.inspectMeshes(race,Math.max(sec.startM,1000*Number(from)),Math.min(sec.endM,1000*Number(to)),(s,d,k,v,c,id)=>report(s-sec.offsetM,d,k,v,c,id));
  return faults;
}
const sections=race.sections.filter(s=>(!leg||selected?.routeId===s.world.route.id)&&s.endM>=1000*Number(from)&&s.startM<=1000*Number(to));
if(!sections.length||Number(from)>Number(to))throw Error('Empty audit selection');
const faults=[];
for(const section of sections)faults.push(...await inspect(section));
const legs=Object.fromEntries(sections.map(s=>[s.world.route.id,{mapped:0,drawn:0,tiles:0}]));
for(const [id,{leg,mapped,drawn}] of m.samples){
  if(!legs[leg]||!m.coverage.has(id))continue;
  const row=legs[leg];row.mapped+=mapped;row.drawn+=drawn;row.tiles++;
  Object.assign(m.coverage.get(id),{leg,mappedSamples:mapped,drawnSamples:drawn});
}
for(const [id,row] of Object.entries(legs)){
  if(!row.tiles)throw Error('Missing two metre water audit for '+id);
  row.fraction=row.mapped?row.drawn/row.mapped:null;
  console.log(id,'2 m water coverage',row.drawn,'/',row.mapped,row.fraction);
}
writeFileSync((process.env.TCR_AUDIT_PREFIX??'')+'audit-water.json',JSON.stringify({stepM:2,legs,tiles:Object.fromEntries(m.coverage)},null,2));
writeFileSync((process.env.TCR_AUDIT_PREFIX??'')+'audit-map.json',JSON.stringify(faults,null,2));
for(const f of faults)console.log(f.km.toFixed(3),f.side,f.fault,f.size,f.cause,f.leg,f.id);
if(faults.length)process.exitCode=1;
