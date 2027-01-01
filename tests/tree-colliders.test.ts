import {hitByTree,restingAngle} from '../src/app/tree-landing';
import {frameSupports,postBends,roadsidePosts,signPosts,watchSign} from '../src/world/roadside-damage';
import { afterEach, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/app/physics-world';
import type { SolidTrunk } from '../src/app/tree-colliders';
import { trunkFor, type PlacedTree } from '../src/render/roadside-trees';
import { TREE_SPECIES, type TreeSpecies } from '../src/world/vegetation-spec';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT, VEHICLE_FIXED_DT } from '../src/vehicles';
import type { VehicleInput } from '../src/vehicles';

// G06/G08 (synthetic fixtures): roadside trees are solid. A car driven into a trunk records a
// normal physics impact through the same contact-force pipeline as barriers and other cars.
const flat = {
  positions: new Float32Array([-2000, 0, -2000, 2000, 0, -2000, -2000, 0, 2000, 2000, 0, 2000]),
  indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
};
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });

function tree(species: TreeSpecies, heightM: number, x: number, z: number, y = 0): PlacedTree {
  return { station: 0, side: 1, offsetM: 0, species, speciesIndex: TREE_SPECIES.indexOf(species), heightM, widthScale: 1, yaw: 0, x, y, z };
}
async function car(speedMps: number) {
  const state = createVehicleState('atlas-v16', { x: 0, y: 0.7, z: 0 }); state.speedMps = speedMps;
  const world = await PhysicsWorld.create(flat, null, state); owned.push(world); return world;
}
/** Holds a speed with the throttle until the first impact, then coasts. */
function drive(world: PhysicsWorld, seconds: number, targetMps: number) {
  let maxZ = -Infinity;
  for (let n = 0; n < Math.round(seconds / VEHICLE_FIXED_DT); n++) {
    const s = world.state, input: VehicleInput = world.impactCount ? IDLE_INPUT : { throttle: Math.min(1, Math.max(0, .4 * (targetMps - s.speedMps))), brake: 0, steer: 0 };
    world.step(input);
    maxZ = Math.max(maxZ, world.state.position.z);
  }
  return maxZ;
}

describe('solid roadside trees', () => {
  it('gives trunks a size by species; shrubs and saplings stay passable', () => {
    const fir = trunkFor(tree('douglas-fir', 30, 0, 0))!, veteran = trunkFor(tree('veteran-red-cedar', 30, 0, 0))!, alder = trunkFor(tree('red-alder', 30, 0, 0))!;
    expect(fir.radiusM).toBeGreaterThan(.4);
    expect(veteran.radiusM).toBeGreaterThan(fir.radiusM);
    expect(alder.radiusM).toBeLessThan(fir.radiusM);
    expect(fir.heightM).toBeGreaterThan(4);
    expect(trunkFor(tree('big-sagebrush', 1.5, 0, 0))).toBeNull();
    expect(trunkFor(tree('red-alder', 2, 0, 0))).toBeNull();
    for (const species of TREE_SPECIES) {
      const trunk = trunkFor(tree(species, 20, 0, 0));
      if (trunk) expect(trunk.radiusM).toBeLessThan(.8);
    }
  });

  it('keeps colliders only near the player and recycles them as the player moves', async () => {
    const world = await car(0);
    const trunks: SolidTrunk[] = [];
    for (let z = -1000; z <= 1000; z += 10) for (const x of [-40, -20, 20, 40]) trunks.push({ x, y: 0, z, radiusM: .4, heightM: 6, speciesIndex: 1 });
    world.trees.addTile('a', trunks);
    world.trees.update(0, 0);
    const near = trunks.filter(t => Math.hypot(t.x, t.z) <= world.trees.radiusM).length;
    expect(world.trees.stats.active).toBe(near);
    world.trees.update(0, 500);
    expect(world.trees.stats.active).toBe(trunks.filter(t => Math.hypot(t.x, t.z - 500) <= world.trees.radiusM).length);
    // Recycled from the pool: never more colliders than the peak set.
    expect(world.trees.stats.created).toBeLessThanOrEqual(world.trees.stats.peakActive + near);
    world.trees.update(0, 0);
    expect(world.trees.stats.created).toBeLessThanOrEqual(2 * near);
    world.trees.removeTile('a');
    expect(world.trees.stats).toMatchObject({ known: 0, active: 0 });
  });

  it('stops a car driven into a fir at 60 km/h with a damaging impact', async () => {
    const world = await car(60 / 3.6);
    world.trees.addTile('t', [trunkFor(tree('douglas-fir', 30, 0, 40))!]);
    const maxZ = drive(world, 4, 60 / 3.6);
    expect(world.impactCount).toBeGreaterThan(0);
    expect(world.treeImpactCount).toBeGreaterThan(0);
    expect(world.lastImpact?.tree).toMatchObject({ x: 0, z: 40 });
    expect(world.lastImpact?.side).toBe('front');
    // Delta-v is what the chassis actually lost (about its speed), not a solver spike.
    expect(world.peakImpactDeltaVMps).toBeGreaterThan(12);
    expect(world.peakImpactDeltaVMps).toBeLessThan(25);
    expect(world.state.damage.structure).toBeGreaterThan(.03);
    // Never through the trunk: the nose stops short of it.
    expect(maxZ).toBeLessThan(40);
    expect(Math.hypot(world.state.speedMps, world.state.lateralSpeedMps)).toBeLessThan(5);
  });

  it('bumps a tree at 15 km/h: a light dent, no real damage', async () => {
    const world = await car(15 / 3.6);
    world.trees.addTile('t', [trunkFor(tree('western-red-cedar', 25, 0, 20))!]);
    const maxZ = drive(world, 5, 15 / 3.6);
    expect(maxZ).toBeLessThan(20);
    // Every real hit leaves something (there was a threshold below which none did).
    expect(world.state.damage.structure).toBeGreaterThan(.005); expect(world.state.damage.structure).toBeLessThan(.02);
    expect(world.state.destroyed).toBe(false);
  });

  it('labels a sideways slide into a trunk as a hit on that side', async () => {
    for (const side of [1, -1] as const) {
      const state = createVehicleState('atlas-v16', { x: 0, y: 0.7, z: 0 }); state.lateralSpeedMps = 8 * side;
      const world = await PhysicsWorld.create(flat, null, state); owned.push(world);
      world.trees.addTile('t', [trunkFor(tree('douglas-fir', 30, 3 * side, 0))!]);
      for (let n = 0; n < 120 && !world.impactCount; n++) world.step(IDLE_INPUT);
      expect(world.lastImpact?.side).toBe(side > 0 ? 'right' : 'left');
    }
  });

  it('a glancing blow deflects the car instead of passing through', async () => {
    const world = await car(60 / 3.6);
    world.trees.addTile('t', [trunkFor(tree('douglas-fir', 30, .8, 40))!]);
    drive(world, 4, 60 / 3.6);
    expect(world.treeImpactCount).toBeGreaterThan(0);
    // The car was pushed off its line to the left of the trunk.
    expect(world.state.position.x).toBeLessThan(0);
  });

  it('drives past trees beside the road untouched, and over a sagebrush', async () => {
    const world = await car(60 / 3.6);
    const trunks = [-3, 3].flatMap(x => Array.from({ length: 20 }, (_, i) => trunkFor(tree('douglas-fir', 30, x, 20 + i * 15))!));
    world.trees.addTile('t', trunks);
    expect(trunkFor(tree('big-sagebrush', 1.5, 0, 60))).toBeNull();
    drive(world, 5, 60 / 3.6);
    expect(world.impactCount).toBe(0);
    expect(world.state.position.z).toBeGreaterThan(70);
  });

  it('trunks stay where they stand across an origin rebase', async () => {
    const world = await car(60 / 3.6);
    world.trees.addTile('t', [trunkFor(tree('douglas-fir', 30, 0, 40))!]);
    drive(world, .2, 60 / 3.6);
    world.rebase({ x: 256, y: 0, z: 256 });
    const maxZ = drive(world, 4, 60 / 3.6);
    expect(world.treeImpactCount).toBeGreaterThan(0);
    expect(maxZ).toBeLessThan(40);
  });
});

it('breaks a young tree, spends energy and leaves the fallen trunk lying however far the car goes on',async()=>{
  const world=await car(28),trunk=trunkFor(tree('red-alder',10,0,12))!;
  world.trees.addTile('young',[trunk]);
  for(let i=0;i<90&&!world.treeImpactCount;i++)world.step(IDLE_INPUT);
  expect(world.trees.down.size).toBe(1);
  expect(world.lastImpact!.deltaVMps).toBeGreaterThan(1);
  expect(world.state.speedMps).toBeGreaterThan(10);
  for(let i=0;i<180;i++)world.step(IDLE_INPUT);
  expect(world.trees.down.get(trunk)?.angle).toBeCloseTo(Math.PI/2);
  // Gone out of reach, unloaded and loaded again in the same drive, it still lies there; a new drive starts with it standing.
  world.trees.update(0,500);expect(world.trees.down.size).toBe(1);
  world.trees.removeTile('young');expect(world.trees.down.size).toBe(0);
  const again=trunkFor(tree('red-alder',10,0,12))!;world.trees.addTile('young',[again]);
  expect(world.trees.down.get(again)?.angle).toBeCloseTo(Math.PI/2);
  world.trees.standAgain();expect(world.trees.down.size).toBe(0);
});

it('bends a streamed lamp and its light together, resetting both on release',()=>{
 const positions=new Float32Array([0,0,0, 0,8,0]);
 const lamps=new Float32Array([0,8,0,1]);
 const part={key:'s',firm:0,small:true,fine:false,positions,posts:[{start:0,end:6,lamp:0}],normals:new Int8Array(),colours:new Uint8Array(),coords:new Float32Array(),indices:new Uint16Array()};
 const [post]=roadsidePosts({parts:[part],solids:new Float32Array(),lamps,rails:[],animals:new Float32Array()},{x:0,y:0,z:0});
 postBends.get(post!)!({dx:1,dz:0,angle:Math.PI/2,seconds:1});
 expect(positions[3]).toBeGreaterThan(7);expect(lamps[0]).toBe(positions[3]);
 postBends.get(post!)!();expect(lamps[1]).toBe(8);expect(positions[3]).toBe(0);
});

it('fits a log to an uphill bank and damages a car beneath it once',()=>{
 const t={x:0,y:0,z:0,radiusM:.24,heightM:6,fullHeightM:15,speciesIndex:1};
 const f={dx:0,dz:1,seconds:1,angle:1.42};
 expect(restingAngle(t,f,(_,z)=>z*.2)).toBeCloseTo(Math.PI/2-Math.atan(.2));
 const victim=createVehicleState('atlas-v16',{x:0,y:.6,z:7});
 const clear=createVehicleState('atlas-v16',{x:4,y:.6,z:7});
 expect(hitByTree(t,f,clear)).toBeUndefined();
 expect(hitByTree(t,f,victim)?.deltaVMps).toBeGreaterThan(3);
 const damage=victim.damage.structure;expect(damage).toBeGreaterThan(0);
 f.angle=1.5;expect(hitByTree(t,f,victim)).toBeUndefined();
 expect(victim.damage.structure).toBe(damage);
});

it('allows another physical car to fell a trunk',async()=>{
 const world=await car(0),vehicle=createVehicleState('police-sedan',{x:10,y:.65,z:0});
 vehicle.speedMps=30;world.addAgent('patrol',vehicle);
 world.trees.addTile('agent',[{x:10,y:0,z:9,radiusM:.14,heightM:6,speciesIndex:1}]);
 for(let n=0;n<100;n++)world.step(IDLE_INPUT);
 expect(world.trees.down.size).toBe(1);
});

it('breaks both posts across the bumper before resolving contacts',async()=>{
 const world=await car(28);
 const posts=[-.75,.75].map(x=>({x,y:0,z:12,radiusM:.055,heightM:1.5,fullHeightM:1.5,speciesIndex:0}));
 world.trees.addTile('fence',posts);
 for(let i=0;i<90&&!world.trees.down.size;i++)world.step(IDLE_INPUT);
 expect(world.trees.down.size).toBe(2);
 expect(world.state.speedMps).toBeGreaterThan(20);
});

function fixture(kind:string,x=0){
 const anchor={x,y:0,z:8},large=kind==='large';
 const face=new Float32Array([-1,2,0,1,2,0,1,4,0,-1,4,0]);
 if(kind==='lamp'){
  const positions=new Float32Array([0,-.25,0,0,8,0]);
  const part={key:'s',firm:0,small:true,fine:false,positions,posts:[{start:0,end:6,lamp:0}],normals:new Int8Array(),colours:new Uint8Array(),coords:new Float32Array(),indices:new Uint16Array()};
  return {face:positions,metal:positions,posts:roadsidePosts({parts:[part],solids:new Float32Array(),lamps:new Float32Array([0,8,0,1]),rails:[],animals:new Float32Array()},anchor)};
 }
 const metal=new Float32Array([...face,...(large?[0,3]:[0]).flatMap(d=>[d,-.6,0,d,-.6,0,d,-.6,0,d,-.6,0])]);
 const posts=signPosts(face,metal,[{faceStart:0,faceEnd:12,metalStart:0,metalEnd:metal.length,feet:large?[12,24]:[12],radius:large?.09:.055}],anchor);
 return {face,metal,posts};
}
for(const kind of ['small','large','lamp'])for(const kmh of [30,60,100,300]){
 it(`${kind} at ${kmh} km/h pays once for the complete fixture`,async()=>{
  const w=await car(kmh/3.6),{posts,face,metal}=fixture(kind);
  const original=face.slice(),back=metal.slice();
  w.trees.addTile('fixture',posts);
  for(let n=0;n<180&&!w.impactCount;n++)w.step(IDLE_INPUT);
  expect(w.impactCount).toBeGreaterThan(0);
  expect(w.state.speedMps).toBeLessThan(kmh/3.6);
  if(kmh===30&&kind!=='small'){
   expect(w.trees.down.size).toBe(0);
   expect(drive(w,.5,0)).toBeLessThan(8);
   return;
  }
  expect(w.trees.down.size).toBe(1);
  expect(w.state.damage.body).toBeGreaterThan(0);
  expect(w.state.speedMps).toBeGreaterThan(kmh/7.2);
  w.trees.advance(2);
  expect(face[5]).toBeGreaterThan(1);
  expect(metal[5]).toBeCloseTo(face[5]!);
  w.trees.update(500,0);w.trees.update(0,0);
  expect(w.trees.nearTrunk(3,8,4)).toBe(false);
  expect(face).not.toEqual(original);
  // It stays down while its tile is away and comes back; a new drive puts it up again.
  if(kmh===60){w.trees.removeTile('fixture');w.trees.addTile('fixture',posts);expect(w.trees.down.size).toBe(1);expect(face).not.toEqual(original);}
  w.trees.standAgain();
  expect(face).toEqual(original);expect(metal).toEqual(back);
  expect(w.trees.down.size).toBe(0);
  expect(w.trees.nearTrunk(0,8,1)).toBe(true);
 });
}
it('promotes remote sign supports and restores a mid-fall panel',async()=>{
 const w=await car(0),{posts,face}=fixture('large',300),original=face.slice();
 let updates=0;
 const stop=watchSign(face,()=>updates++);
 w.trees.addTile('remote',posts);
 const patrol=createVehicleState('police-sedan',{x:300,y:.65,z:0});
 patrol.speedMps=30;w.addAgent('patrol',patrol);
 for(let n=0;n<50;n++)w.step(IDLE_INPUT);
 expect(updates).toBeGreaterThan(0);
 expect(w.getAgent('patrol')!.state.damage.body).toBeGreaterThan(0);
 stop();w.trees.standAgain();expect(face).toEqual(original);
});
it.each([['light','boreal-absolut'],['heavy','aurora-e']] as const)('felling a tree harms a %s car no less for coming faster, and a sapling hardly at all',async(_,carId)=>{
 const harm=async(kmh:number,radiusM:number,heightM:number)=>{
  const def=getVehicleDefinition(carId),state=createVehicleState(carId,{x:0,y:def.cogHeightM+.05,z:0});state.speedMps=kmh/3.6;
  const w=await PhysicsWorld.create({positions:new Float32Array([-100,0,-100,100,0,-100,-100,0,100,100,0,100]),indices:new Uint32Array([0,2,1,1,2,3])},null,state);
  try{w.trees.addTile('row',[{x:0,y:0,z:10,radiusM,heightM:6,fullHeightM:heightM,speciesIndex:0}]);for(let i=0;i<120&&!w.trees.down.size;i++)w.step(IDLE_INPUT);expect(w.trees.down.size).toBe(1);return state.damage.structure;}finally{w.dispose();}
 };
 const fast=[];for(const kmh of [120,200,350])fast.push(await harm(kmh,.18,12));
 expect(Math.min(...fast)).toBeGreaterThan(.02);expect(fast[2]!).toBeGreaterThan(fast[0]!*.8);expect(Math.max(...fast)).toBeLessThan(.2);
 expect(await harm(200,.06,6)).toBeLessThan(.01);
});

it('restores fallen planted trunks by recorded position when tile tree indices change',async()=>{
 const world=await car(0);
 const target=trunkFor(tree('red-alder',8,10,50))!, other=trunkFor(tree('red-alder',8,30,70))!;
 const fall={atX:10,atZ:50,dx:1,dz:0,seconds:1,angle:1,rest:1};
 world.trees.addTile('changed',[other,target]);world.trees.restoreFalls([['changed',0,fall]]);
 expect([...world.trees.down.keys()].map(t=>[t.x,t.z])).toEqual([[10,50]]);
 expect(world.trees.saveFalls({x:10,z:50})[0]?.[1]).toBe(1);
 world.trees.standAgain();world.trees.restoreFalls([['changed',0,{...fall,atX:100,atZ:100}]]);
 expect(world.trees.down.size).toBe(0);
 world.trees.standAgain();world.trees.restoreFalls([['changed',0,{dx:1,dz:0,seconds:1,angle:1}]]);
 expect([...world.trees.down.keys()].map(t=>[t.x,t.z])).toEqual([[30,70]]);
});

it('immediately restores the active roadside tree collider to its saved fall',async()=>{
 const world=await car(0),t=trunkFor(tree('red-alder',8,10,20))!;
 world.trees.addTile('restored',[t]);world.trees.update(0,0);
 const collider=()=>{let found:import('@dimforge/rapier3d-compat').Collider|undefined;world.world.forEachCollider(c=>{if(world.trees.trunkOf(c)===t)found=c;});if(!found)throw new Error('missing promoted trunk');return found;};
 const fall={atX:t.x,atZ:t.z,dx:1,dz:0,seconds:2,angle:Math.PI/2,rest:Math.PI/2};
 world.trees.restoreFalls([['restored',0,fall]]);
 expect(collider().isEnabled()).toBe(true);
 expect(Math.abs(collider().rotation().z)).toBeCloseTo(Math.SQRT1_2,5);
 world.trees.standAgain();world.trees.restoreFalls([['restored',0,{...fall,seconds:.2,angle:.3}]]);
 expect(collider().isEnabled()).toBe(false);
});

it('disables every promoted support of a sign restored in its fallen pose',async()=>{
 const world=await car(0);
 const posts=[-1,1].map(x=>({x,y:0,z:20,radiusM:.055,heightM:4,fullHeightM:4,speciesIndex:0}));
 let bent=false;
 for(const t of posts){frameSupports.set(t,posts);postBends.set(t,f=>{bent=!!f;});}
 world.trees.addTile('sign',posts);world.trees.update(0,0);
 const enabled=()=>{const values:boolean[]=[];world.world.forEachCollider(c=>{if(posts.some(t=>world.trees.trunkOf(c)===t))values.push(c.isEnabled());});return values;};
 expect(enabled()).toEqual([true,true]);
 world.trees.restoreFalls([['sign',0,{atX:-1,atZ:20,dx:1,dz:0,seconds:2,angle:1,rest:1}]]);
 expect(bent).toBe(true);expect(enabled()).toEqual([false,false]);
 world.trees.standAgain();expect(bent).toBe(false);expect(enabled()).toEqual([true,true]);
});

it('returns a settled trunk collider to its original vertical dimensions on repair',async()=>{
 const world=await car(0),t=trunkFor(tree('red-alder',18,10,20))!;
 world.trees.addTile('repair',[t]);world.trees.update(0,0);
 const collider=()=>{let found:import('@dimforge/rapier3d-compat').Collider|undefined;world.world.forEachCollider(c=>{if(world.trees.trunkOf(c)===t)found=c;});if(!found)throw new Error('missing promoted trunk');return found;};
 const original=collider().halfHeight();
 world.trees.restoreFalls([['repair',0,{dx:1,dz:0,angle:Math.PI/2,rest:Math.PI/2,seconds:2}]]);
 expect(collider().halfHeight()).not.toBeCloseTo(original);
 world.trees.standAgain();
 expect(collider().halfHeight()).toBeCloseTo(original,5);
 expect(collider().rotation()).toMatchObject({x:0,y:0,z:0,w:1});
});

it('does not spend a falling tree impact on a harmless early brush of the car',()=>{
 const t={x:0,y:0,z:0,radiusM:.24,heightM:6,fullHeightM:15,speciesIndex:1};
 const victim=createVehicleState('atlas-v16',{x:0,y:.6,z:2});
 const f={dx:0,dz:1,seconds:.1,angle:.1};
 expect(hitByTree(t,f,victim)).toBeUndefined();
 expect(victim.damage.structure).toBe(0);
 victim.position.z=7;f.angle=1.42;
 const hit=hitByTree(t,f,victim);
 expect(hit?.deltaVMps).toBeGreaterThan(3);
 const damage=victim.damage.structure;expect(damage).toBeGreaterThan(0);
 f.angle=1.5;expect(hitByTree(t,f,victim)).toBeUndefined();expect(victim.damage.structure).toBe(damage);
});
