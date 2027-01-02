import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';
import {sheetArea} from '../src/world/channel';
import {uphillWater} from '../scripts/map-mesh';
import {highwaySide} from '../src/world/road-links';
import {ROADSIDE_M} from '../src/world/carriageway';
type Probe={x:number;z:number;hint:number};
const fixture=JSON.parse(readFileSync('tests/fixtures/cache-creek-river-1343703-geometry.json','utf8')) as {
 sourceWet:Array<Probe&{stage:number;depth:number}>;
 sourceIslands:Array<Probe&{ground:number|null}>;
 adjacentSourceWet:Array<Probe&{stage:number;oldGround:number;ground:number;depth:number}>;
 envelope:{hash:string;count:number;eligible:number};
 laneHash:string;laneCount:number;
 tiles:Array<{id:string;surfaceHashes:Array<{kind:string;sha:string}>;oldWaterArea:number;waterArea:number;hangingCount:number;hangingWorst:number;maxUphill:number}>;
};
const sha=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function meshHash(s:{positions:Float32Array;indices:Uint32Array|Uint16Array}){return createHash('sha256').update(Buffer.from(s.positions.buffer,s.positions.byteOffset,s.positions.byteLength)).update(Buffer.from(s.indices.buffer,s.indices.byteOffset,s.indices.byteLength)).digest('hex');}
it('restores whole source river water while preserving mapped islands, neighboring water and historical road support',async()=>{
 const race=await raceWorld(),section=race.sections.find(s=>s.world.route.id==='hwy1-cache-creek-kamloops-dev-v1')!,route=section.world.route,toRace=route.frame.transformTo(race.route.frame);
 const from=section.offsetM+24400,to=section.offsetM+26700,{tiles}=await drawnTiles([[from,to]]),local=tiles.filter(t=>t.interval[0]<to&&t.interval[1]>from);
 const surfaces=local.map(tile=>({tile,water:tile.ground?.inland?new SurfaceSampler([drawnWater(tile.ground.inland)],24):undefined,land:tile.ground?new SurfaceSampler([tile.ground],24):undefined,road:new SurfaceSampler(tile.surfaces.filter(s=>s.kind==='road'||s.kind==='shoulder'),16)}));
 function sample(p:{x:number;y:number;z:number},kind:'water'|'land'|'road'){
  return surfaces.flatMap(s=>{const h=s[kind]?.sampleHeight(p.x-s.tile.anchor.x,p.z-s.tile.anchor.z);return h===undefined?[]:[{height:h+s.tile.anchor.y,tile:s.tile.id}];}).sort((a,b)=>b.height-a.height)[0];
 }
 function levels(p:Probe){
  const at=route.project(p.x,p.z,p.hint,2500),q=toRace.point({x:p.x,y:route.sample(at.chainage).y,z:p.z}),wet=sample(q,'water'),ground=sample(q,'land');
  return {water:wet?race.route.frame.toGlobal({...q,y:wet.height}).height:null,ground:ground?race.route.frame.toGlobal({...q,y:ground.height}).height:null,depth:wet&&ground?wet.height-ground.height:null};
 }
 expect(fixture.sourceWet).toHaveLength(8);for(const p of fixture.sourceWet){const hit=levels(p);expect(hit.water).not.toBeNull();expect(hit.water!).toBeCloseTo(p.stage,2);expect(hit.depth!).toBeGreaterThan(1.5);}
 expect(fixture.sourceIslands).toHaveLength(4);for(const p of fixture.sourceIslands){const hit=levels(p);expect(hit.water).toBeNull();if(p.ground!==null){expect(hit.ground).not.toBeNull();expect(hit.ground!).toBeCloseTo(p.ground,2);}}
 // These are independently mapped wet in relation12576249, not dry banks.
 // The source is not a bed survey; the old underwater depth is not asserted.
 expect(fixture.adjacentSourceWet).toHaveLength(2);for(const p of fixture.adjacentSourceWet){const hit=levels(p);expect(hit.water).not.toBeNull();expect(hit.water!).toBeCloseTo(p.stage,2);expect(hit.depth!).toBeGreaterThan(.5);}
 expect(local.map(t=>t.id)).toEqual(fixture.tiles.map(t=>t.id));
 for(const [i,tile] of local.entries()){
  const expected=fixture.tiles[i]!,g=tile.ground!,w=g.inland!,sheet=drawnWater(w),hanging=hangingWater(g,sheet);
  expect(sheetArea(sheet.positions,sheet.indices)).toBeCloseTo(expected.waterArea,1);
  expect(hanging.count).toBeLessThanOrEqual(expected.hangingCount);expect(hanging.worst).toBeLessThanOrEqual(expected.hangingWorst+.001);
  expect(uphillWater(w,tile.anchor,race.route.frame).max).toBeLessThanOrEqual(expected.maxUphill+.001);
  expect(tile.surfaces.filter(s=>['road','shoulder','structure','rail'].includes(s.kind)).map(s=>({kind:s.kind,sha:meshHash(s)}))).toEqual(expected.surfaceHashes);
 }
 const lanes=Array.from({length:24},(_,i)=>24400+i*100).map(s=>{
  const center=race.route.sample(section.offsetM+s),left=highwaySide(route,s,-1),right=highwaySide(route,s,1),offsets=[-2,0,2,left.paved*.75,right.paved*.75];
  return {s,paved:[left.paved,right.paved],lanes:offsets.map(d=>{const q={...center,x:center.x+Math.cos(center.heading)*d,z:center.z-Math.sin(center.heading)*d},road=sample(q,'road'),water=sample(q,'water');expect(road).toBeDefined();expect(water).toBeUndefined();return {d,road,water,above:road&&water?water.height-road.height:null};})};
 });
 expect(lanes.reduce((n,r)=>n+r.lanes.length,0)).toBe(fixture.laneCount);expect(sha(lanes)).toBe(fixture.laneHash);
 // Actual pre-fix support sampled every10m and 0.5m across historical
 // legal save radius (and +2m wheel margin). Changing a road deliberately
 // requires revalidating this exact historical witness; do not relax it.
 const envelopeMeshes=tiles.map(tile=>({tile,ground:tile.ground?new SurfaceSampler([tile.ground],24):undefined,support:new SurfaceSampler(tile.surfaces.filter(s=>['terrain','road','shoulder','structure','rail'].includes(s.kind)),24)}));
 function height(p:{x:number;y:number;z:number},kind:'ground'|'support'){const ys=envelopeMeshes.flatMap(s=>{const y=s[kind]?.sampleHeight(p.x-s.tile.anchor.x,p.z-s.tile.anchor.z,kind==='support'?p.y-s.tile.anchor.y-8:-Infinity,kind==='support'?p.y-s.tile.anchor.y+5:Infinity);return y===undefined?[]:[y+s.tile.anchor.y];});return ys.length?Math.max(...ys):null;}
 const envelope=[];for(let s=24400;s<=26700;s+=10){const p=race.route.sample(section.offsetM+s),edge=route.sample(s).width/2+ROADSIDE_M;for(let d=-Math.ceil((edge+2)*2)/2;d<=edge+2+.25;d+=.5){const q={...p,x:p.x+Math.cos(p.heading)*d,z:p.z-Math.sin(p.heading)*d};envelope.push({s,d,eligible:Math.abs(d)<=edge,ground:height(q,'ground'),support:height(q,'support')});}}
 expect(envelope).toHaveLength(fixture.envelope.count);expect(envelope.filter(p=>p.eligible)).toHaveLength(fixture.envelope.eligible);expect(envelope.every(p=>p.ground!==null&&p.support!==null)).toBe(true);expect(sha(envelope)).toBe(fixture.envelope.hash);
},240000);
