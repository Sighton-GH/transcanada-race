import {expect,it,vi} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {Ray} from '@babylonjs/core/Culling/ray';
import {createActorVisual} from '../src/render/actor-visual';
import {createCarVisual} from '../src/render/car';
import {createRoadVehicleVisual} from '../src/render/road-vehicles';
import {roadModels} from '../src/render/road-models';
import {VEHICLES,NPC_VEHICLES} from '../src/vehicles';

vi.mock('../src/render/mesh-geometry',async original=>({...await original<object>(),batchRigMeshes(){}}));
const road=NPC_VEHICLES.filter(d=>d.bodyStyle!=='motorcycle').flatMap(def=>roadModels(def).map(({id},model)=>({def,model,id:def.id+'-'+id})));

it.each(road)('$id draws each wheel centre at every distance',({def,model})=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 for(const quality of [0,5]){
  const actor=createActorVisual(scene,def,quality,model),mesh=actor.skin.mesh;
  const positions=mesh.getVerticesData('position')!,bones=mesh.getVerticesData('matricesIndices')!,order=mesh.getIndices()!;
  const spins=mesh.skeleton!.bones.flatMap((bone,i)=>bone.name==='road-wheel-spin'?[i]:[]);
  expect(spins).toHaveLength(actor.wheels.length);
  for(const level of [0,1,2] as const){
   actor.skin.detail(level);
   const part=mesh.subMeshes[0]!,hubs=new Set<number>();
   for(let i=part.indexStart;i<part.indexStart+part.indexCount;i++){
    const v=order[i]!;
    if(Math.hypot(positions[3*v+1]!,positions[3*v+2]!)<.01)hubs.add(bones[v]!);
   }
   expect(spins.filter(b=>!hubs.has(b)),quality+'/'+level).toEqual([]);
  }
  actor.dispose();
 }
 engine.dispose();
});

const bodies=[...road,...VEHICLES.map(def=>({def,id:def.id,model:-1}))];
it.each(bodies)('$id encloses the central body section from every azimuth',({def,model})=>{
 const engine=new NullEngine(),scene=new Scene(engine);
 const actor=model===-1?createCarVisual(scene,def,false,5):createRoadVehicleVisual(scene,def,model,5);
 const body=actor.meshes.find(m=>m.name==='sculpted-body')!;
 const bounds=body.getBoundingInfo().boundingBox;
 const origin=bounds.center.clone();
 origin.y=bounds.minimum.y+bounds.extendSize.y*.82;
 // The arch is a real cut in the painted shell. Its liner closes the section.
 const sections=actor.meshes.filter(m=>m===body||m.name.startsWith('wheel-well')).map(m=>{
  const positions=m.getVerticesData('position')!;
  return {order:m.getIndices()!,p:Array.from({length:positions.length/3},(_,i)=>Vector3.FromArray(positions,i*3))};
 });
 const misses:number[]=[];
 for(let angle=0;angle<360;angle+=5){
  const a=(angle+.5)*Math.PI/180,ray=new Ray(origin,new Vector3(Math.cos(a),0,Math.sin(a)));
  let hit=false;
  for(const {order,p} of sections)for(let i=0;i<order.length;i+=3){
   const h=ray.intersectsTriangle(p[order[i]!]!,p[order[i+1]!]!,p[order[i+2]!]!);
   if(h&&h.distance>0){hit=true;break;}
  }
  if(!hit)misses.push(angle);
 }
 expect(misses).toEqual([]);
 engine.dispose();
});
