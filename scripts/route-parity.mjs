import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
/** Content manifests for a trusted reference checkout and new generation.
 * Ignore file mtimes, directory order and differences in JSON spacing. */
export function inventory(root,paths){
 const out={};
 for(const folder of paths){
   for(const f of readdirSync(join(root,folder),{recursive:true,withFileTypes:true})){
     if(!f.isFile()||!/(?:\.json|\.bin|\.ts|\.gz)$/.test(f.name))continue;
     const path=join(f.parentPath,f.name),key=path.slice(join(root,'.').replace(/\/$/,'').length+1);
     const data=readFileSync(path);
     out[key]=createHash('sha256').update(f.name.endsWith('.json')?JSON.stringify(JSON.parse(data)):data).digest('hex');
   }
 }
 return out;
}
export function differences(before,after){
 return [...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>before[k]!==after[k]).sort();
}
