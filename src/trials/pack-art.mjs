// Offline preparation from repository originals. Requires ImageMagick and Basis Universal.
// Put Babylon's matching self-hosted KTX2 decoder distribution in public/art/ktx2 first.
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,statSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const base='public/art/ktx2/'
const dependencies=['babylon.ktx2Decoder.js','uastc_astc.wasm','uastc_bc7.wasm','uastc_rgba8_unorm.wasm','uastc_rgba8_srgb.wasm','msc_basis_transcoder.js','msc_basis_transcoder.wasm']
let remaining=3000000-dependencies.reduce((sum,name)=>sum+statSync(base+name).size,0)
const dir=mkdtempSync(join(tmpdir(),'road-art-')),input=join(dir,'source.png'),output=join(dir,'packed.ktx2')
const urls=[]
for(const source of ['material-assets','generated/trees']){
 const text=readFileSync('src/render/'+source+'.ts','utf8')
 for(const [url] of text.matchAll(/\/art\/[\w/-]+-(?:diffuse|colour)-[a-f0-9]+\.(?:jpg|webp|png)/g)){
  const original='public'+url
  execFileSync('magick',[original,'-strip','PNG32:'+input])
  execFileSync('basisu',['-ktx2','-uastc','-ktx2_no_zstandard','-mipmap','-file',input,'-output_file',output])
  const bytes=readFileSync(output),extra=Math.max(0,bytes.length-statSync(original).size)
  if(extra<=remaining){
   writeFileSync(original+'.ktx2',bytes);urls.push(url);remaining-=extra
  }
  unlinkSync(input);unlinkSync(output)
 }
}
rmdirSync(dir)
writeFileSync('src/render/generated/packed-art.ts','export const packedArt:readonly string[]='+JSON.stringify(urls,null,2)+'\n')
