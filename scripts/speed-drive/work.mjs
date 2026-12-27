// Observe complete frames after timing. Includes all draws, even the glass
// depth pass, and the number of meshes handed to Babylon after list culling.
import {clearTimeout} from 'node:timers';
import assert from 'node:assert/strict';

export function triangleCount(mode,count,instances){
 // Babylon Material.TriangleFillMode, TriangleStripDrawMode and TriangleFanDrawMode.
 const triangles=mode===0?Math.floor(count/3):mode===7||mode===8?Math.max(0,count-2):0;
 return triangles*(instances||1);
}

export async function countFrames(game,N){
 assert.ok(Number.isSafeInteger(N)&&N>0,'work must be a positive number of frames');
 const r=game.renderer,scene=r.scene,engine=r.engine,begin=game.campaign.progressM;
 const pass={},rows=[],undo=[],observed=new Set();
 let row;
 function current(){
  const key=engine.currentRenderPassId+' '+(engine.getCurrentRenderPassName()??'?');
  return pass[key]??={draws:0,tris:0,checked:0,offered:0,visits:0};
 }
 function hook(target,key,call){
  const original=target[key],own=Object.hasOwn(target,key);
  assert.equal(typeof original,'function',key);
  target[key]=function(...args){return call.call(this,original,args);};
  undo.push(()=>{if(own)target[key]=original;else delete target[key];});
 }
 function visit(length,offered){
  if(!row)return;
  const p=current();p.visits++;
  for(const scope of [p,row]){scope.checked+=length;scope.offered+=offered;}
 }
 // A camera or quality switch can install new targets. Each texture's
 // ObjectRenderer returns the actual list sent to _prepareRenderingManager.
 function attach(){
  for(const texture of [...scene.textures,...scene.customRenderTargets,r.shadow?.getShadowMap()]){
   const renderer=texture?._objectRenderer;
   if(!renderer||observed.has(renderer))continue;
   observed.add(renderer);
   hook(renderer,'_prepareRenderingManager',function(fn,args){
    const offered=this.renderList?.length??scene.getActiveMeshes().length;
    const list=fn.apply(this,args);
    visit(list===scene.getActiveMeshes().data?scene.getActiveMeshes().length:list?.length??0,offered);
    return list;
   });
  }
 }
 let timer;
 try{
  hook(scene,'getActiveMeshCandidates',function(fn,args){
   const list=fn.apply(this,args);
   visit(list.length,scene.meshes.length);
   return list;
  });
  for(const key of ['drawElementsType','drawArraysType'])hook(engine,key,function(fn,args){
   if(row){
    const tris=triangleCount(args[0],args[2],args[3]);
    for(const scope of [row,current()]){scope.draws++;scope.tris+=tris;}
   }
   return fn.apply(this,args);
  });
  await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Timed out waiting for frames to count')),60000);
   hook(r,'drawFrame',function(fn,args){
    attach();row={draws:0,tris:0,checked:0,offered:0};
    const result=fn.apply(this,args);
    rows.push({...row,engine:engine._drawCalls.current,active:scene.getActiveMeshes().length,scene:scene.meshes.length});
    row=undefined;
    if(rows.length===N)resolve();
    return result;
   });
  });
 }finally{
  clearTimeout(timer);
  for(const reset of undo.reverse())reset();
 }
 const average=counts=>Object.fromEntries(Object.entries(counts).map(([key,value])=>[key,Math.round(value*100/N)/100]));
 const totals=average(rows.reduce((a,b)=>{for(const k in b)a[k]=(a[k]??0)+b[k];return a;},{}));
 const perPass=Object.fromEntries(Object.entries(pass).map(([key,values])=>[key,average(values)]));
 for(const sample of rows){
  assert.ok(sample.draws>0&&sample.checked>0&&sample.tris>0,'Empty frame in work sample');
  assert.equal(sample.draws,sample.engine,'A draw escaped the count');
 }
 return {N,mode:r.cameraMode,begin,end:game.campaign.progressM,totals,perPass,rows};
}
