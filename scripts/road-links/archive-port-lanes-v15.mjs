/** Exact geometry receipt for the prior lane widths and all nearby fitted roads.
 * Generated only from the clean published v15 checkout; no licensed pixels. */
import {build} from 'esbuild';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(process.argv[2]??'.'),revision='9afa5471b72a83fd920c2422b980bc071eba961c';
if(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==revision||execFileSync('git',['-C',root,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim())throw Error('Expected exact clean v15 revision');
const b=await build({stdin:{contents:"export {loadWorld} from './src/world/load-world';export {linkPlans} from './src/world/road-links';export {westboundProfile,westboundAt} from './src/world/westbound';",resolveDir:root,loader:'ts'},bundle:true,format:'esm',platform:'node',write:false,logLevel:'silent'});
const {loadWorld,linkPlans,westboundProfile,westboundAt}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
const route=(await loadWorld(async u=>new Response(Uint8Array.from(readFileSync(join(root,'assets/geodata/hope-drive/world',String(u).slice('/world/'.length))))),'hope-preview')).route;
const keys=['x','z','y','nx','nz','tilt','left','right','laneLeft','laneRight','s','u'],scales=[1000,1000,1000,100000,100000,100000,1000,1000,1000,1000,1000,1000];
const groups=linkPlans(route,39800,49100),archive={};
for(const group of groups)for(const link of group.links){
 const bytes=[],prev=Array(keys.length).fill(0);
 for(const row of link.rows)for(let i=0;i<keys.length;i++){const v=Math.round(row[keys[i]]*scales[i]),delta=v-prev[i];prev[i]=v;let q=((delta<<1)^(delta>>31))>>>0;while(q>=128){bytes.push((q&127)|128);q>>>=7;}bytes.push(q);}
 archive[link.spec.id]=[group.spec.id,link.rows.length,Buffer.from(bytes).toString('base64')];
}
const first=39800,last=49100,step=5,main=[];
for(let s=first;s<=last;s+=step){const p=route.sample(s),w=westboundAt(route,s);main.push([p.width,w.width,w.centreM,w.y-p.y].map(v=>Math.round(v*1000)));}
const text='// Generated from '+revision+' by archive-port-lanes-v15.mjs.\n// Cross sections use millimetres, normals and tilt 1e-5, varint delta-packed.\nexport const PORT_LANES_V15_LINKS:Readonly<Record<string,readonly [string,number,string]>>='+JSON.stringify(archive,null,1)+';\nexport const PORT_LANES_V15_MAIN={first:'+first+',last:'+last+',step:'+step+',rows:'+JSON.stringify(main)+'} as const;\n';
writeFileSync(fileURLToPath(new URL('../../src/world/generated/port-lanes-v15.ts',import.meta.url)),text);
console.log({groups:groups.map(g=>g.spec.id),links:Object.keys(archive).length,main:main.length,bytes:text.length});
