/** Offline review matrix. One isolated process per trial resets route caches.
 * Keep every result even if an earlier combination has faults. */
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {routeSpec} from './route-input.mjs';

const dir=mkdtempSync('audit-pack4-');
const results=[];
const variants=[''];
for(let i=0;i<12;i++){
 const select=list=>list[i%list.length];
 variants.push(['water:'+select('abcdefghij'),'junction:'+select('abc'),
   'ground:'+select('abc'),'buildings:'+select('bca'),'density:'+select('abcdef'),
   'tiles:'+select('abc'),'streets:a','farms:a','protection:a','review:a'].join(','));
}
for(const ground of 'abc')for(const density of 'abcdef'){
 variants.push('water:j,junction:a,ground:'+ground+',density:'+density+
  ',streets:a,buildings:b,protection:a,farms:a,tiles:b,review:a');
}
console.log('Review files in',dir);
for(const trial of new Set(variants)){
 const prefix=join(dir,String(results.length).padStart(2,'0')+'-');
 const run=spawnSync(process.execPath,['scripts/audit-map.mjs','--trial',trial],
   {stdio:'inherit',env:{...process.env,TCR_AUDIT_PREFIX:prefix}});
 const entry={trial,prefix,status:run.status};
 try{
   if(run.error)throw run.error;
   const issues=JSON.parse(readFileSync(prefix+'audit-map.json','utf8'));
   const {legs}=JSON.parse(readFileSync(prefix+'audit-water.json','utf8'));
   entry.legs=routeSpec.legs.map(({routeId})=>{
     const coverage=legs[routeId];
     if(!coverage?.tiles)throw Error('No coverage for '+routeId);
     const counts={};
     for(const issue of issues)if(issue.leg===routeId)counts[issue.fault]=(counts[issue.fault]??0)+1;
     return {routeId,...coverage,counts};
   });
   if(issues.length||run.status!==0)process.exitCode=1;
 }catch(error){
   entry.error=String(error);
   process.exitCode=1;
 }
 results.push(entry);
 writeFileSync(join(dir,'summary.json'),JSON.stringify(results,null,2));
}
