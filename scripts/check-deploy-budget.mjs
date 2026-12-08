import {readdir,readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {externalRuntimeReferences} from './runtime-references.mjs';
const outDir=process.env.TCR_BROWSER_DIST??'dist';
async function walk(dir){const a=[];for(const d of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,d.name);if(d.isDirectory())a.push(...await walk(p));else a.push(p);}return a;}
const files=await walk(outDir),sizes=await Promise.all(files.map(async p=>({path:p,bytes:(await stat(p)).size})));
const issues=[];if(files.length>18000)issues.push('More than 18,000 static files');if(sizes.some(f=>f.bytes>24*1024**2))issues.push('Asset larger than 24 MiB');
const manifest=JSON.parse(await readFile(path.join(outDir,'build-manifest.json'),'utf8'));
for(const a of manifest.assets){const bytes=await readFile(path.join(outDir,a.path));if(bytes.length!==a.bytes||createHash('sha256').update(bytes).digest('hex')!==a.sha256)issues.push('Integrity failure: '+a.path);}
if(sizes.reduce((n,f)=>n+f.bytes,0)>4*1024**3)issues.push('Project target of 4 GiB exceeded');
const cfg=JSON.parse((await readFile('wrangler.jsonc','utf8')).replace(/^\s*\/\/.*$/gm,''));
if(cfg.main||cfg.r2_buckets||cfg.d1_databases||cfg.kv_namespaces||cfg.assets?.run_worker_first)issues.push('Unexpected dynamic or billed runtime service');
for(const a of files.filter(p=>/\.(html|css|js)$/.test(p)&&!p.endsWith('.map'))){const t=await readFile(a,'utf8');for(const url of externalRuntimeReferences(t))issues.push('Remote runtime dependency: '+a+' '+url);}
const report={status:issues.length?'FAIL':'PASS',scope:'Static artifact budget and integrity only; not cloud deployment or full-route acceptance',files:files.length,totalBytes:sizes.reduce((n,f)=>n+f.bytes,0),largest:sizes.sort((a,b)=>b.bytes-a.bytes).slice(0,4),buildHash:manifest.buildHash,issues};
console.log(JSON.stringify(report,null,2));if(issues.length)process.exitCode=1;
