/**
 * Does the live site serve what main holds? (G18) Compares the commit that its build-manifest.json names with this checkout,
 * and a handful of its files with the sums in that manifest.
 *   node scripts/live-check.mjs [site]
 * Cloudflare needs some minutes to build a push, so a site one commit behind is only a fault after GRACE_MINUTES.
 */
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {LIVE_SITE} from './site-metadata.mjs';
export const GRACE_MINUTES=60;
/** What is wrong, or an empty list. `ageMinutes`: how long main has held its commit. */
export function compareLive(manifest,mainSha,ageMinutes){
 if(!manifest||typeof manifest.sourceSha!=='string'||!/^[0-9a-f]{40}$/.test(manifest.sourceSha)||!Array.isArray(manifest.assets)||!manifest.assets.length)return ['the live build-manifest.json is missing or unreadable'];
 const wrong=[];
 if(manifest.sourceSha!==mainSha&&ageMinutes>=GRACE_MINUTES)wrong.push(`the live site was built from ${manifest.sourceSha.slice(0,7)}, but main has held ${mainSha.slice(0,7)} for ${Math.round(ageMinutes)} minutes`);
 if(manifest.dirty)wrong.push('the live site was built from files that are in no commit');
 return wrong;
}
/** A few files to fetch: scripts, styles and road data, which nothing on the way may change. Pages are left out: the host may add to them. */
export function sampleAssets(assets,count=8){
 const fit=assets.filter(a=>/\.(js|css|json|gz|bin|wasm)$/.test(a.path)&&a.bytes<4e6&&!a.path.startsWith('_')).sort((a,b)=>a.sha256<b.sha256?-1:1);
 return fit.slice(0,count);
}
async function main(site){
 const get=async path=>{const reply=await fetch(new URL(path,site),{cache:'no-store',headers:{'accept-encoding':'identity'}});if(!reply.ok)throw new Error(`${path}: HTTP ${reply.status}`);return Buffer.from(await reply.arrayBuffer());};
 const git=(...a)=>execFileSync('git',a,{encoding:'utf8'}).trim(),manifest=JSON.parse(await get('build-manifest.json'));
 const wrong=compareLive(manifest,git('rev-parse','HEAD'),(Date.now()/1000-Number(git('log','-1','--format=%ct')))/60);
 for(const asset of sampleAssets(manifest.assets??[])){const sum=createHash('sha256').update(await get(asset.path)).digest('hex');if(sum!==asset.sha256)wrong.push(`${asset.path} differs from the manifest`);}
 console.log(JSON.stringify({site:String(site),live:manifest.sourceSha,buildHash:manifest.buildHash,wrong},null,1));
 if(wrong.length)process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv[2]??LIVE_SITE);
