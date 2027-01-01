import {afterEach,expect,it} from 'vitest';
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {CreateBox} from '@babylonjs/core/Meshes/Builders/boxBuilder';
import {TransformNode} from '@babylonjs/core/Meshes/transformNode';
import {Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import {Scene} from '@babylonjs/core/scene';
import {NEAR_LAYERS} from '../src/render/atmosphere';
import {ROOM_LAYER,Showroom} from '../src/render/showroom';
import {garageCamera,photoOptions,photoValue} from '../src/ui/photo-options';
import {hillLight} from '../src/ui/satellite-paint';

let engine:NullEngine|null=null;afterEach(()=>{engine?.dispose();engine=null;});
const seen=(mesh:{layerMask:number},camera:{layerMask:number})=>(mesh.layerMask&camera.layerMask)!==0;
it('the garage shows its room and the car, and nothing of the road they stand on; the drive has its picture back afterwards',()=>{
 engine=new NullEngine({renderWidth:64,renderHeight:64,textureSize:64,deterministicLockstep:false,lockstepMaxSteps:1});const scene=new Scene(engine),camera=new FreeCamera('c',Vector3.Zero(),scene),road=CreateBox('road',{},scene),root=new TransformNode('car',scene),body=CreateBox('body',{},scene),size={lengthM:4.5,widthM:1.9,cogHeightM:.45};
 camera.layerMask=NEAR_LAYERS;body.parent=root;root.position.set(40,12,-7);root.rotationQuaternion=Quaternion.FromEulerAngles(.05,1.2,.02);root.computeWorldMatrix(true);
 const room=new Showroom(scene),before=scene.meshes.length;room.show(false,{root,meshes:[body]},size,camera);expect(scene.meshes.length).toBe(before);
 room.show(true,{root,meshes:[body]},size,camera);
 expect(seen(road,camera)).toBe(false);expect(seen(body,camera)).toBe(true);expect(scene.meshes.filter(m=>m.name.startsWith('showroom')).every(m=>seen(m,camera))).toBe(true);
 // The floor lies under the wheels, on the car's own slope.
 const node=scene.getTransformNodeByName('showroom')!,under=Vector3.Zero();new Vector3(0,-size.cogHeightM,0).rotateByQuaternionToRef(root.rotationQuaternion!,under);expect(node.position.subtract(root.position).subtract(under).length()).toBeLessThan(1e-6);
 // Its lamps light nothing else, so no material of the road has to be made anew.
 for(const light of scene.lights){expect(light.includedOnlyMeshes).toContain(body);expect(light.includedOnlyMeshes).not.toContain(road);}
 const built=scene.meshes.length;room.show(false,{root,meshes:[body]},size,camera);expect(camera.layerMask).toBe(NEAR_LAYERS);expect(node.isEnabled()).toBe(false);expect(seen(body,camera)).toBe(true);
 room.show(true,{root,meshes:[body]},size,camera);expect(scene.meshes.length).toBe(built);expect(ROOM_LAYER&NEAR_LAYERS).toBe(0);
});
it('the garage opens with the whole car, a photo with the drive as it is',()=>{expect(garageCamera.view).toBe('whole');expect(photoOptions).toMatchObject({hours:0,focus:0});});
it('says what a photo setting does',()=>{expect(photoValue('focus',0)).toBe('Off');expect(photoValue('hours',0)).toBe('0.0 h');expect(photoValue('lens',85)).toBe('85 mm');});
it('shades the two sides of a hill on the map apart and leaves flat land alone',()=>{expect(hillLight(.2,0)).toBeCloseTo(-hillLight(0,.2));expect(hillLight(0,0)).toBe(0);});
import {selectTrials} from '../src/trials/pack-6'
it('leaves the driving display as it is unless the address asks for another',()=>{
 expect(selectTrials('').hud).toBe('now');expect(selectTrials('?try=hud:a').hud).toBe('a');expect(selectTrials('?try=hud:b,light:d').hud).toBe('b')
 expect(selectTrials('?try=hud:c').hud).toBe('now');expect(Object.keys(selectTrials('?try=light:a'))).toEqual(['hud'])
})
