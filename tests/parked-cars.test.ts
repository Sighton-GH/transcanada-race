import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PhysicsWorld } from '../src/app/physics-world';
import type { SceneBody } from '../src/app/scene-body';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import { roadModels } from '../src/render/road-models';
import { standingShape, type ActorVisual } from '../src/render/actor-visual';
import { hullShape, ParkedCars, withShade } from '../src/render/parked-cars';
import { createVehicleState, getVehicleDefinition, IDLE_INPUT, VEHICLES } from '../src/vehicles';
import { ThingBuilder } from '../src/world/land-things';
import { THING_STRIDE } from '../src/world/solid-land';
import { LAND } from '../src/world/land-classes';
import { VERGE_M } from '../src/world/land-map';
import { moveStruck, parkCars, parkedCars, PARKED_KINDS, PARKED_PAINTS, PARKED_STRIDE, struckAt, struckCars, type LotInput, type ParkedCar, type StruckCar } from '../src/world/parked-cars';
import type { WorldRoute } from '../src/world/route';

const flat = { positions: new Float32Array([-300, 0, -300, 300, 0, -300, -300, 0, 300, 300, 0, 300]), indices: new Uint32Array([0, 2, 1, 1, 2, 3]) };
const route = { sample: () => ({ y: 0 }), project: (x: number, z: number) => ({ sample: { y: 0, heading: 0 }, chainage: z, lateral: x }) } as unknown as WorldRoute;
const standing = (kind: number, x: number, z: number, heading: number, solid = 0): ParkedCar => ({ id: `t:${solid}`, solid, kind, paint: 3, x, y: 0, z, heading });
afterEach(() => struckCars.clear());

/** A lot of `long` by `wide` metres, turned by `bearing`, `off` metres from the middle of a road along z. */
function lot(bearing: number, off = 80, long = 70, wide = 40, height: (x: number, z: number) => number | undefined = () => 0) {
  const c = Math.cos(bearing), s = Math.sin(bearing), place = (u: number, v: number) => [off + u * c - v * s, 200 + u * s + v * c] as const, ring = [place(-long / 2, -wide / 2), place(long / 2, -wide / 2), place(long / 2, wide / 2), place(-long / 2, wide / 2)];
  const edges = Float64Array.from(ring.flatMap((p, i) => [...p, ...ring[(i + 1) % 4]!])), inside = (x: number, z: number) => { const u = (x - off) * c + (z - 200) * s, v = (z - 200) * c - (x - off) * s; return Math.abs(u) <= long / 2 && Math.abs(v) <= wide / 2; };
  const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]), area = { kind: LAND.parking, crop: '', bearing, seed: 1, hectares: 1, edges, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const input = { cells: [{ x: 0, z: 0, areas: [area] }], use: { at: (x: number, z: number) => inside(x, z) ? LAND.parking : LAND.lawn }, anchor: { x: 0, z: 0 }, bounds: { x0: 0, x1: 512, z0: 0, z1: 512 }, beyondVerge: (x: number) => x - 12, offMiddle: (x: number) => Math.abs(x), taken: () => false, built: () => false, clearing: () => true } as unknown as LotInput;
  const out = new ThingBuilder(), cars = parkCars(input, out, height); return { cars, things: { parts: out.finish(), solids: out.standing }, inside };
}

describe('parked cars', () => {
  it('stand for real models, by their own measures', () => {
    for (const kind of PARKED_KINDS) {
      const def = getVehicleDefinition(kind.def), model = roadModels(def)[kind.model]!;
      expect(model, `${kind.def} ${kind.model}`).toBeDefined();
      expect([kind.longM, kind.wideM, kind.highM, kind.cogM]).toEqual([def.lengthM, def.widthM, kind.highM, def.cogHeightM].map(v => expect.closeTo(v, 1)));
      expect(kind.massKg).toBeGreaterThan(300);
    }
  });
  it.each([0, .4, 1.1, 2.6])('fill a lot that lies at %s rad, in rows along it, inside its edge and apart from each other', bearing => {
    const { cars, things, inside } = lot(bearing), list = parkedCars('t', cars, things.solids); expect(cars.length % PARKED_STRIDE).toBe(0); expect(list.length).toBeGreaterThan(12);
    for (const car of list) {
      const { longM, wideM } = PARKED_KINDS[car.kind]!, s = Math.sin(car.heading), c = Math.cos(car.heading), off = ((Math.PI / 2 - car.heading - bearing) / (Math.PI / 2) % 2 + 2) % 2;
      expect(Math.abs(off - 1), 'across the row').toBeLessThan(.05);
      for (const [a, b] of [[-1, -1], [-1, 1], [1, 1], [1, -1]] as const) expect(inside(car.x + a * wideM / 2 * c + b * longM / 2 * s, car.z - a * wideM / 2 * s + b * longM / 2 * c)).toBe(true);
      for (const other of list) if (other !== car) expect(Math.hypot(other.x - car.x, other.z - car.z)).toBeGreaterThan(2.2);
    }
  });
  it('keep out of the verge of the highway, where the ground shows no lot', () => {
    const { cars, things } = lot(0, 45); const list = parkedCars('t', cars, things.solids); expect(list.length).toBeGreaterThan(4);
    for (const car of list) expect(car.x - PARKED_KINDS[car.kind]!.wideM / 2).toBeGreaterThan(VERGE_M);
    for (const part of things.parts) for (let i = 0; i < part.positions.length; i += 3) expect(part.positions[i]!).toBeGreaterThan(VERGE_M);
  });
  it('leave out bays on broken ground, and are the same whenever they are asked for', () => {
    expect(lot(.3, 80, 70, 40, x => Math.floor(x / 3) % 2).cars).toHaveLength(0);
    expect(lot(.3).cars).toEqual(lot(.3).cars);
  });

  it('weigh what they weigh: one that is run into slides off, is dented on that side and slows the car', async () => {
    for (const kind of [0, 4, 13]) for (const kmh of [30, 90]) {
      const def = VEHICLES[0]!, state = createVehicleState(def, { x: 0, y: def.cogHeightM + .05, z: 0 }); state.speedMps = kmh / 3.6;
      const world = await PhysicsWorld.create(flat, null, state), car = standing(kind, .3, 12, Math.PI / 2);
      try {
        world.parked.addTile('t', [car], route);
        for (let i = 0; i < 240; i++) { world.parked.nowS = i / 60; world.step(IDLE_INPUT); }
        const entry = struckCars.get(car.id)!; expect(entry, `${kind} at ${kmh}`).toBeDefined(); const { longM, wideM, massKg } = PARKED_KINDS[kind]!;
        expect(entry.pose.z - car.z).toBeGreaterThan(kmh > 50 ? 2 : .2); expect(entry.pose.y).toBeGreaterThan(-.1);
        expect(state.speedMps * 3.6).toBeLessThan(kmh * (massKg > 1000 ? .85 : .97)); expect(state.speedMps).toBeGreaterThan(-.5);
        // Never one in the other, past what the player's own nose has folded in.
        const { x, y, z, w } = entry.pose.turn, along = Math.abs(2 * (x * z + y * w)), apart = Math.abs(entry.pose.z - state.position.z), half = (wideM + (longM - wideM) * (1 - along)) / 2; expect(apart + .35).toBeGreaterThan(def.lengthM / 2 - (state.collapse?.front ?? 0) + Math.min(half, wideM / 2));
        if (kmh > 50) { expect(entry.hits).toBeGreaterThan(0); const { dents, body } = entry.damage; expect(dents).toHaveLength(46); expect(dents!.every(v => v >= 0 && v <= 1) && dents!.some(v => v > .05)).toBe(true); expect(body).toBeGreaterThan(.02); expect(body).toBeLessThanOrEqual(1); }
        // It stays there when its road is taken away and comes back, and stands in its bay again on another drive.
        const lay = { ...entry.pose }; world.parked.removeTile('t'); world.parked.addTile('t', [car], route); world.step(IDLE_INPUT); expect(Math.abs(struckCars.get(car.id)!.pose.z - lay.z), "one step on").toBeLessThan(.4);
        world.parked.standAgain(); expect(struckCars.size).toBe(0);
      } finally { world.dispose(); }
    }
  }, 60000);
  it('restores collision at a struck car’s displaced location even outside its original tile’s activation radius',async()=>{
    const def=VEHICLES[0]!,state=createVehicleState(def,{x:0,y:def.cogHeightM+.05,z:0});state.speedMps=90/3.6;
    const world=await PhysicsWorld.create(flat,null,state),car=standing(4,.3,12,Math.PI/2);
    try{
      world.parked.addTile('t',[car],route);
      for(let i=0;i<180;i++){world.parked.nowS=i/120;world.step(IDLE_INPUT);}
      const active=(world.parked as unknown as {active:Map<string,{body:SceneBody}>}).active;
      const one=active.get(car.id)!;expect(struckCars.has(car.id)).toBe(true);expect(one).toBeDefined();
      one.body.wake();const body=(one.body as unknown as {body:RigidBody}).body;
      // A real struck body can be pushed across a streaming seam. Place it far enough away to
      // exercise the activation criterion without a long high-speed collision simulation.
      body.setTranslation({x:100,y:1,z:15},true);body.setLinvel({x:1,y:0,z:0},true);
      world.parked.simulate();expect(struckCars.get(car.id)!.pose.x).toBeCloseTo(100,0);
      world.parked.removeTile('t');
      world.setVehicle(createVehicleState(def,{x:90,y:def.cogHeightM+.05,z:15}));
      // The new loaded tile has no stationary cars; the original tile is still absent.
      world.parked.addTile('next',[],route);world.parked.simulate();
      expect(active.has(car.id)).toBe(true);expect(active.get(car.id)!.body.at.x).toBeCloseTo(100,0);
    }finally{world.dispose();}
  });
  it('cost nothing far away, and only the near ones are solid', async () => {
    const def = VEHICLES[0]!, state = createVehicleState(def, { x: 0, y: def.cogHeightM + .05, z: 0 }), world = await PhysicsWorld.create(flat, null, state);
    try { world.parked.addTile('t', Array.from({ length: 200 }, (_, i) => standing(0, 20 + i % 10 * 6, Math.floor(i / 10) * 12, 0, i)), route); world.step(IDLE_INPUT); expect(world.parked.count).toBeGreaterThan(5); expect(world.parked.count).toBeLessThan(60); expect(struckCars.size).toBe(0); }
    finally { world.dispose(); }
  });
  it('are shown in a replay where they were at that moment', () => {
    const entry = { car: standing(0, 0, 0, 0), middleM: .7, pose: { x: 0, y: 0, z: 0, turn: { x: 0, y: 0, z: 0, w: 1 } }, track: [], damage: createVehicleState(VEHICLES[0]!, { x: 0, y: 0, z: 0 }).damage, hits: 1 } as StruckCar;
    for (let i = 0; i <= 40; i++) moveStruck(entry, { x: i / 10, y: 0, z: 0, turn: { x: 0, y: 0, z: 0, w: 1 } }, 10 + i / 20);
    expect(struckAt(entry, 9)).toBeNull(); expect(struckAt(entry, 11)!.x).toBeCloseTo(2, 0); expect(struckAt(entry, 99)!.x).toBe(4);
  });

  it('keeps long struck-car movements in bounded replay history without jumping to a future pose',()=>{
    const position=(x:number)=>({x,y:0,z:0,turn:{x:0,y:0,z:0,w:1}});
    const entry={car:standing(0,0,0,0),middleM:.7,pose:position(0),track:[],damage:createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage,hits:1} as StruckCar;
    for(let i=0;i<=800;i++)moveStruck(entry,position(i/10),10+i/10);
    expect(entry.track.length).toBeLessThanOrEqual(400);
    expect(struckAt(entry,9)).toBeNull();expect(struckAt(entry,50)!.x).toBeCloseTo(40,0);
    expect(struckAt(entry,85)!.x).toBeCloseTo(75,0);expect(struckAt(entry,99)!.x).toBe(80);
    // A later pose between sample times is not available to an earlier replay frame.
    moveStruck(entry,position(80.5),90.01);expect(struckAt(entry,90)!.x).toBe(80);expect(struckAt(entry,90.01)!.x).toBe(80.5);
    // A corrected earlier time starts a new track, not a blank period.
    moveStruck(entry,position(3),12);expect(struckAt(entry,11)).toBeNull();expect(struckAt(entry,12)!.x).toBe(3);
  });
  it('keeps the nearest damage models even after many other parked cars were struck',()=>{
    const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene);
    try{
      const cars=new ParkedCars(scene,root);cars.setDetail(3,400);
      const things=new Float32Array(12*THING_STRIDE),parked:number[]=[];
      for(let i=0;i<12;i++){
        const x=i===0?2:i===11?500:20+i*8;
        things.set([x,0,0,2,1,1.5,.3,0],i*THING_STRIDE);parked.push(i,0,3);
      }
      cars.add('t',parked,things);
      for(const car of parkedCars('t',parked,things)){
        const pose={x:car.x,y:.7,z:car.z,turn:{x:0,y:0,z:0,w:1}};
        struckCars.set(car.id,{car,middleM:.7,pose,track:[{timeS:1,pose}],damage:createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage,hits:1});
      }
      const rendered=()=>[...(cars as unknown as {struck:Map<string,unknown>}).struck.keys()];
      cars.update({x:0,y:2,z:0},2,false);
      expect(rendered()).toHaveLength(10);expect(rendered()).toContain('t:0');expect(rendered()).not.toContain('t:10');expect(rendered()).not.toContain('t:11');
      cars.update({x:110,y:2,z:0},2,false);
      expect(rendered()).toHaveLength(10);expect(rendered()).not.toContain('t:0');expect(rendered()).toContain('t:10');
      cars.dispose();
    }finally{scene.dispose();engine.dispose();}
  });
  it('keeps a displaced struck car visible outside its original loaded tile',()=>{
    const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene);
    try{
      const cars=new ParkedCars(scene,root);cars.setDetail(3,400);
      const car=standing(0,1000,0,0),pose={x:200,y:.7,z:0,turn:{x:0,y:0,z:0,w:1}};
      struckCars.set(car.id,{car,middleM:.7,pose,track:[{timeS:1,pose}],damage:createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage,hits:1});
      const copies=()=>scene.meshes.reduce((n,m)=>n+(m.name.startsWith('parked-')&&m.isEnabled()?(m as unknown as {thinInstanceCount:number}).thinInstanceCount:0),0);
      const detailed=()=>(cars as unknown as {struck:Map<string,unknown>}).struck.size;
      // The original parking tile has already left the streamed world.
      cars.update({x:0,y:2,z:0},2,false);expect(copies()).toBe(1);expect(detailed()).toBe(0);
      cars.update({x:150,y:2,z:0},2,false);expect(copies()).toBe(0);expect(detailed()).toBe(1);
      cars.update({x:0,y:2,z:0},2,false);expect(copies()).toBe(1);expect(detailed()).toBe(0);
      // Replay before the impact must not show that future displaced car.
      cars.update({x:0,y:2,z:0},0,false);expect(copies()).toBe(0);expect(detailed()).toBe(0);
      cars.dispose();
    }finally{scene.dispose();engine.dispose();}
  });
  it('does not re-upload visible parked cars for offscreen replay motion, but still tracks entry and exit',()=>{
    const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene);
    try{
      const cars=new ParkedCars(scene,root);cars.setDetail(3,400);
      cars.add('t',[0,0,3],Float32Array.of(180,0,20,2,1,1.5,.3,0));
      const car=standing(0,1000,0,0,99),pose=(x:number)=>({x,y:.7,z:0,turn:{x:0,y:0,z:0,w:1}}),last=pose(1000);
      struckCars.set(car.id,{car,middleM:.7,pose:last,track:[{timeS:1,pose:pose(1100)},{timeS:2,pose:pose(1200)},{timeS:3,pose:pose(200)},{timeS:4,pose:last}],damage:createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage,hits:1});
      const eye={x:0,y:2,z:0};cars.update(eye,1,false);
      expect(cars.drawn).toBe(1);
      const mesh=scene.meshes.find(m=>m.name.startsWith('parked-hull')&&m.isEnabled()) as Mesh;
      const uploads=vi.spyOn(mesh,'thinInstanceBufferUpdated');
      for(let i=1;i<=60;i++)cars.update(eye,1+i/40,false);
      expect(uploads).toHaveBeenCalledTimes(0);
      expect(cars.drawn).toBe(1);
      cars.update(eye,3,false);expect(cars.drawn).toBe(2);
      cars.update(eye,4,false);expect(cars.drawn).toBe(1);
      uploads.mockClear();cars.update(eye,4.1,false);expect(uploads).toHaveBeenCalledTimes(0);
      cars.update(eye,3.2,false);expect(cars.drawn).toBe(2);
      cars.update(eye,8,false);expect(cars.drawn).toBe(1);
      cars.dispose();
    }finally{scene.dispose();engine.dispose();}
  });
  it('rebuilds an already damaged parked car when the graphics detail drops',()=>{
    const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene);
    try{
      const cars=new ParkedCars(scene,root),car=standing(0,20,10,0),pose={x:20,y:.7,z:10,turn:{x:0,y:0,z:0,w:1}},damage=createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage;
      damage.body=.4;struckCars.set(car.id,{car,middleM:.7,pose,track:[{timeS:1,pose}],damage,hits:1});
      const eye={x:0,y:2,z:0},own=()=>(cars as unknown as {struck:Map<string,{visual:ActorVisual;hits:number}>}).struck.get(car.id)!;
      const vertices=(visual:ActorVisual)=>visual.meshes.reduce((n,m)=>n+m.getTotalVertices(),0);
      cars.setDetail(5,400);cars.update(eye,2,false);
      const high=own().visual,highCount=vertices(high);
      cars.setDetail(1,400);cars.update(eye,2,false);
      const low=own();
      expect(high.root.isDisposed()).toBe(true);
      expect(low.visual).not.toBe(high);
      expect(vertices(low.visual)).toBeLessThan(highCount);
      expect(low.hits).toBe(1);
      expect(low.visual.root.position.x).toBeCloseTo(pose.x);
      cars.dispose();
    }finally{scene.dispose();engine.dispose();}
  });
  it('counts nearby parked cars downgraded to hulls only once',()=>{
    const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene);
    try{
      const cars=new ParkedCars(scene,root);cars.setDetail(3,400);
      const things=new Float32Array(40*THING_STRIDE),parked:number[]=[];
      for(let i=0;i<40;i++){things.set([i%8*5,0,10+Math.floor(i/8)*7,2,1,1.5,.3,0],i*THING_STRIDE);parked.push(i,0,3);}
      cars.add('t',parked,things);cars.update({x:0,y:2,z:0},0,false);
      const copies=scene.meshes.reduce((n,m)=>n+(m.name.startsWith('parked-')&&m.isEnabled()?(m as unknown as {thinInstanceCount:number}).thinInstanceCount:0),0);
      expect(scene.meshes.some(m=>m.name.startsWith('parked-hull')&&m.isEnabled())).toBe(true);
      expect(copies).toBe(40);expect(cars.drawn).toBe(copies);
      cars.dispose();
    }finally{scene.dispose();engine.dispose();}
  });
  it('are drawn as the traffic, light far off, and each just once', () => {
    const engine = new NullEngine(), scene = new Scene(engine), root = new TransformNode('root', scene);
    try {
      PARKED_KINDS.forEach((kind, i) => {
        const plain = standingShape(scene, getVehicleDefinition(kind.def), 3, kind.model, false), low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]; plain.positions.forEach((v, k) => { low[k % 3] = Math.min(low[k % 3]!, v); high[k % 3] = Math.max(high[k % 3]!, v); });
        // On its wheels: the lowest point is the ground under the middle.
        expect(low[1]! + kind.cogM, `foot of ${i}`).toBeCloseTo(0, 0); expect(high[2]! - low[2]!).toBeGreaterThan(kind.longM * .8); expect(high[2]! - low[2]!).toBeLessThan(kind.longM * 1.2);
        if (roadModels(getVehicleDefinition(kind.def))[kind.model]!.kind !== 'car') return;
        const hull = hullShape(i); expect(hull.indices.length / 3).toBeLessThan(170); expect(plain.indices.length / 3).toBeLessThan(3200);
        // Seen from outside: a triangle that runs the other way shows the inside of the far side.
        for (const shape of [hull, withShade(plain, i)]) { let wrong = 0; const { positions: p, normals: n, indices } = shape, at = (k: number, a: number) => p[indices[k]! * 3 + a]!; for (let k = 0; k < indices.length; k += 3) { const u = [0, 1, 2].map(a => at(k + 1, a) - at(k, a)), v = [0, 1, 2].map(a => at(k + 2, a) - at(k, a)), m = indices[k]! * 3, out = -((u[1]! * v[2]! - u[2]! * v[1]!) * n[m]! + (u[2]! * v[0]! - u[0]! * v[2]!) * n[m + 1]! + (u[0]! * v[1]! - u[1]! * v[0]!) * n[m + 2]!); if (out < -1e-7) wrong++; } expect(wrong / indices.length * 3, `inside out, ${i}`).toBeLessThan(.02); }
        for (let k = 0; k < hull.normals.length; k += 3) expect(Math.hypot(hull.normals[k]!, hull.normals[k + 1]!, hull.normals[k + 2]!)).toBeCloseTo(1, 3);
      });
      const cars = new ParkedCars(scene, root); cars.setDetail(3, 400);
      const things = new Float32Array(60 * THING_STRIDE), parked: number[] = []; for (let i = 0; i < 60; i++) { things.set([i * 8, 0, 40, 2, 1, 1.5, .3, 0], i * THING_STRIDE); parked.push(i, i % 9, i % PARKED_PAINTS.length); }
      const gone = cars.add('t', parked, things); cars.update({ x: 0, y: 2, z: 0 }, 0, false);
      const count = () => scene.meshes.reduce((n, mesh) => n + (mesh.name.startsWith('parked-') && mesh.isEnabled() ? (mesh as unknown as { thinInstanceCount: number }).thinInstanceCount : 0), 0);
      expect(cars.drawn).toBe(count()); expect(count()).toBeGreaterThan(40); expect(count()).toBeLessThan(60);
      // One that was hit is a whole car of its own, and no longer one of the copies.
      const [car] = parkedCars('t', parked, things), before = count(); struckCars.set(car!.id, { car: car!, middleM: .7, pose: { x: 2, y: .7, z: 41, turn: { x: 0, y: 0, z: 0, w: 1 } }, track: [{ timeS: 1, pose: { x: 2, y: .7, z: 41, turn: { x: 0, y: 0, z: 0, w: 1 } } }], damage: createVehicleState(VEHICLES[0]!, { x: 0, y: 0, z: 0 }).damage, hits: 1 });
      cars.update({ x: 0, y: 2, z: 0 }, 2, false); expect(count()).toBe(before - 1);
      struckCars.clear(); cars.update({ x: 0, y: 2, z: 0 }, 2, false); cars.update({ x: 0, y: 2, z: 0 }, 2, false); expect(count()).toBe(before);
      gone(); cars.update({ x: 0, y: 2, z: 0 }, 0, false); expect(count()).toBe(0); cars.dispose();
    } finally { scene.dispose(); engine.dispose(); }
  }, 60000);
});
