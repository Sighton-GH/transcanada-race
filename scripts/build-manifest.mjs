import {createHash} from 'node:crypto';
import {readdir,readFile,writeFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {addRouteHeaders} from './route-headers.mjs';
async function walk(dir){const out=[];for(const d of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())out.push(...await walk(p));else out.push(p);}return out;}
const outDir=process.env.TCR_BROWSER_DIST??'dist';
await addRouteHeaders(outDir);
const files=(await walk(outDir)).filter(p=>p!==path.join(outDir,'build-manifest.json')).sort();
const assets=await Promise.all(files.map(async p=>({path:path.relative(outDir,p).split(path.sep).join('/'),bytes:(await stat(p)).size,sha256:createHash('sha256').update(await readFile(p)).digest('hex')})));
const sourceSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const dirty=execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim().length>0;
const buildHash=createHash('sha256').update(JSON.stringify(assets)).digest('hex');
await writeFile(path.join(outDir,'build-manifest.json'),JSON.stringify({schemaVersion:1,sourceSha,dirty,buildHash,assets},null,2)+'\n');
console.log(JSON.stringify({sourceSha,dirty,buildHash,files:assets.length,bytes:assets.reduce((s,f)=>s+f.bytes,0)},null,2));
