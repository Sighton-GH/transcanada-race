import {encodeArt} from './texture-worker'
import {Texture} from '@babylonjs/core/Materials/Textures/texture'
import {KhronosTextureContainer2} from '@babylonjs/core/Misc/khronosTextureContainer2'
import type {Scene} from '@babylonjs/core/scene'
import {packedArt} from './generated/packed-art'
import {trials} from '../trials/pack-1'

export function packedUrl(url:string,available:readonly string[]){
 return available.includes(url)?url+'.ktx2':url
}
let configured=false
function decoder(){
 if(configured)return
 const root=new URL('/art/ktx2/',location.href).href
 KhronosTextureContainer2.DefaultNumWorkers=2
 Object.assign(KhronosTextureContainer2.URLConfig,{
  jsDecoderModule:root+'babylon.ktx2Decoder.js',wasmUASTCToASTC:root+'uastc_astc.wasm',
  wasmUASTCToBC7:root+'uastc_bc7.wasm',wasmUASTCToRGBA_UNORM:root+'uastc_rgba8_unorm.wasm',
  wasmUASTCToRGBA_SRGB:root+'uastc_rgba8_srgb.wasm',jsMSCTranscoder:root+'msc_basis_transcoder.js',
  wasmMSCTranscoder:root+'msc_basis_transcoder.wasm'
 })
 configured=true
}
// Babylon retains the failure flag across updateURL. Clear it for the
// one retry so the original image can become ready on the same material.
class RecoverableTexture extends Texture {
 retry(source:string,finish:()=>void){
  this._loadingError=false
  delete this._errorObject
  this.name=source
  this.updateURL(source,null,finish)
 }
}
const rejected=new Set<string>()
async function forget(source:string,flip:boolean){
 try{
  const key=new URL(source,location.origin).href+'?pack=9.38.1-v1&flip='+Number(flip)
  await (await caches.open('tcr-basis-v1')).delete(key)
 }catch{/* Storage is optional. */}
}
export function artTexture(source:string,scene:Scene,flip:boolean,ready:(()=>void)|null){
 const caps=scene.getEngine().getCaps()
 const supported=trials.textures==='a'&&typeof Worker!=='undefined'&&(caps.s3tc||caps.astc||caps.etc2||caps.bptc)
 const original=()=>new Texture(source,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,ready)
 const key=Number(flip)+'/'+source
 if(!supported||rejected.has(key))return original()
 const url=packedUrl(source,packedArt)
 const runtime=url===source
 if(runtime&&(typeof OffscreenCanvas==='undefined'||typeof DecompressionStream==='undefined'))return original()
 decoder()
 const controller=new AbortController()
 let failed=false,disposed=false,loaded=false,decoding=!runtime
 let detach=()=>{}
 function finish(){
  if(loaded||disposed||scene.isDisposed)return
  detach()
  loaded=true
  ready?.()
 }
 function fallback(){
  if(loaded||failed||disposed||scene.isDisposed)return
  failed=true
  detach()
  if(decoding){
   if(rejected.size>=128)rejected.delete(rejected.values().next().value!)
   rejected.add(key)
   if(runtime)void forget(source,flip)
  }
  queueMicrotask(()=>{
   if(disposed||scene.isDisposed||loaded)return
   try{texture.retry(source,finish)}catch(error){console.warn('Original texture unavailable',source,error)}
  })
 }
 const texture=new RecoverableTexture(null,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,finish,fallback)
 function load(url:string,buffer:Uint8Array|null){
  try{
   texture.updateURL(url,buffer,finish, '.ktx2')
   // Delayed loads sharing an in-flight InternalTexture only subscribe to success.
   const internal=texture.getInternalTexture()
   if(internal&&!internal.isReady&&!failed&&!loaded){
    const observer=internal.onErrorObservable.addOnce(fallback)
    detach=()=>{internal.onErrorObservable.remove(observer);detach=()=>{}}
   }
  }catch{fallback()}
 }
 texture.onDisposeObservable.addOnce(()=>{disposed=true;detach();controller.abort()})
 if(runtime){
  void encodeArt(source,flip,controller.signal).then(bytes=>{
   if(disposed||scene.isDisposed)return
   if(!bytes){fallback();return}
   decoding=true
   load('data:'+source+'.ktx2',new Uint8Array(bytes))
  }).catch(fallback)
 }else load(url,null)
 return texture
}
