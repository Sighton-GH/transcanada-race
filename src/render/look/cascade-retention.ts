import type {CascadedShadowGenerator} from '@babylonjs/core/Lights/Shadows/cascadedShadowGenerator'
import type {Matrix} from '@babylonjs/core/Maths/math.vector'

/** Limit reuse to one frame and reject camera cuts or substantial
 * translations in shadow texture space. */
export function stableProjection(previous:ArrayLike<number>,next:ArrayLike<number>,offset=0){
 for(let i=0;i<16;i++){
  const d=Math.abs(previous[offset+i]-next[i])
  if(!Number.isFinite(d)||d>(i>=12?.045:.00045))return false
 }
 return true
}
export function updateSlice(slice:number,count:number,frame:number){
 return count<3||slice<count-2||slice%2===frame%2
}

// Babylon 9.38.1 exposes no public per-layer veto. The two individual
// hooks below run before cascade UBO packing and before layer clear.
// If either surface disappears, keep drawing all cascades.
interface CascadeInternals {
 _computeMatrices():void
 _transformMatricesAsArray:Float32Array
}
interface LayerTarget {
 _renderToTarget(face:number,post?:boolean,dump?:boolean,layer?:number,pass?:number):void
}
export interface CascadeStats {drawn:number;reused:number;cuts:number}
const counts=new WeakMap<object,CascadeStats>()
export function shadowWork(generator:object|null){return generator?counts.get(generator):undefined}
export function retainOuterSlices(g:CascadedShadowGenerator){
 const map=g.getShadowMap(),n=g.numCascades
 if(!map||n<3)return
 const core=g as unknown as CascadeInternals,target=map as unknown as LayerTarget
 if(typeof core._computeMatrices!=='function'||typeof target._renderToTarget!=='function'||core._transformMatricesAsArray?.length!==16*n)return
 const compute=core._computeMatrices.bind(g),draw=target._renderToTarget.bind(map)
 const stats={drawn:0,reused:0,cuts:0};counts.set(g,stats)
 const held=new Float32Array(n*16),skip=new Uint8Array(n),age=new Int32Array(n).fill(-10)
 const scene=map.getScene()!
 let lastCamera=scene.activeCamera,frame=-1
 const remember=(m:Matrix,i:number)=>m.copyToArray(held,i*16)
 core._computeMatrices=()=>{
  compute()
  skip.fill(0)
  frame=scene.getFrameId()
  const camera=scene.activeCamera
  if(camera!==lastCamera||scene.floatingOriginMode||g.numCascades!==n||scene.getEngine().getDeltaTime()>75){
   age.fill(-10);lastCamera=camera;stats.cuts++;return
  }
  for(let i=n-2;i<n;i++){
   if(updateSlice(i,n,frame)||age[i]!==frame-1)continue
   const matrix=g.getCascadeTransformMatrix(i)
   if(!matrix||!stableProjection(held,matrix.m,i*16))continue
   // Restore both consumers: GLSL matrix array and the cascade UBO.
   for(let k=i*16;k<(i+1)*16;k++)core._transformMatricesAsArray[k]=held[k]
   skip[i]=1
  }
 }
 target._renderToTarget=(face,post,dump,layer=0,pass)=>{
  if(skip[layer]){stats.reused++;return}
  draw(face,post,dump,layer,pass)
  stats.drawn++
  if(layer<n){
   const m=g.getCascadeTransformMatrix(layer)
   if(m){remember(m,layer);age[layer]=frame}
  }
 }
 const reset=scene.getEngine().onContextRestoredObservable.add(()=>age.fill(-10))
 map.onDisposeObservable.addOnce(()=>scene.getEngine().onContextRestoredObservable.remove(reset))
}
