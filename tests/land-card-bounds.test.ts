import {expect,it} from 'vitest';
import {Plane} from '@babylonjs/core/Maths/math.plane';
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
