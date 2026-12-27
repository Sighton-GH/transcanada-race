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
const budget=64*1024*1024
function valid(data){
 if(data.byteLength<104||data.byteLength>budget)return false
 const view=new DataView(data)
 if(view.getUint32(0)!==0xab4b5458||view.getUint32(4)!==0x203230bb||view.getUint32(8)!==0x0d0a1a0a)return false
 const width=view.getUint32(20,true),height=view.getUint32(24,true),levels=view.getUint32(40,true)
 if(!width||!height||width*height>16777216||!levels||levels>16||80+levels*24>data.byteLength)return false
 for(let i=0;i<levels;i++){
  const at=80+i*24,offset=Number(view.getBigUint64(at,true)),size=Number(view.getBigUint64(at+8,true))
  if(!size||offset<80+levels*24||offset+size>data.byteLength)return false
 }
 return true
}
async function persist(cache,key,bytes){
 if(!cache||!valid(bytes))return
 const entries=await cache.keys()
 let total=bytes.byteLength,count=1
 for(let i=entries.length-1;i>=0;i--){
  const request=entries[i]
  if(request.url===key)continue
  const hit=await cache.match(request)
  const size=Number(hit?.headers.get('X-Encoded-Bytes'))
  if(!(size>0)||total+size>budget||count>=48)await cache.delete(request)
  else{total+=size;count++}
 }
 const put=()=>cache.put(key,new Response(bytes,{headers:{'Content-Type':'image/ktx2','X-Encoded-Bytes':String(bytes.byteLength)}}))
 try{await put()}catch(error){
  if(error.name!=='QuotaExceededError')return
  for(const old of (await cache.keys()).slice(0,4))await cache.delete(old)
  await put()
 }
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
   if(valid(data))return data
   await cache.delete(key)
  }
 }catch{/* Private browsing can disable persistent storage. */}
 const response=await fetch(url)
 if(!response.ok)throw Error('Image unavailable')
 const bitmap=await createImageBitmap(await response.blob(),{premultiplyAlpha:'none',colorSpaceConversion:'none'})
 const {width,height}=bitmap
 let pixels,canvas
 try{
  if(width*height>16777216)throw Error('Image too large')
  canvas=new OffscreenCanvas(width,height)
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.drawImage(bitmap,0,0)
  pixels=ctx.getImageData(0,0,width,height).data
 }finally{if(canvas)canvas.width=canvas.height=1;bitmap.close()}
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
  pixels=null
  const output=new Uint8Array(width*height*2+65536)
  const size=encoder.encode(output)
  if(!size)throw Error('Compression failed')
  bytes=output.slice(0,size).buffer
 }finally{encoder.delete()}
 try{await persist(cache,key,bytes)}catch{/* Optional cache. */}
 return bytes
}
self.onmessage=async({data})=>{
 try{
  const bytes=await pack(data.source,data.flip)
  self.postMessage(bytes,[bytes])
 }catch{self.postMessage(null)}
}
