import {expect,it} from 'vitest';
import {Plane} from '@babylonjs/core/Maths/math.plane';
import {Vector3} from '@babylonjs/core/Maths/math.vector';
import {FreeCamera} from '@babylonjs/core/Cameras/freeCamera';
import {LandCards} from '../src/render/land-cards';
import {CardBuilder,CARD,CARD_MODE,CARD_LEAF} from '../src/world/land-scatter';
import {nullScene} from './support/null-scene';

it('includes the shader-expanded canopy and row corners in the mesh and submesh culling bounds',()=>{
 const {engine,scene,restore}=nullScene();
 try{
  const species=Array.from({length:15},()=>document.createElement('canvas'));
  const cards=new LandCards(scene,species,8);
  const builder=new CardBuilder();
  builder.turning(100,20,100,24,30,CARD.coast,CARD_MODE.always,255,CARD_LEAF.evergreen);
  builder.row({x:130,y:18,z:110},{x:140,y:25,z:120},3,CARD.corn,255,0,1);
  const mesh=cards.mesh('test-cards',builder.finish()[0]!);
  for(const bounds of [mesh.getBoundingInfo(),mesh.subMeshes[0]!.getBoundingInfo()]){
   expect(bounds.boundingBox.minimum.x).toBeLessThanOrEqual(100-12-.006*30);
   expect(bounds.boundingBox.minimum.z).toBeLessThanOrEqual(100-12-.006*30);
   expect(bounds.boundingBox.maximum.y).toBeGreaterThanOrEqual(50);
   expect(bounds.boundingBox.maximum.x).toBeGreaterThanOrEqual(140+.006*3);
  }
  // A view above the feet (y=40..60) but crossing the canopy must not cull the whole part.
  const view=[new Plane(1,0,0,-80),new Plane(-1,0,0,125),new Plane(0,1,0,-40),new Plane(0,-1,0,60),new Plane(0,0,1,-80),new Plane(0,0,-1,125)];
  expect(mesh.isInFrustum(view)).toBe(true);
  expect(mesh.subMeshes[0]!.isInFrustum(view)).toBe(true);
  mesh.dispose();cards.dispose();
 }finally{restore();scene.dispose();engine.dispose();}
});

it('keeps nearby edges of large vegetation parts until all of the part is out of range',()=>{
 const {engine,scene,restore}=nullScene();
 try{
  const cards=new LandCards(scene,Array.from({length:15},()=>document.createElement('canvas')),8);
  const builder=new CardBuilder();
  for(const x of [0,1590])builder.turning(x,0,x,20,30,CARD.coast,CARD_MODE.always,255,CARD_LEAF.evergreen);
  const parts=builder.finish();expect(parts).toHaveLength(1);
  const mesh=cards.mesh('large-wood',parts[0]!);
  cards.setDistance(3000,200);
  const camera=new FreeCamera('camera',new Vector3(-2000,10,-2000),scene);
  camera.computeWorldMatrix();mesh.computeWorldMatrix(true);
  expect(camera.position.length()).toBeLessThan(3000);
  expect(mesh.getBoundingInfo().boundingSphere.centerWorld.subtract(camera.globalPosition).length()).toBeGreaterThan(3800);
  expect(mesh.getLOD(camera)).toBe(mesh);
  camera.position.set(-3500,10,-3500);camera.computeWorldMatrix();
  expect(mesh.getLOD(camera)).toBeNull();
  const single=new CardBuilder();single.turning(0,0,0,20,30,CARD.coast,CARD_MODE.always,255,CARD_LEAF.evergreen);
  const small=cards.mesh('small-wood',single.finish()[0]!);small.computeWorldMatrix(true);
  camera.position.set(-3500,10,0);camera.computeWorldMatrix();
  expect(small.getLOD(camera)).toBeNull();
  camera.position.set(-2900,10,0);camera.computeWorldMatrix();
  expect(small.getLOD(camera)).toBe(small);
  small.dispose();mesh.dispose();cards.dispose();
 }finally{restore();scene.dispose();engine.dispose();}
});
