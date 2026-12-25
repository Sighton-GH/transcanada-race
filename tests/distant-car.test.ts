import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {expect,it} from 'vitest';
import {ActorDetail,WHOLE_CAR_M} from '../src/render/actor-detail';
import {createCarVisual} from '../src/render/car';
import {DistantCar} from '../src/render/distant-car';
import {createVehicleState,getVehicleDefinition} from '../src/vehicles';

it('draws a far rival as one mesh and its lamps, in the same place, and puts every part back when it comes near',()=>{
 const scene=new Scene(new NullEngine()),definition=getVehicleDefinition('atlas-v16'),visual=createCarVisual(scene,definition,false),detail=new ActorDetail(visual.meshes,new DistantCar(visual.root,visual.meshes));
 visual.root.position.set(12,3,-40);visual.root.rotation.y=.7;
 const drawn=()=>scene.meshes.filter(mesh=>mesh.isEnabled()&&mesh.isVisible&&mesh.getTotalIndices()>0),bounds=()=>{const list=drawn();for(const m of list)m.computeWorldMatrix(true);const b=list.map(m=>m.getBoundingInfo().boundingBox);return [Math.min(...b.map(v=>v.minimumWorld.x)),Math.max(...b.map(v=>v.maximumWorld.x)),Math.min(...b.map(v=>v.minimumWorld.y)),Math.max(...b.map(v=>v.maximumWorld.y))];};
 visual.update(createVehicleState(definition.id,{x:0,y:0,z:0}));
 detail.update(WHOLE_CAR_M,WHOLE_CAR_M,null);
 const near=drawn(),box=bounds();expect(near.length).toBeGreaterThan(8);
 detail.update(WHOLE_CAR_M*1.2,WHOLE_CAR_M*1.2,null);
 // The car, and its tail, running, head and signal lamps, each lit by itself. (In a race all lamps share the car's own mesh: actor-visual.test.ts.)
 expect(drawn().map(mesh=>mesh.material!.name.replace(/-\d+$/,'')).sort()).toEqual(['brake-light','distant-car','headlight','led','signal']);
 // Every face looks the way it is lit, the mirrored wheels' too: otherwise they would be drawn inside out.
 const far=drawn().find(mesh=>mesh.name==='distant-car')!,p=far.getVerticesData('position')!,n=far.getVerticesData('normal')!,order=far.getIndices()!;let agree=0,faces=0;
 for(let i=0;i<order.length;i+=3){
  const at=(k:number,d:number)=>p[order[i+k]!*3+d]!,u=[0,1,2].map(d=>at(1,d)-at(0,d)),v=[0,1,2].map(d=>at(2,d)-at(0,d));
  const face=[u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!],dot=face.reduce((sum,value,d)=>sum+value*n[order[i]!*3+d]!,0);
  if(Math.hypot(...face)>1e-7){faces++;if(dot<0)agree++;}
 }
 expect(faces).toBeGreaterThan(500);expect(Math.max(agree,faces-agree)/faces).toBeGreaterThan(.97);
 // Rotated boxes are looser per part than per car, so the far car may only be a little different.
 bounds().forEach((value,i)=>expect(Math.abs(value-box[i]!)).toBeLessThan(.6));
 // Just inside the limit and out again within the margin: nothing changes back and forth.
 detail.update(WHOLE_CAR_M*.99,WHOLE_CAR_M*.99,null);expect(drawn()).toEqual(near);
 detail.update(WHOLE_CAR_M*1.05,WHOLE_CAR_M*1.05,null);expect(drawn()).toEqual(near);
 // A crash changes the far shape too; the old mesh does not stay behind.
 const count=scene.meshes.length,state=createVehicleState(definition.id,{x:0,y:0,z:0});state.damage.body=.9;visual.update(state);
 detail.update(300,300,null);detail.update(10,10,null);detail.update(300,300,null);
 expect(scene.meshes.length).toBe(count);expect(drawn().length).toBe(5);
 visual.dispose();expect(scene.meshes.length).toBe(0);scene.dispose();
});
