import { RoadSceneSolids } from "../src/app/road-scene-solids";
import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SceneBody } from '../src/app/scene-body';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT, VEHICLES } from '../src/vehicles';
import { displaced, debris, sceneMass, yielding } from '../src/world/scene-impact';
import { solidHalfM, type SceneItem, type SceneModel } from '../src/world/road-scene-layout';
import type { WorldRoute } from '../src/world/route';

const flat = { positions: new Float32Array([-100,0,-100,100,0,-100,-100,0,100,100,0,100]), indices: new Uint32Array([0,2,1,1,2,3]) };
const route = {sample:()=>({y:0}),project:(x:number,z:number)=>({sample:{y:0,heading:0},chainage:z,lateral:x})} as unknown as WorldRoute;
const cars=[...VEHICLES].sort((a,b)=>a.massKg-b.massKg);
const targets:SceneModel[]=[{kind:'arrow-board',points:'left'},{kind:'work-pickup'},{kind:'excavator'}];

it('transfers momentum to the other body and leaves debris until the scene unloads',async()=>{
  for(const car of [cars[0]!,cars.at(-1)!])for(const speed of [50,100,200,350]){
    const left:number[]=[];
    for(const model of targets){
      const state=createVehicleState(car,{x:0,y:car.cogHeightM+.05,z:0});state.speedMps=speed/3.6;
      const world=await PhysicsWorld.create(flat,null,state);
      const item:SceneItem={model,s:10,lateralM:0,turnRad:0,seed:42},[x,y,z]=solidHalfM(model)!;
      const body=new SceneBody(world,route,item,{x:0,y,z:10},{x,y,z},0);
      try {
        let contact=0;
        for(let i=0;i<180;i++){
          if(!body.moving&&body.close(state.position))body.wake();
          world.step(IDLE_INPUT);body.step(true);
          if(displaced.has(item)&&++contact===12)break;
        }
        expect(displaced.get(item)?.z).toBeGreaterThan(0);
        expect(debris.get(route)?.size).toBe(1);
        left.push(state.speedMps);
        if(process.env.IMPACT_REPORT)appendFileSync(process.env.IMPACT_REPORT,[car.id,car.massKg,speed,model.kind,(state.speedMps*3.6).toFixed(1),state.damage.structure.toFixed(3),displaced.get(item)!.z.toFixed(2)].join(',')+'\n');
      } finally {body.dispose();world.dispose();}
      expect(debris.get(route)?.size).toBe(0);
    }
    expect(left[0]).toBeGreaterThan(left[1]!);
    expect(left[1]).toBeGreaterThan(left[2]!);
  }
},60000);

it('lets a physical cone tumble away without treating it as a barricade',async()=>{
 const car=cars[0]!,state=createVehicleState(car,{x:0,y:car.cogHeightM+.05,z:0});
 state.speedMps=35;
 const world=await PhysicsWorld.create(flat,null,state);
 const item:SceneItem={model:{kind:'cone'},s:10,lateralM:0,turnRad:0,seed:53};
 const [x,y,z]=yielding.cone!;
 const prop=new SceneBody(world,route,item,{x:0,y,z:10},{x,y,z},0);
 let lift=0;
 try{
  for(let i=0;i<420;i++){
   if(prop.close(state.position))prop.wake();
   world.step(IDLE_INPUT);prop.step(true);
   lift=Math.max(lift,displaced.get(item)?.y??0);
  }
  expect(lift).toBeGreaterThan(.1);
  // It lies: its own upright points along the road.
  expect(Math.abs(displaced.get(item)!.turn[4]!)).toBeLessThan(.35);
  expect(state.speedMps).toBeGreaterThan(25);
  expect(debris.get(route)?.has(item)).toBeFalsy();
 }finally{prop.dispose();world.dispose();}
});

it('keeps a truck resting on a bank from being pushed along the road by ground overlap',async()=>{
 const car=cars[0]!,state=createVehicleState(car,{x:0,y:car.cogHeightM+.05,z:0});
 const world=await PhysicsWorld.create(flat,null,state);
 const item:SceneItem={model:{kind:'crashed-truck',paint:0},s:10,lateralM:0,turnRad:0,seed:5};
 const body=new SceneBody(world,route,item,{x:0,y:1,z:10},{x:1,y:1,z:4},0);
 try{
   body.wake();
   world.addSurface({...flat,positions:new Float32Array([-4,-.4,5,4,-.4,5,-4,.4,15,4,.4,15])},{x:0,y:0,z:0});
   world.world.forEachRigidBody(b=>b.wakeUp());
   for(let i=0;i<60;i++){world.step(IDLE_INPUT);body.step(true);}
   world.world.forEachRigidBody(b=>{if(b!==world.body)expect(b.translation().z).toBeCloseTo(10,3);});
   expect(displaced.has(item)).toBe(false);
 }finally{body.dispose();world.dispose();}
});

it('transfers a 430 km/h impulse along a chain outside the car activation radius',async()=>{
 const state=createVehicleState(cars[0]!,{x:0,y:1,z:-40});
 const world=await PhysicsWorld.create(flat,null,state);
 const solids=new RoadSceneSolids(world,route);
 const items:SceneItem[]=[0,8,13].map(s=>({model:{kind:'barrier'},s,lateralM:0,turnRad:0,seed:s}));
 const bodies=items.map(item=>new SceneBody(world,route,item,{x:0,y:.5,z:item.s},{x:.5,y:.5,z:.22},0));
 // Reverse layout order so secondary contacts cannot depend on insertion order.
 solids['added'].set('chain',{colliders:[...bodies].reverse(),fromM:0,toM:20});
 try{
  bodies[0]!.wake();
  world.world.forEachRigidBody(body=>{if(body!==world.body)body.setLinvel({x:0,y:0,z:430/3.6},true);});
  const cars=new Map();
  for(let i=0;i<110;i++){solids.simulate(cars);world.step(IDLE_INPUT);}
  expect(displaced.get(items[2]!)?.z).toBeGreaterThan(1);
  expect(bodies[0]!.at.z).toBeLessThan(bodies[1]!.at.z);
  expect(bodies[1]!.at.z).toBeLessThan(bodies[2]!.at.z);
  expect(debris.get(route)?.size).toBe(3);
  expect(world.impactCount).toBe(0);
 }finally{solids.clear();world.dispose();}
});

it('does not separate overlapping parked scene boxes until a strike',async()=>{
 const world=await PhysicsWorld.create(flat,null,createVehicleState(cars[0]!,{x:0,y:1,z:-10}));
 const bodies=[0,.25].map(s=>new SceneBody(world,route,{model:{kind:'barrier'},s,lateralM:0,turnRad:0,seed:s},{x:0,y:.5,z:s},{x:.5,y:.5,z:.5},0));
 try{
  for(const body of bodies)body.wake();
  world.world.forEachRigidBody(body=>body.wakeUp());
  for(let i=0;i<30;i++){world.step(IDLE_INPUT);for(const body of bodies)body.step(true);}
  expect(bodies.map(b=>b.at.z)).toEqual([0,.25]);
  world.world.forEachRigidBody(b=>{if(b!==world.body)expect([0,.25]).toContain(b.translation().z);});
 }finally{for(const body of bodies)body.dispose();world.dispose();}
});

it.skipIf(!process.env.HIT_TABLE)('measures matched prop and tree impacts at four speeds',async()=>{
 const rows=process.env.HIT_TABLE!;
 appendFileSync(rows,'vehicle,kg,in_kmh,target,out_kmh,structure_damage,outcome,forward_displacement_m\n');
 for(const car of [cars[0]!,cars.at(-1)!])for(const speed of [50,100,200,350]){
  const props:SceneModel[]=[{kind:'cone'},targets[0]!,{kind:'car',body:'sedan',hit:'roof',paint:0,crush:0},targets[2]!];
  for(const target of [...props,.06,.18,.36]){
   const state=createVehicleState(car,{x:0,y:car.cogHeightM+.05,z:0});state.speedMps=speed/3.6;
   const world=await PhysicsWorld.create(flat,null,state);
   let body:SceneBody|undefined,item:SceneItem|undefined;
   try{
    if(typeof target==='number'){
     world.trees.addTile('row',[{x:0,y:0,z:10,radiusM:target,heightM:6,fullHeightM:target===.06?6:target===.18?12:22,speciesIndex:0}]);
    }else{
     item={model:target,s:10,lateralM:0,turnRad:0,seed:42};
     const [x,y,z]=(solidHalfM(target)??yielding[target.kind])!;
     body=new SceneBody(world,route,item,{x:0,y,z:10},{x,y,z},0);
    }
    let contact=0;
    for(let i=0;i<180;i++){
     if(body&&!body.moving&&body.close(state.position))body.wake();
     world.step(IDLE_INPUT);body?.step(true);
     if((contact||world.impactCount||item&&displaced.has(item))&&++contact===12)break;
    }
    expect(contact).toBe(12);
    const shift=item?displaced.get(item):null;
    appendFileSync(rows,[car.id,car.massKg,speed,typeof target==='number'?'tree r='+target:target.kind,(state.speedMps*3.6).toFixed(1),state.damage.structure.toFixed(4),item?shift?'moved':'held':world.trees.down.size?'fell':'stood',shift?.z.toFixed(3)].join(',')+'\n');
   }finally{body?.dispose();world.dispose();}
  }
 }
},60000);

it.each([['light',cars[0]!],['heavy',cars.at(-1)!]] as const)('a %s car loses the speed its weight and the thing it hits call for, whatever the speed',async(_,car)=>{
 const things:SceneModel[]=[targets[0]!,{kind:'car',body:'sedan',hit:'roof',paint:0,crush:0},targets[1]!,targets[2]!];
 for(const model of things){
  let harmed=0;
  for(const kmh of [100,200,300,350,390,400,420]){
   const state=createVehicleState(car,{x:0,y:car.cogHeightM+.05,z:0});state.speedMps=kmh/3.6;
   const world=await PhysicsWorld.create(flat,null,state),[x,y,z]=solidHalfM(model)!,item:SceneItem={model,s:10,lateralM:0,turnRad:0,seed:42},body=new SceneBody(world,route,item,{x:0,y,z:10},{x,y,z},0);
   try{
    let after=0;for(let i=0;i<60;i++){if(!body.moving&&body.close(state.position))body.wake();world.step(IDLE_INPUT);body.step(true);if(world.impactCount&&++after===12)break;}
    const what=`${model.kind} at ${kmh} km/h`,shared=kmh*car.massKg/(car.massKg+sceneMass(model));
    expect(after,what).toBe(12);
    // Between a dead stop against what it moves and passing it a little of the bounce. Once a car hit a tick late was pressed into the road and stood still, nearly unharmed.
    expect(state.speedMps*3.6,what).toBeGreaterThan(shared*.8-kmh*.06-6);expect(state.speedMps*3.6,what).toBeLessThan(shared+kmh*.06);
    expect(state.position.y,what).toBeGreaterThan(car.cogHeightM-.2);
    expect(state.damage.structure,what).toBeGreaterThanOrEqual(harmed-.001);harmed=state.damage.structure;
   }finally{body.dispose();world.dispose();}
  }
  expect(harmed,model.kind).toBeGreaterThan(.2);
 }
});
