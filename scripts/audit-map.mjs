import {legsFile} from './route-input.mjs';
import {inspectLand} from './audit-land.mjs';
import {readFileSync} from 'node:fs';
const packages=JSON.parse(readFileSync(legsFile,'utf8')).legs;
import {m,fetcher} from './map-source.mjs';
import {existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {outline,duplicates} from '../src/world/outline.mjs';
import {parseArgs} from 'node:util';
import {parse,join} from 'node:path';
const {values:{leg,trial='',from='0',to='Infinity',all=false,strict=false,accept=false,out='audit-map.json'}}=parseArgs({options:{/** Where the full list goes. */out:{type:'string'},/** Print the known ones too. */all:{type:'boolean'},/** Fail on every fault, even within a known bucket. */strict:{type:'boolean'},/** Write what is found down as known. */accept:{type:'boolean'},trial:{type:'string'},leg:{type:'string'},from:{type:'string'},to:{type:'string'}}});
if(strict&&accept)throw Error('Strict audit cannot accept known faults');
const selected=packages.find(p=>p.id===leg||p.routeId===leg||p.world.split('/').at(-2)===leg);
Object.assign(m.trials,m.select('?try='+trial));
const race=await m.loadRaceWorldWithTerrains(fetcher);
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
  await m.inspectMeshes(race,Math.max(sec.startM,1000*Number(from)),Math.min(sec.endM,1000*Number(to)),(s,d,k,v,c,id)=>report(s-sec.offsetM,d,k,v,c,id),sec);
  return faults;
}
const sections=race.sections.filter(s=>(!leg||selected?.routeId===s.world.route.id)&&s.endM>=1000*Number(from)&&s.startM<=1000*Number(to));
if(!sections.length)throw Error("No route legs selected for audit");
if(!leg&&from==="0"&&to==="Infinity")for(const p of packages)if(!sections.some(s=>s.world.route.id===p.routeId))throw Error("Missing audit leg "+p.id);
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
// Keep the water report beside the requested map report, not in a renamed directory.
const {dir,name:stem,ext}=parse(out);
const waterOut=join(dir,(stem.endsWith('-map')?stem.slice(0,-4):stem)+'-water'+ext);
writeFileSync(waterOut,JSON.stringify({stepM:2,legs,tiles:Object.fromEntries(m.coverage)},null,2));
writeFileSync(out,JSON.stringify(faults,null,2));
// What is known and not mended yet. Anything beyond it is new and fails the check.
const KNOWN='tools/audit/known-faults.json',name=f=>[f.leg,f.fault.replace(/ (forward|reverse|-?1)$/,''),f.side,Math.round(f.km*4)/4].join('|');
if(accept){
  const auditedLegs=new Set(sections.map(s=>s.world.route.id));
  // A known bucket can cover 125 m on either side of its rounded station.
  // Only retire buckets wholly re-audited, and never touch unselected legs.
  const old=existsSync(KNOWN)?JSON.parse(readFileSync(KNOWN,'utf8')).filter(k=>{
    const [legId,,,station]=k.split('|'),km=Number(station);
    return !auditedLegs.has(legId)||!Number.isFinite(km)||Math.max(0,km-.125)<Number(from)||km+.125>Number(to);
  }):[];
  mkdirSync('tools/audit',{recursive:true});
  writeFileSync(KNOWN,JSON.stringify([...new Set([...old,...faults.map(name)])].sort(),null,1)+'\n');
}
const known=new Set(existsSync(KNOWN)?JSON.parse(readFileSync(KNOWN,'utf8')):[]),fresh=faults.filter(f=>!known.has(name(f)));
console.log(`${faults.length} faults, ${fresh.length} of them new`);
if(strict)console.log('Strict audit: all reported faults are failures, including known buckets');
for(const f of (all||strict)?faults:fresh)console.log(f.km.toFixed(3),f.side,f.fault,f.size,f.cause,f.leg,f.id);
if(strict?faults.length:fresh.length)process.exitCode=1;
