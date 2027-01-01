import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {ParkedCars} from '../src/render/parked-cars';
import {struckCars,type ParkedCar} from '../src/world/parked-cars';
import {createVehicleState,VEHICLES} from '../src/vehicles';
import {THING_STRIDE} from '../src/world/solid-land';

it('does not scan parked car positions in an entirely distant tile, while preserving displaced cars',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),cars=new ParkedCars(scene,root);
 try{
  cars.setDetail(0,400);
  const add=(id:string,count:number,offset:number)=>{
   const things=new Float32Array(count*THING_STRIDE),spots:number[]=[];
   for(let i=0;i<count;i++){things.set([offset+i%20*8,0,20+Math.floor(i/20)*8,2,1,1.5,.3,0],i*THING_STRIDE);spots.push(i,0,3);}
   cars.add(id,spots,things);
  };
  add('near',10,180);add('far',200,3000);
  const tiles=(cars as unknown as {tiles:Map<string,readonly ParkedCar[]|{cars:readonly ParkedCar[]}>}).tiles,raw=tiles.get('far')!,far=(Array.isArray(raw)?raw:(raw as {cars:readonly ParkedCar[]}).cars) as readonly ParkedCar[];
  let reads=0;
  for(const car of far){const x=car.x;Object.defineProperty(car,'x',{get(){reads++;return x;},configurable:true,enumerable:true});}
  const eye={x:0,y:2,z:0};cars.update(eye,10,false);
  expect(cars.drawn).toBe(10);expect(reads).toBe(0);
  const car=far[0]!,pose={x:250,y:.7,z:20,turn:{x:0,y:0,z:0,w:1}};
  struckCars.set(car.id,{car,middleM:.7,pose,track:[{timeS:1,pose}],damage:createVehicleState(VEHICLES[0]!,{x:0,y:0,z:0}).damage,hits:1});
  cars.update(eye,10,false);expect(cars.drawn).toBe(11);expect(reads).toBe(0);
  struckCars.clear();cars.update({x:3100,y:2,z:40},10,false);expect(cars.drawn).toBe(200);expect(reads).toBeGreaterThan(0);
 }finally{struckCars.clear();cars.dispose();scene.dispose();engine.dispose();}
});
