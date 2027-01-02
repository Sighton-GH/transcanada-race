import { afterEach, describe, expect, it } from 'vitest';
import { standsIn } from '../src/app/land-solids';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, VEHICLE_FIXED_DT } from '../src/vehicles';
import { FOREST_SPECIES } from '../src/world/forest-mix';
import { landFalls } from '../src/world/tree-fall';
import { itemsAround, solidLand, trunkOf } from '../src/world/solid-land';

// Synthetic: a flat field, one tree of the drawn forest, one that only stands near the camera, a house and a lamp.
const flat = { positions: new Float32Array([-2000, 0, -2000, 2000, 0, -2000, -2000, 0, 2000, 2000, 0, 2000]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const FIR = FOREST_SPECIES.indexOf('douglas-fir'), ASPEN = FOREST_SPECIES.indexOf('trembling-aspen'), SAGE = FOREST_SPECIES.indexOf('big-sagebrush');
const owned: PhysicsWorld[] = [];
afterEach(() => { for (const w of owned) w.dispose(); owned.length = 0; });
async function run(forest: number[], close: number[], things: number[], seconds = 5, z = 0) {
  const state = createVehicleState('atlas-v16', { x: 0, y: .7, z }); state.speedMps = 15;
  const world = await PhysicsWorld.create(flat, null, state), trees = Float32Array.from(forest); owned.push(world);
  world.land.addTile('t', trees, solidLand(trees, Float32Array.from(close), Float32Array.from(things)));
  for (let n = 0; n < seconds / VEHICLE_FIXED_DT; n++) world.step({ throttle: .3, brake: 0, steer: 0 });
  return world;
}

describe('the land beside the road is solid (G06/G08)', () => {
  it('leaves sagebrush and saplings out', () => {
    const list = Float32Array.from([0, 0, 0, 20, FIR + .3, 0, 0, 0, 2.5, FIR + .3, 0, 0, 0, 6, SAGE + .3]);
    expect(trunkOf(list, 0)?.radiusM).toBeGreaterThan(.2); expect(trunkOf(list, 1)).toBeNull(); expect(trunkOf(list, 2)).toBeNull();
  });
  it('finds a long building from any place beside it', () => {
    const { thingCells } = solidLand(undefined, undefined, Float32Array.from([0, 0, 0, 90, 10, 6, 2, .4])), found: number[] = [];
    itemsAround(thingCells, 80 * Math.cos(.4), 80 * Math.sin(.4), 5, i => found.push(i)); expect(found).toContain(0);
  });
  it.each([
    ['a tree of the forest', [0, 0, 40, 20, FIR + .3], [], []],
    ['a tree that takes the place of a picture', [], [0, 0, 40, 20, FIR + .3], []],
    ['a house', [], [], [0, 0, 45, 6, 5, 5, 2, 0]],
    ['a lamp post', [], [], [0, 0, 40, 0, .13, 5, 1, 0]],
  ])('stops a car at %s', async (_name, forest, close, things) => {
    const world = await run(forest, close, things);
    expect(world.impactCount).toBeGreaterThan(0); expect(world.state.position.z).toBeLessThan(40);
  });
  it.each([['forest', [0, 0, 40, 8, ASPEN + .3], []], ['trees in place of a picture', [], [0, 0, 40, 8, ASPEN + .3]]])('fells a slim tree of the %s, which lies there until its tile goes', async (_name, forest, close) => {
    const world = await run(forest, close, [], 4.5); expect(world.land.down.size).toBe(1); expect(world.treeImpactCount).toBe(1);
    const [tree, fall] = [...world.land.down][0]!; expect(fall.angle).toBeCloseTo(fall.rest!); expect(fall.dz).toBeGreaterThan(.99); expect(tree.fullHeightM).toBeGreaterThan(5);
    expect(world.state.position.z).toBeGreaterThan(38); expect([...landFalls.values()].map(m => [...m.keys()])).toEqual([[0]]);
    world.land.removeTile('t'); expect(world.land.down.size).toBe(0); expect(landFalls.size).toBe(0);
  });
  it('clears both sets of fallen trees when one tile leaves', async () => {
    const world = await run([0, 0, 40, 8, ASPEN + .3], [0, 0, 50, 8, ASPEN + .3], [], 5);
    expect(landFalls.size).toBe(2); world.land.removeTile('t'); expect(landFalls.size).toBe(0);
  });
  it('is known before it is switched on', async () => {
    const world = await run([300, 0, 40, 20, FIR + .3], [], [300, 0, 80, 10, 4, 5, 2, 0, 300, 0, 120, 0, .13, 5, 1, 0], .1), near = (x: number, z: number) => world.land.near(x, z, 1.8);
    expect([near(301, 41), near(309, 84), near(301, 121)]).toEqual([true, true, true]); expect([near(304, 41), near(313, 84), near(303, 121)]).toEqual([false, false, false]);
  });
  it('leans a long hall with its land', async () => {
    // Far from the frame's origin the way up is 2.6 degrees off the y axis: 60 m along the hall that is 2.7 m.
    const lean = .045, up = { x: -Math.sin(lean), y: Math.cos(lean), z: 0 }, state = createVehicleState('atlas-v16', { x: 0, y: .7, z: 0 }); state.speedMps = 15;
    const hall = Float32Array.from([-60, -2.7, 45, 62, 5, 1.2, .5, 0]);
    for (const [way, stopped] of [[up, true], [undefined, false]] as const) {
      const world = await PhysicsWorld.create(flat, null, structuredClone(state)); owned.push(world); world.land.addTile('t', undefined, solidLand(undefined, undefined, hall, way));
      for (let n = 0; n < 5 / VEHICLE_FIXED_DT; n++) world.step({ throttle: .3, brake: 0, steer: 0 });
      expect(world.impactCount > 0, String(stopped)).toBe(stopped);
    }
  });
  it('lets a car drive on where nothing stands', async () => { const world = await run([12, 0, 40, 20, FIR + .3], [], []); expect(world.impactCount).toBe(0); expect(world.state.position.z).toBeGreaterThan(60); });
  it('lets go of a car that already stands in a tree, and is solid once it is out', async () => {
    const world = await run([0, 0, 0, 20, FIR + .3], [], [], 1); expect(world.impactCount).toBe(0); expect(world.state.position.z).toBeGreaterThan(10);
    for (let n = 0; n < 24; n++) world.step({ throttle: 0, brake: 1, steer: 0 });
    expect(world.land.stats.active).toBe(1);
  });

  it('promotes a round trunk beside a vehicle corner instead of treating its bounding box as a collision',async()=>{
    const car={x:0,z:0,heading:0,halfLengthM:2,halfWidthM:.9},near={at:{x:1.15,y:0,z:2.25},halfLength:0,halfWidth:.3,turn:0};
    expect(standsIn(car,near)).toBe(false);
    expect(standsIn(car,{...near,at:{x:1.05,y:0,z:2.15}})).toBe(true);
    const angle=.7,c=Math.cos(angle),s=Math.sin(angle),at=(x:number,z:number)=>({x:x*c+z*s,y:0,z:-x*s+z*c});
    expect(standsIn({...car,heading:angle},{...near,at:at(1.15,2.25)})).toBe(false);
    expect(standsIn({...car,heading:angle},{...near,at:at(1.05,2.15)})).toBe(true);
    const state=createVehicleState('atlas-v16',{x:0,y:.7,z:0}),world=await PhysicsWorld.create(flat,null,state);owned.push(world);
    const things=Float32Array.from([1.15,0,2.25,0,.3,5,1,0]);
    world.land.addTile('corner',undefined,solidLand(undefined,undefined,things));
    world.land.update([car]);expect(world.land.stats.active).toBe(1);
    world.land.removeTile('corner');const overlapping=Float32Array.from([1.05,0,2.15,0,.3,5,1,0]);
    world.land.addTile('overlap',undefined,solidLand(undefined,undefined,overlapping));
    world.land.update([car]);expect(world.land.stats.active).toBe(0);
    world.land.update([{...car,z:-3}]);expect(world.land.stats.active).toBe(1);
  });
  it('knows a car beside a wall from one in it', () => {
    const car = { x: 0, z: 0, heading: 0, halfLengthM: 2, halfWidthM: .9 }, wall = (x: number) => ({ at: { x, y: 0, z: 0 }, halfLength: 20, halfWidth: .15, turn: Math.PI / 2 });
    expect(standsIn(car, wall(.5))).toBe(true); expect(standsIn(car, wall(1.2))).toBe(false);
  });
});

it('restores a fallen forest tree by position when forest or close-tree indices change',async()=>{
 const world=await run([30,0,70,8,ASPEN+.3],[10,0,50,8,ASPEN+.3],[],.1);
 const fall={atX:10,atZ:50,dx:1,dz:0,seconds:1,angle:1,rest:1};
 world.land.restoreFalls([['t',0,fall]]);
 expect([...world.land.down.keys()].map(t=>[t.x,t.z])).toEqual([[10,50]]);
 expect(world.land.saveFalls({x:10,z:50})[0]?.[1]).toBe(1);
 expect([...landFalls.values()].map(m=>[...m.keys()])).toEqual([[0]]);
 world.land.removeTile('t');
 const forest=Float32Array.from([30,0,70,8,ASPEN+.3]),close=Float32Array.from([10,0,50,8,ASPEN+.3]);
 world.land.addTile('t',forest,solidLand(forest,close));
 expect([...world.land.down.keys()].map(t=>[t.x,t.z])).toEqual([[10,50]]);
 world.land.standAgain();world.land.restoreFalls([['t',0,{...fall,atX:100,atZ:100}]]);
 expect(world.land.down.size).toBe(0);
 world.land.standAgain();world.land.restoreFalls([['t',0,{dx:1,dz:0,seconds:1,angle:1}]]);
 expect([...world.land.down.keys()].map(t=>[t.x,t.z])).toEqual([[30,70]]);
});

it('immediately restores the active forest tree collider to its saved fall',async()=>{
 const world=await run([10,0,20,8,ASPEN+.3],[],[],.1);
 const collider=()=>{let found:import('@dimforge/rapier3d-compat').Collider|undefined;world.world.forEachCollider(c=>{if(world.land.treeOf(c.handle))found=c;});if(!found)throw new Error('missing promoted trunk');return found;};
 const fall={atX:10,atZ:20,dx:1,dz:0,seconds:2,angle:Math.PI/2,rest:Math.PI/2};
 world.land.restoreFalls([['t',0,fall]]);
 expect(collider().isEnabled()).toBe(true);
 expect(Math.abs(collider().rotation().z)).toBeCloseTo(Math.SQRT1_2,5);
 world.land.standAgain();world.land.restoreFalls([['t',0,{...fall,seconds:.2,angle:.3}]]);
 expect(collider().isEnabled()).toBe(false);
});

it('returns a settled forest trunk collider to its original vertical dimensions on repair',async()=>{
 const world=await run([10,0,20,18,ASPEN+.3],[],[],.1);
 const collider=()=>{let found:import('@dimforge/rapier3d-compat').Collider|undefined;world.world.forEachCollider(c=>{if(world.land.treeOf(c.handle))found=c;});if(!found)throw new Error('missing promoted trunk');return found;};
 const original=collider().halfHeight();
 world.land.restoreFalls([['t',0,{dx:1,dz:0,angle:Math.PI/2,rest:Math.PI/2,seconds:2}]]);
 expect(collider().halfHeight()).not.toBeCloseTo(original);
 world.land.standAgain();
 expect(collider().halfHeight()).toBeCloseTo(original,5);
 const q=collider().rotation();expect(Math.hypot(q.x,q.y,q.z)).toBeCloseTo(0,5);expect(q.w).toBeCloseTo(1,5);
});
