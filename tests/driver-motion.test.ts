import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {createVehicleState,getVehicleDefinition,VEHICLES} from '../src/vehicles';
import {createActorVisual} from '../src/render/actor-visual';
import {carDesign} from '../src/render/car-design';
import {carShape} from '../src/render/car-body';
import {CarKit} from '../src/render/car-kit';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {buildDriver} from '../src/render/car-cabin';
import {bindDriver,driverNodes} from '../src/render/driver-motion';

it.each(['atlas-v16','police-sedan','traffic-van','traffic-truck'])('poses the %s driver in the batched model at full lock and at rest',id=>{
 const engine=new NullEngine(),scene=new Scene(engine),def=getVehicleDefinition(id);
 const actor=createActorVisual(scene,def,5),state=createVehicleState(def);
 const named=(name:string)=>actor.root.getChildTransformNodes().filter(n=>n.name===name);
 const neck=named('head-restraint')[0]!,arms=named('forearm'),hands=named('grip');
 const wheel=named(id==='atlas-v16'?'rival-rim':'road-rim')[0]!;
 expect(hands.length).toBe(2);
 const rest=hands.map(n=>n.position.clone());
 state.accelerationMps2=-9;
 for(const angle of [-.55,-.06,0,.06,.55]){
  state.steeringAngleRad=angle;actor.update(state,true);
  const inverse=wheel.computeWorldMatrix(true).clone().invert();
  expect(neck.rotation.x).toBeGreaterThan(0);
  for(const [i,hand] of hands.entries()){
   const contact=Vector3.TransformCoordinates(hand.position,inverse);
   expect(Math.abs(contact.z)).toBeLessThan(.001);
   const ratio=id==='atlas-v16'?Math.hypot(contact.x/.172,contact.y/.16):Math.hypot(contact.x/.185,contact.y/.184);
   if(id==='atlas-v16'&&Math.abs(contact.y+.128)<.001)expect(Math.abs(contact.x)).toBeLessThan(.104);
   else expect(ratio).toBeCloseTo(1,4);
   const wrist=Vector3.TransformCoordinates(new Vector3(0,0,.33),arms[i]!.computeWorldMatrix(true));
   expect(Vector3.Distance(wrist,hand.position)).toBeLessThan(.001);
  }
 }
 actor.update(state,true,true);
 expect(neck.rotation.length()).toBe(0);
 hands.forEach((node,i)=>expect(node.position.equalsWithEpsilon(rest[i]!)).toBe(true));
 actor.dispose();engine.dispose();
});

it.each(VEHICLES.map(d=>d.id))('%s helmet stays under the local roof at rest, braking and turning',id=>{
 const def=getVehicleDefinition(id),design=carDesign(def),shape=carShape(def,design);
 const engine=new NullEngine(),scene=new Scene(engine),kit=new CarKit(scene,new TransformNode(id,scene),def.cogHeightM,2);
 const m=kit.material('test','#ffffff');
 buildDriver(kit,design.driverX,def.heightM,{helmet:m,suit:m,piping:m,visor:m,cabin:m,leather:m,accent:m,trim:m,carbon:m,ambient:m},true);
 const pose=bindDriver(driverNodes(kit))!;
 let clearance=Infinity;
 for(const turn of [-1,0,1]){
  pose(turn,turn?10:0,false);
  for(const mesh of kit.meshes.filter(m=>m.parent?.name==='head-restraint')){
   const world=mesh.computeWorldMatrix(true),p=mesh.getVerticesData('position')!;
   for(let i=0;i<p.length;i+=3){
    const point=Vector3.TransformCoordinates(Vector3.FromArray(p,i),world);
    const half=shape.canopyAt(1,point.z)[0];
    expect(Math.abs(point.x)).toBeLessThan(half);
    clearance=Math.min(clearance,shape.canopyAt(Math.abs(point.x)/half,point.z)[1]-def.cogHeightM-point.y);
   }
  }
 }
 if(!design.openRoof)expect(clearance,id).toBeGreaterThan(.005);
 engine.dispose();
});
