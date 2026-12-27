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
 const url=trials.textures==='a'&&typeof Worker!=='undefined'?packedUrl(source,packedArt):source
 if(url===source)return new Texture(source,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,ready)
 decoder()
 let failed=false,disposed=false
 const texture:Texture=new Texture(url,scene,false,flip,Texture.TRILINEAR_SAMPLINGMODE,ready,()=>{
  if(failed)return
  failed=true
  queueMicrotask(()=>{if(!disposed&&!scene.isDisposed)texture.updateURL(source,null,ready??undefined)})
 })
 texture.onDisposeObservable.addOnce(()=>{disposed=true})
 return texture
}
