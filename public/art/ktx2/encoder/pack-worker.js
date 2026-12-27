/* One encoder owns the WASM heap. The page sends jobs serially. */
let moduleReady
async function loadEncoder(){
 importScripts('basis_encoder.js')
 const binary=await fetch('basis_encoder.bin')
 if(!binary.ok||!binary.body)throw Error('Encoder unavailable')
 const wasmBinary=await new Response(binary.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 const basis=await self.BASIS({wasmBinary})
 basis.initializeBasis()
 return basis
}
async function pack(source,flip){
 const url=new URL(source,self.location.origin)
 if(url.origin!==self.location.origin||!/^\/art\/(materials|trees)\//.test(url.pathname))throw Error('Unexpected art source')
 const key=url.href+'?pack=9.38.1-v1&flip='+Number(flip)
 let cache
 try{
  cache=await caches.open('tcr-basis-v1')
  const hit=await cache.match(key)
  if(hit){
   const data=await hit.arrayBuffer()
   if(data.byteLength>80&&new DataView(data).getUint32(0)===0xab4b5458)return data
   await cache.delete(key)
  }
 }catch{/* Private browsing can disable persistent storage. */}
 const response=await fetch(url)
 if(!response.ok)throw Error('Image unavailable')
 const bitmap=await createImageBitmap(await response.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'})
 const {width,height}=bitmap
 let pixels
 try{
  if(width*height>16777216)throw Error('Image too large')
  const canvas=new OffscreenCanvas(width,height)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(bitmap,0,0)
  pixels=ctx.getImageData(0,0,width,height).data
  canvas.width=canvas.height=1
 }finally{bitmap.close()}
 const basis=await (moduleReady??=loadEncoder()),encoder=new basis.BasisEncoder()
 let bytes
 try{
  const colour=/-(diffuse|colour)-/.test(source)
  encoder.setCreateKTX2File(true)
  encoder.setTexType(basis.basis_texture_type.cBASISTexType2D.value)
  encoder.setFormatMode(basis.basis_tex_format.cUASTC_LDR_4x4.value)
  encoder.setKTX2UASTCSupercompression(false)
  encoder.setPackUASTCFlags(0)
  encoder.setPerceptual(colour)
  encoder.setMipSRGB(colour)
  encoder.setKTX2AndBasisSRGBTransferFunc(colour)
  encoder.setYFlip(flip)
  encoder.setMipGen(true)
  if(!encoder.setSliceSourceImage(0,new Uint8Array(pixels.buffer),width,height,0))throw Error('Invalid pixels')
  const output=new Uint8Array(width*height*2+65536)
  const size=encoder.encode(output)
  if(!size)throw Error('Compression failed')
  bytes=output.slice(0,size).buffer
 }finally{encoder.delete()}
 try{await cache?.put(key,new Response(bytes,{headers:{'Content-Type':'image/ktx2'}}))}catch{/* Optional cache. */}
 return bytes
}
self.onmessage=async({data})=>{
 try{
  const bytes=await pack(data.source,data.flip)
  self.postMessage(bytes,[bytes])
 }catch{self.postMessage(null)}
}
