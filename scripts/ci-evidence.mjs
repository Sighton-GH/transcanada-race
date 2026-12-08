// Free workflow logs carry a bounded copy of evidence; no paid artifact/cache storage is enabled.
import {readdir,readFile,stat} from 'node:fs/promises';
import {join,relative} from 'node:path';
import {createHash} from 'node:crypto';
async function walk(dir){const out=[];try{for(const entry of await readdir(dir,{withFileTypes:true})){const p=join(dir,entry.name);if(entry.isDirectory())out.push(...await walk(p));else out.push(p);}}catch(error){if(error.code!=='ENOENT')throw error;}return out;}
const files=['dist/build-manifest.json',...await walk('test-results')].filter(p=>/\.(json|jpg|png|md|tcrreplay)$/.test(p));
let budget=12*1024*1024;
for(const path of files){const size=(await stat(path)).size;if(size>2*1024*1024||size>budget){console.log('TCR_EVIDENCE_SKIPPED '+JSON.stringify({path,size,reason:'bounded-log-budget'}));continue;}budget-=size;const bytes=await readFile(path),b64=bytes.toString('base64');console.log('TCR_EVIDENCE_BEGIN '+JSON.stringify({path:relative('.',path),bytes:size,sha256:createHash('sha256').update(bytes).digest('hex')}));for(let i=0;i<b64.length;i+=4096)console.log('TCR_EVIDENCE_DATA '+b64.slice(i,i+4096));console.log('TCR_EVIDENCE_END');}
