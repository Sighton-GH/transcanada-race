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
export function artTexture(source:string,scene:Scene,flip:boolean,ready:(()=>void)|null){
 const caps=scene.getEngine().getCaps()
 const supported=trials.textures==='a'&&typeof Worker!=='undefined'&&(caps.s3tc||caps.astc||caps.etc2||caps.bptc)
 const original=()=>new Texture(source,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,ready)
 if(!supported)return original()
 const url=packedUrl(source,packedArt)
 const runtime=url===source
 if(runtime&&(typeof OffscreenCanvas==='undefined'||typeof DecompressionStream==='undefined'))return original()
 decoder()
 let failed=false,disposed=false,loaded=false
 function finish(){
  if(loaded||disposed||scene.isDisposed)return
  loaded=true
  ready?.()
 }
 function fallback(){
  if(failed||disposed||scene.isDisposed)return
  failed=true
  queueMicrotask(()=>{if(!disposed&&!scene.isDisposed)texture.updateURL(source,null,finish)})
 }
 const texture:Texture=new Texture(runtime?null:url,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,finish,fallback)
 texture.onDisposeObservable.addOnce(()=>{disposed=true})
 if(runtime){
  void encodeArt(source,flip).then(bytes=>{
   if(disposed||scene.isDisposed)return
   if(!bytes){fallback();return}
   texture.updateURL('data:'+source+'.ktx2',new Uint8Array(bytes),finish,'.ktx2')
  }).catch(fallback)
 }
 return texture
}
