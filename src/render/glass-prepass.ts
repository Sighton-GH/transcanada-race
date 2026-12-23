import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import type {SubMesh} from '@babylonjs/core/Meshes/subMesh';

/** For each engine, the pass a glass depth draw is kept under for the pass the glass is drawn in. */
const passes=new WeakMap<AbstractEngine,Map<number,number>>();
function depthPassFor(engine:AbstractEngine):number{
 let own=passes.get(engine);if(!own)passes.set(engine,own=new Map());
 const drawing=engine.currentRenderPassId;let depth=own.get(drawing);
 if(depth===undefined)own.set(drawing,depth=engine.createRenderPassId(`glass depth for pass ${drawing}`));
 return depth;
}
/**
 * Keeps the two draws of see-through glass (`needDepthPrePass`: depth alone, then colour) apart.
 *
 * Babylon keeps one shader per part and pass, and both glass draws belong to the same pass. They need
 * different shaders, so each draw threw the other's away, rebuilt the list of features, turned it into
 * text and searched the compiled shaders for it, twice for every car in every frame. Here the depth draw
 * has a pass of its own, so both stay ready. What is drawn, and the order, does not change.
 */
export function keepGlassDepthPass(mesh:Mesh):void{
 const render=mesh.render;
 mesh.render=function(this:Mesh,subMesh:SubMesh,enableAlphaMode:boolean,...rest):Mesh{
  const engine=mesh.getScene().getEngine();
  if(enableAlphaMode||engine.getColorWrite())return render.call(this,subMesh,enableAlphaMode,...rest);
  const drawing=engine.currentRenderPassId;
  try{engine.currentRenderPassId=depthPassFor(engine);return render.call(this,subMesh,enableAlphaMode,...rest);}
  finally{engine.currentRenderPassId=drawing;}
 };
}
