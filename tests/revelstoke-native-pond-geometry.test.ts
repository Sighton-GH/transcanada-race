import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {drawnTiles,raceWorld} from './support/ground-tiles';
import {SurfaceSampler} from '../src/world/surface-sampler';
import {drawnWater,hangingWater} from '../scripts/audit-surfaces';

// Source-pinned native pixel centres and the exact mapped western pond
// ring, with 32 unrelated water/ground answers from the actual old tile.
// If other bodies are intentionally corrected later, review those witnesses
// explicitly rather than silently dropping their preservation check.
const probes=JSON.parse(readFileSync('tests/fixtures/revelstoke-051-native-pond-probes.json','utf8')) as {
 nativeWater:Array<{x:number;z:number;groundEll:number;row:number;target:boolean;expectedWaterEll?:number;expectedGroundEll?:number;expectedDepth?:number}>;
 nativeDry:Array<{x:number;z:number;groundEll:number;shoreDistance:number}>;
 targetRing:Array<readonly[number,number]>;sourceAreaM2:number;
};
function inside(r:ReadonlyArray<readonly[number,number]>,x:number,z:number){let n=0;for(let i=1;i<r.length;i++){const a=r[i-1]!,b=r[i]!;if((a[1]>z)===(b[1]>z))continue;if(x<a[0]+(z-a[1])*(b[0]-a[0])/(b[1]-a[1]))n++;}return n%2===1;}

it('keeps the mapped far pond visibly wet and supported at the native source estimate, without flooding nearby dry banks',async()=>{
 const race=await raceWorld(),section=race.sections.find(s=>s.world.route.id==='hwy1-revelstoke-golden-dev-v1')!,route=section.world.route,toOwn=race.route.frame.transformTo(route.frame);
 const {tiles}=await drawnTiles([[section.offsetM+112300,section.offsetM+114300]]),tile=tiles.find(t=>t.id==='hwy1-revelstoke-golden-051')!;
 expect(tile.ground?.inland).toBeDefined();const g=tile.ground!,sheet=drawnWater(g.inland!);
 function own(mesh:{positions:ArrayLike<number>;indices:ArrayLike<number>}){
  const positions=new Float64Array(mesh.positions.length);
  for(let i=0;i<positions.length;i+=3){const p=toOwn.point({x:mesh.positions[i]!+tile.anchor.x,y:mesh.positions[i+1]!+tile.anchor.y,z:mesh.positions[i+2]!+tile.anchor.z});positions.set([p.x,p.y,p.z],i);}
  return {positions,indices:Uint32Array.from(mesh.indices)};
 }
 const water=new SurfaceSampler([own(sheet)],16),land=new SurfaceSampler([own(g)],16);
 function levels(x:number,z:number){const y=water.sampleHeight(x,z),ground=land.sampleHeight(x,z);return {water:y===undefined?null:route.frame.toGlobal({x,y,z}).height,ground:ground===undefined?null:route.frame.toGlobal({x,y:ground,z}).height,depth:y!==undefined&&ground!==undefined?y-ground:null};}
 expect(hangingWater(g,sheet).count).toBe(0);
 let target=0,other=0;
 for(const p of probes.nativeWater){const actual=levels(p.x,p.z);expect(actual.water).not.toBeNull();expect(actual.ground).not.toBeNull();expect(actual.depth).not.toBeNull();
  if(p.target){target++;expect(actual.water!).toBeCloseTo(975.94,2);expect(actual.depth!).toBeGreaterThan(.05);}
  else {other++;expect(actual.water!).toBeCloseTo(p.expectedWaterEll!,2);expect(actual.ground!).toBeCloseTo(p.expectedGroundEll!,2);expect(actual.depth!).toBeCloseTo(p.expectedDepth!,2);}
 }
 expect(target).toBe(11);expect(other).toBe(32);
 // Independently reject a "fix" that drains the mapped body by sampling its
 // entire exact source ring on a regular five-metre grid. The old hanging
 // surface covered 372/377 points; the supported candidate covers 375/377.
 const ring=probes.targetRing,xs=ring.map(p=>p[0]),zs=ring.map(p=>p[1]);let mapped=0,wet=0;
 for(let x=Math.floor(Math.min(...xs)/5)*5+2.5;x<Math.max(...xs);x+=5)for(let z=Math.floor(Math.min(...zs)/5)*5+2.5;z<Math.max(...zs);z+=5)if(inside(ring,x,z)){
  mapped++;const p=levels(x,z);if(p.water!==null&&p.depth!==null&&p.depth>.05)wet++;
 }
 expect(mapped).toBe(377);expect(wet/mapped).toBeGreaterThanOrEqual(.99);
 // One edge-adjacent native dry pixel had a tiny sheet triangle before the
 // repair; its new surface is below the actual ground. No dry water rises.
 let dryWet=0;for(const p of probes.nativeDry){const q=levels(p.x,p.z);if(q.water!==null){dryWet++;expect(q.depth).not.toBeNull();expect(q.depth!).toBeLessThanOrEqual(.05);}}
 expect(dryWet).toBeLessThanOrEqual(1);
},240000);
