import {expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {drawOrder} from '../src/render/draw-order';

it('draws the far land’s depth first, then near before far, and the sea and the sky last',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),camera=new FreeCamera('eye',new Vector3(0,2,0),scene);scene.activeCamera=camera;camera.computeWorldMatrix();
 const box=(name:string,z:number,size=2,metadata:object|null=null)=>{const mesh=MeshBuilder.CreateBox(name,{size},scene);mesh.position.z=z;mesh.metadata=metadata;mesh.computeWorldMatrix(true);return mesh;};
 const meshes=[box('sky',0,2,{drawnLate:2}),box('sea',0,9000,{drawnLate:1}),box('hill',900),box('barn',120),box('car',8),box('road under the camera',0,60),box('sign',20),box('far land',0,2,{farOccluder:true})];
 const order=()=>meshes.map(mesh=>({getMesh:()=>mesh})).sort(drawOrder(scene)).map(m=>m.getMesh().name);
 // Within a band the order stays as given: car, road, sign.
 expect(order()).toEqual(['far land','car','road under the camera','sign','barn','hill','sea','sky']);
 camera.position.z=900;camera.computeWorldMatrix();expect(order().slice(0,3)).toEqual(['far land','hill','barn']);
 scene.dispose();engine.dispose();
});

it('G16 reads each bound once per render and retains stable order on the band boundaries',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),camera=new FreeCamera('eye',Vector3.Zero(),scene);
 scene.activeCamera=camera;camera.computeWorldMatrix();
 let reads=0;
 const distances=[450,250.001,250,40.0001,40,39,2,84,216,300,421,969];
 const meshes=distances.map((d,i)=>{
  const mesh=MeshBuilder.CreateBox('mesh'+i,{size:Math.sqrt(3)},scene);
  const radius=mesh.getBoundingInfo().boundingSphere.radius;
  mesh.position.z=d+radius;mesh.computeWorldMatrix(true);
  const read=mesh.getBoundingInfo.bind(mesh);
  mesh.getBoundingInfo=()=>{reads++;return read();};
  return {getMesh:()=>mesh,d,radius};
 });
 const order=drawOrder(scene);
 for(const eye of [0,500,500,0]){
  camera.position.z=eye;camera.computeWorldMatrix();scene.incrementRenderId();reads=0;
  const band=({d,radius}:typeof meshes[number])=>{
   const off=Math.abs(d+radius-eye)-radius;
   return off>250?3:off>40?2:1;
  };
  const expected=meshes.slice().sort((a,b)=>band(a)-band(b)).map(x=>x.d);
  for(let i=0;i<3;i++)expect(meshes.slice().sort(order).map(x=>x.d)).toEqual(expected);
  expect(reads).toBe(meshes.length);
 }
 scene.dispose();engine.dispose();
});
