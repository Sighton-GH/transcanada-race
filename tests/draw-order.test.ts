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
