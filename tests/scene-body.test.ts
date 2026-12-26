import { appendFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SceneBody } from '../src/app/scene-body';
import { PhysicsWorld } from '../src/app/physics-world';
import { createVehicleState, IDLE_INPUT, VEHICLES } from '../src/vehicles';
import { displaced, debris, yielding } from '../src/world/scene-impact';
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
  for(let i=0;i<150;i++){
   if(prop.close(state.position))prop.wake();
   world.step(IDLE_INPUT);prop.step(true);
   lift=Math.max(lift,displaced.get(item)?.lift??0);
  }
  expect(lift).toBeGreaterThan(.1);
  expect(displaced.get(item)?.tip).toBeCloseTo(Math.PI/2);
  expect(state.speedMps).toBeGreaterThan(30);
  expect(debris.get(route)?.has(item)).toBeFalsy();
 }finally{prop.dispose();world.dispose();}
});
