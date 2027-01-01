import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {LandThingsMaterial} from '../src/render/land-things';
import {LandTrains} from '../src/render/land-trains';
import {RAIL_LINES} from '../src/world/generated/land-cells';
import {lineSpeed,trainOf,TRAIN_SPACING_M,parkedCars} from '../src/world/rolling-stock';
import {landHash} from '../src/world/land-map';

it('does not scan lines and sidings wholly outside drawing range',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),root=new TransformNode('root',scene),material=new LandThingsMaterial(scene),trains=new LandTrains(material,root);
 try{
  const ids=Object.entries(RAIL_LINES).map(([id,length])=>[Number(id),length] as const).filter(([line,length])=>length>100000&&lineSpeed(line)>0);
  const line=ids[0]![0],front=1001+trainOf(line,0).behind[0]!,time=(front-landHash(line,17,315)*TRAIN_SPACING_M)/lineSpeed(line);
  const near={main:true,line,points:Float32Array.of(990,0,0,1100,0,0),along:Float32Array.of(990,1100)};
  trains.add([near],{x:0,y:0,z:0});
  const far=Object.entries(RAIL_LINES).filter(([id,length])=>Number(id)!==line&&length>2000).slice(0,8).map(([id])=>({...near,line:Number(id)}));
  expect(far.length).toBeGreaterThan(2);
  trains.add(far,{x:10000,y:0,z:0});
  let sidingX=10000;while(!parkedCars(Math.round(sidingX/40)*31,400).length)sidingX+=40;
  trains.add([{main:false,line:-1,points:Float32Array.of(sidingX,0,0,sidingX+400,0,0),along:Float32Array.of(0,400)}],{x:0,y:0,z:0});
  const internal=trains as unknown as {lines:Map<number,{low:number}[]>;parked:Map<{low:number},unknown>};
  const distant=[...far.flatMap(({line})=>internal.lines.get(line)!),...internal.parked.keys()];
  expect(internal.parked.size).toBe(1);
  let reads=0;for(const track of distant){const low=track.low;Object.defineProperty(track,'low',{get(){reads++;return low;}});}
  for(let i=0;i<60;i++)trains.update(time+i/60,{x:1001,z:0});
  expect(trains.drawn).toBeGreaterThan(0);
  expect(trains.nearestMovingM).toBeLessThan(20);
  expect(reads).toBe(0);
  trains.update(time,{x:sidingX+200,z:0});
  expect(trains.drawn).toBeGreaterThan(0);expect(reads).toBeGreaterThan(0);
 }finally{trains.dispose();material.dispose();scene.dispose();engine.dispose();}
});
