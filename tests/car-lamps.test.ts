import {afterEach,describe,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {VertexBuffer} from '@babylonjs/core/Buffers/buffer';
import {Ray} from '@babylonjs/core/Culling/ray';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {createCarVisual} from '../src/render/car';
import {VEHICLES,createVehicleState} from '../src/vehicles';

const fixtures:Array<{scene:Scene;engine:NullEngine}>=[];
afterEach(()=>{for(const {scene,engine} of fixtures.splice(0)){scene.dispose();engine.dispose();}});

/** Cast real view rays against every opaque car mesh, including the lamp housing. */
function visibleSamples(scene:Scene,mesh:Mesh,side:number,camera:Vector3){
  const matrix=mesh.computeWorldMatrix(true),positions=mesh.getVerticesData(VertexBuffer.PositionKind)!,points:Vector3[]=[];
  for(let i=0;i<positions.length;i+=3){const point=Vector3.TransformCoordinates(Vector3.FromArray(positions,i),matrix);if(Math.sign(point.x)===side)points.push(point);}
  let visible=0;
  for(let i=0;i<16;i++){const target=points[Math.floor(i*(points.length-1)/15)]!,delta=target.subtract(camera),ray=new Ray(camera,delta.normalizeToNew(),delta.length()+.1);
    const hit=scene.pickWithRay(ray,candidate=>(candidate.material?.alpha??1)===1);
    if(hit?.pickedMesh===mesh)visible++;
  }
  return visible;
}

describe('actual vehicle lamp visibility',()=>{
  for(const def of VEHICLES)it(def.id+' exposes both front and rear light signatures outside opaque coachwork',()=>{
    const engine=new NullEngine(),scene=new Scene(engine);fixtures.push({scene,engine});
    const visual=createCarVisual(scene,def,false);visual.update(createVehicleState(def));
    for(const mesh of visual.meshes){mesh.parent?.computeWorldMatrix(true);mesh.computeWorldMatrix(true);}
    const front=visual.meshes.find(mesh=>mesh.material?.name.startsWith('led-'))!,rear=visual.meshes.find(mesh=>mesh.material?.name.startsWith('brake-light-'))!;
    for(const side of [-1,1]){
      const frontVisible=visibleSamples(scene,front,side,new Vector3(side*def.widthM,1.30-def.cogHeightM,def.lengthM*.85));
      const rearVisible=visibleSamples(scene,rear,side,new Vector3(side*def.widthM,1.15-def.cogHeightM,-def.lengthM*.85));
      expect(frontVisible,'Front LEDs are buried in the housing/body on side '+side).toBeGreaterThanOrEqual(4);
      expect(rearVisible,'Rear LEDs are buried in the housing/body on side '+side).toBeGreaterThanOrEqual(4);
    }
    visual.dispose();
  });
});
