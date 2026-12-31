import {WebGPUDrawContext} from '@babylonjs/core/Engines/WebGPU/webgpuDrawContext';

type Drawing={
 _draw(...draw:unknown[]):void;
 _currentDrawContext:Context;_currentMaterialContext:{updateId:number;textureState:number;readonly forceBindGroupCreation:boolean};
 _currentEffect:{_pipelineContext:unknown};
 _cacheBindGroups:{getBindGroups(pipeline:unknown,draw:unknown,material:unknown):readonly unknown[]};
 _getTextureState(pipeline:unknown,material:unknown):number;
};
interface Context {fastBundle?:unknown;_fastBundleWithoutColorWrite?:unknown;bindGroups?:readonly unknown[];isDirty(materialUpdateId:number):boolean}

/** The engine whose draw is asking, for the first question of that draw only. */
let asking:Drawing|null=null,patched=false;

/**
 * Babylon records each draw once and sends the recording again while nothing in it has changed. Where one material is shared by
 * meshes that each bring a texture of their own (the hills, the ground, the paint of a car), it takes every draw for a changed
 * one, because the material's textures did change since the last mesh, though not since this mesh's own last draw. On the Sea to
 * Sky that was 90 of 220 recordings made anew in every picture and thrown away after it: 5,000 a second, which the browser then
 * freed all at once every 20 seconds, with no picture for a tenth of a second.
 *
 * What a draw is bound to is looked up first, and only another set of bindings makes a new recording. Babylon still compares the
 * pipeline, the buffers and the range itself.
 */
export function keepBundles(engine:unknown):void{
 const own=engine as Drawing,draw=own._draw.bind(own);
 own._draw=(...args)=>{asking=own;try{draw(...args);}finally{asking=null;}};
 if(patched)return;patched=true;
 const prototype=WebGPUDrawContext.prototype as unknown as Context,dirty=prototype.isDirty;
 prototype.isDirty=function(this:Context,materialUpdateId:number):boolean{
  const by=asking;asking=null;
  if(!by||by._currentDrawContext!==this||!(this.fastBundle||this._fastBundleWithoutColorWrite))return dirty.call(this,materialUpdateId);
  const material=by._currentMaterialContext,pipeline=by._currentEffect._pipelineContext;
  if(material.forceBindGroupCreation)return dirty.call(this,materialUpdateId);
  // The layout of the bindings goes by this, and the draw itself only works it out later.
  material.textureState=by._getTextureState(pipeline,material);
  // Unchanged ones are the same list; the look-up marks both sides as clean.
  const before=this.bindGroups;return by._cacheBindGroups.getBindGroups(pipeline,this,material)!==before;
 };
}
