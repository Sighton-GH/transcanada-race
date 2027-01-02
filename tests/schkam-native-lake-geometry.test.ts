import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';

// Exact source lake and native dry centres, plus controls measured on the
// actual prior shoreline-corrected tiles. Changing another brook, the native
// source boundary or the road deliberately requires reviewing these witnesses.
type Probe={x:number;z:number;hint:number};
const fixture=JSON.parse(readFileSync('tests/fixtures/schkam-native-lake-geometry.json','utf8')) as {
 lake:Probe[];
 dryBanks:Array<Probe&{nativeEll:number;baselineError:number}>;
 brooks:Array<Probe&{waterEll:number;groundEll:number;depth:number}>;
 nativeDry:Array<Probe&{nativeEll:number;baselineError:number}>;
 nativeCoreLake:Probe[];
 laneStations:Array<{s:number;offsets:number[]}>;
 baselineNativeDryMAE:number;
};

it('holds the complete Schkam lake flat at the native estimate without cutting or flooding surveyed dry hillside',async()=>{
 const race=await raceWorld(),section=race.sections.find(s=>s.world.route.id==='hwy1-hope-cache-creek-dev-v1')!,route=section.world.route,toRace=route.frame.transformTo(race.route.frame);
 const from=section.offsetM+3800,to=section.offsetM+5100,{tiles}=await drawnTiles([[from,to]]),local=tiles.filter(t=>t.interval[0]<to&&t.interval[1]>from);
 const surfaces=local.map(tile=>({tile,water:tile.ground?.inland?new SurfaceSampler([drawnWater(tile.ground.inland)],24):undefined,land:tile.ground?new SurfaceSampler([tile.ground],24):undefined,road:new SurfaceSampler(tile.surfaces.filter(s=>s.kind==='road'||s.kind==='shoulder'),16)}));
 expect(local.map(t=>t.id)).toEqual(['hwy1-hope-cache-creek-001','hwy1-hope-cache-creek-002']);
 for(const tile of local){expect(tile.ground?.inland).toBeDefined();expect(hangingWater(tile.ground!,drawnWater(tile.ground!.inland!)).count).toBe(0);}
 function sample(p:{x:number;y:number;z:number},kind:'water'|'land'|'road'){
  const hits=surfaces.flatMap(s=>{const h=s[kind]?.sampleHeight(p.x-s.tile.anchor.x,p.z-s.tile.anchor.z);return h===undefined?[]:[h+s.tile.anchor.y];});
  return hits.length?Math.max(...hits):undefined;
 }
 function levels(p:Probe){
  const at=route.project(p.x,p.z,p.hint,2500),q=toRace.point({x:p.x,y:route.sample(at.chainage).y,z:p.z}),water=sample(q,'water'),ground=sample(q,'land');
  return {water:water===undefined?null:race.route.frame.toGlobal({...q,y:water}).height,ground:ground===undefined?null:race.route.frame.toGlobal({...q,y:ground}).height,depth:water===undefined||ground===undefined?null:water-ground};
 }
 // All witnessed real lake points must remain wet and at the flat native
 // still-water estimate. Also independently sample 130 native pixel
 // centres >30m inside the mapped lake so a tiny patch cannot pass.
 expect(fixture.lake).toHaveLength(8);expect(fixture.nativeCoreLake).toHaveLength(130);
 for(const p of fixture.lake){const a=levels(p);expect(a.water).not.toBeNull();expect(a.water!).toBeCloseTo(141.40,2);expect(a.depth!).toBeGreaterThan(.05);}
 let coreWet=0;for(const p of fixture.nativeCoreLake){const a=levels(p);if(a.water!==null&&a.depth!==null&&a.depth>.05){coreWet++;expect(a.water).toBeCloseTo(141.40,2);}}
 expect(coreWet/fixture.nativeCoreLake.length).toBeGreaterThanOrEqual(.98);
 // Four mapped dry banks include the independently measured hillside where
 // the rejected stage-only implementation cut 29m off the actual ground.
 expect(fixture.dryBanks).toHaveLength(4);for(const p of fixture.dryBanks){const a=levels(p);expect(a.water).toBeNull();expect(a.ground).not.toBeNull();expect(Math.abs(a.ground!-p.nativeEll)).toBeLessThanOrEqual(p.baselineError+.1);}
 // Broad native dry-centre check: no flooding or material regression of
 // any sampled bank, and a meaningful improvement over its prior error.
 // The retained 30m raster is not a centimetre-precise steep-bank survey;
 // a 3m per-probe error allowance remains below the 5m excavation reserve.
 expect(fixture.nativeDry).toHaveLength(176);let totalError=0;
 for(const p of fixture.nativeDry){const a=levels(p);expect(a.water).toBeNull();expect(a.ground).not.toBeNull();const error=Math.abs(a.ground!-p.nativeEll);expect(error).toBeLessThanOrEqual(p.baselineError+3);totalError+=error;}
 expect(totalError/fixture.nativeDry.length).toBeLessThanOrEqual(fixture.baselineNativeDryMAE-.5);
 // Neighboring mapped brooks must not inherit the expanded still-water
 // body's level or change their terrain: one historical shallow unsupported
 // brook sample is intentionally preserved here, not certified corrected.
 expect(fixture.brooks).toHaveLength(8);for(const p of fixture.brooks){const a=levels(p);expect(a.water).not.toBeNull();expect(a.ground).not.toBeNull();expect(a.depth).not.toBeNull();expect(a.water!).toBeCloseTo(p.waterEll,2);expect(a.ground!).toBeCloseTo(p.groundEll,2);expect(a.depth!).toBeCloseTo(p.depth,2);}
 let laneCount=0;for(const p of fixture.laneStations){const center=race.route.sample(section.offsetM+p.s);for(const d of p.offsets){const at={...center,x:center.x+Math.cos(center.heading)*d,z:center.z-Math.sin(center.heading)*d};expect(sample(at,'road')).toBeDefined();expect(sample(at,'water')).toBeUndefined();laneCount++;}}
 expect(laneCount).toBe(70);
},240000);
