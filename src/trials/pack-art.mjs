// Offline preparation from repository originals. Requires ImageMagick and Basis Universal.
// Decoder distribution is pinned to Babylon 9.38.1 under public/art/ktx2.
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,statSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const base='public/art/ktx2/'
const dependencies=['encoder/basis_encoder.js','encoder/basis_encoder.bin','encoder/pack-worker.js','babylon.ktx2Decoder.js','uastc_astc.wasm','uastc_bc7.wasm','uastc_rgba8_unorm.wasm','uastc_rgba8_srgb.wasm','msc_basis_transcoder.js','msc_basis_transcoder.wasm']
let remaining=3000000-dependencies.reduce((sum,name)=>sum+statSync(base+name).size,0)
const dir=mkdtempSync(join(tmpdir(),'road-art-')),input=join(dir,'source.png'),output=join(dir,'packed.ktx2')
const urls=[]
for(const source of ['material-assets','generated/trees']){
 const text=readFileSync('src/render/'+source+'.ts','utf8')
 for(const [url] of text.matchAll(/\/art\/[\w/-]+-(?:diffuse|colour)-[a-f0-9]+\.(?:jpg|webp|png)/g)){
  const original='public'+url
  execFileSync('magick',[original,'-strip','PNG32:'+input])
  // Material textures are read bottom-up, tree sheets top-down. Compressed GPU blocks
  // bypass the ordinary image upload flip. Keep alpha coverage for cutout sheets.
  const encode=mode=>execFileSync('basisu',['-ktx2',...mode,...(source==='material-assets'?['-y_flip']:[]),'-mipmap','-file',input,'-output_file',output])
  encode(['-uastc','-ktx2_no_zstandard'])
  if(statSync(output).size>remaining+statSync(original).size){
   unlinkSync(output)
   encode(['-q','240'])
  }
  const bytes=readFileSync(output),extra=Math.max(0,bytes.length-statSync(original).size)
  if(extra<=remaining){
   writeFileSync(original+'.ktx2',bytes);urls.push(url);remaining-=extra
  }
  unlinkSync(input);unlinkSync(output)
 }
}
rmdirSync(dir)
writeFileSync('src/render/generated/packed-art.ts','export const packedArt:readonly string[]='+JSON.stringify(urls,null,2)+'\n')
