// Production builds emit KTX2 sidecars without modifying the source checkout.
// Node and the optional browser worker share a pinned Basis Universal binary.
import {readFile,stat} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {gunzipSync} from 'node:zlib'

const require=createRequire(import.meta.url)
const root=resolve('public/art/ktx2')
const runtime=['encoder/basis_encoder.js','encoder/basis_encoder.bin','encoder/pack-worker.js',
 'babylon.ktx2Decoder.js','uastc_astc.wasm','uastc_bc7.wasm','uastc_rgba8_unorm.wasm',
 'uastc_rgba8_srgb.wasm','msc_basis_transcoder.js','msc_basis_transcoder.wasm']
async function prepare(){
 const factory=require(resolve(root,'encoder/basis_encoder.js'))
 const wasmBinary=gunzipSync(await readFile(resolve(root,'encoder/basis_encoder.bin')))
 const basis=await factory({wasmBinary})
 basis.initializeBasis()
 return basis
}
function compress(basis,pixels,width,height,flip,compact){
 const encoder=new basis.BasisEncoder()
 try{
  encoder.setCreateKTX2File(true)
  encoder.setTexType(basis.basis_texture_type.cBASISTexType2D.value)
  const modes=basis.basis_tex_format
  encoder.setFormatMode((compact?modes.cETC1S:modes.cUASTC_LDR_4x4).value)
  encoder.setPerceptual(true)
  encoder.setMipSRGB(true)
  encoder.setKTX2AndBasisSRGBTransferFunc(true)
  encoder.setMipGen(true)
  encoder.setYFlip(flip)
  if(compact){
   encoder.setQualityLevel(220)
   encoder.setETC1SCompressionLevel(2)
  }else{
   encoder.setPackUASTCFlags(2)
   encoder.setKTX2UASTCSupercompression(false)
  }
  if(!encoder.setSliceSourceImage(0,pixels,width,height,0))throw Error('Invalid RGBA image')
  const output=new Uint8Array(width*height*2+65536)
  const size=encoder.encode(output)
  if(size<80||new DataView(output.buffer).getUint32(0)!==0xab4b5458)throw Error('Invalid KTX2 output')
  return output.slice(0,size)
 }finally{encoder.delete()}
}
export function packedBuild(){
 return {
  name:'pack-1-basis',apply:'build',enforce:'pre',
  async load(id){
   if(!id.replaceAll('\\','/').endsWith('/src/render/generated/packed-art.ts'))return null
   if(process.env.TCR_PACK_ART==='off')return null
   const {default:sharp}=await import('sharp')
   const basis=await prepare()
   let remaining=3000000-65536
   for(const path of runtime)remaining-=(await stat(resolve(root,path))).size
   const packed=new Set()
   for(const name of ['material-assets','generated/trees']){
    const source=resolve('src/render/'+name+'.ts')
    this.addWatchFile(source)
    const text=await readFile(source,'utf8')
    for(const [url] of text.matchAll(/\/art\/[\w/-]+-(?:colour|diffuse)-[a-f0-9]+\.(?:webp|jpg|png)/g)){
     if(packed.has(url))continue
     const path=resolve('public'+url)
     this.addWatchFile(path)
     const size=(await stat(path)).size
     const existing=await stat(path+'.ktx2').catch(()=>null)
     if(existing){
      remaining-=Math.max(0,existing.size-size)
      if(remaining<0)throw Error('Offline texture sidecars exceed the download allowance')
      packed.add(url)
      continue
     }
     const {data,info}=await sharp(path).ensureAlpha().raw().toBuffer({resolveWithObject:true})
     if(info.channels!==4)throw Error('Expected RGBA for '+url)
     const flip=name==='material-assets'
     const compact=info.width*info.height*4/3>remaining+size
     let bytes=compress(basis,data,info.width,info.height,flip,compact)
     if(!compact&&bytes.length>remaining+size)bytes=compress(basis,data,info.width,info.height,flip,true)
     const extra=Math.max(0,bytes.length-size)
     if(extra>remaining)continue
     this.emitFile({type:'asset',fileName:url.slice(1)+'.ktx2',source:bytes})
     packed.add(url)
     remaining-=extra
    }
   }
   return 'export const packedArt='+JSON.stringify([...packed])+';'
  }
 }
}
