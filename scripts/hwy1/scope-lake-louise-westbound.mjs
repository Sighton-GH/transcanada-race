// Refit the two newly reviewed eastbound gaps near Lake Louise. Preserve the
// other rows and archive the exact previous v9 westbound profile for saves.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {packColumn,packRuns,unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
import {alignments} from '../../src/world/generated/alignments.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-lake-louise-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='a81c85336d989894a936c1825b09c5581aa9d0261234849fba4a98ae7faecd2a')throw Error('Wrong archived v9 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing westbound data');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-golden-banff-dev-v1',first=62770,last=137640;
const i=a.data[id].findIndex(r=>r.first===first&&r.last===last),old=a.data[id][i],regen=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regen)throw Error('Reviewed Bow Valley stretch boundaries changed');
const patches=alignments[id].filter(p=>p.rows.some(r=>[1028559017,53026839,269994566].includes(r[2])));
if(patches.length!==2)throw Error('Missing or overlapping Lake Louise directed corrections');
// Extra 200m covers blend and the west-profile smoothing; limits are derived
// from the exact new patches, not duplicated chainage constants.
const ranges=patches.map(p=>[Math.floor((p.from-200)/10)*10,Math.ceil((p.to+200)/10)*10]);
const inside=s=>ranges.some(([lo,hi])=>s>=lo&&s<=hi);
const oldRows={apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
const newRows={apart:unpackColumn(regen.apart,2),lift:unpackColumn(regen.lift,2),width:unpackColumn(regen.width,1),structure:unpackRuns(regen.structure)};
const combined={...old},stats={};
for(const key of Object.keys(oldRows)){
 const x=oldRows[key],y=newRows[key];if(x.length!==y.length)throw Error('Changed west profile length: '+key);
 const z=x.map((v,j)=>inside(first+j*10)?y[j]:v),errors=z.map((v,j)=>Math.abs(v-x[j]));
 stats[key]={changed:errors.filter(Boolean).length,max:Math.max(...errors),edges:ranges.map(([lo,hi])=>[z[(lo-first)/10]-x[(lo-first)/10],z[(hi-first)/10]-x[(hi-first)/10]])};
 if((key==='width'||key==='structure')&&stats[key].changed)throw Error('Unexpected mapped lane or structure change: '+key);
 if(stats[key].edges.some(pair=>pair.some(Boolean)))throw Error('Discontinuous refit at scoped boundary: '+key);
 combined[key]=key==='structure'?packRuns(z):packColumn(z,key==='width'?1:2);
}
const clip=(spans,lo,hi)=>spans.flatMap(s=>s.from<hi&&s.to>lo?[{...s,from:Math.max(lo,s.from),to:Math.min(hi,s.to)}]:[]);
for(const key of ['east','west']){
 let out=[],at=0;
 for(const [lo,hi] of ranges){out.push(...clip(old[key],at,lo-first),...clip(regen[key],lo-first,hi-first));at=hi-first;}
 out.push(...clip(old[key],at,last-first+10));
 const merged=[];for(const s of out){const p=merged.at(-1);if(p&&p.to===s.from&&p.way===s.way&&p.kind===s.kind)p.to=s.to;else merged.push(s);}
 combined[key]=merged;
}
a.data[id][i]=combined;
const archiveFirst=ranges[0][0]-300,archiveLast=ranges.at(-1)[1]+300,ix=(archiveFirst-first)/10,jx=(archiveLast-first)/10;
if(ix<0||jx>=oldRows.apart.length)throw Error('Archive exceeds source stretch');
const oldSlice={first:archiveFirst,last:archiveLast,...Object.fromEntries(Object.entries(oldRows).map(([k,v])=>[k,v.slice(ix,jx+1)])),east:clip(old.east,archiveFirst-first,archiveLast-first+10).map(s=>({...s,from:s.from-archiveFirst+first,to:s.to-archiveFirst+first})),west:clip(old.west,archiveFirst-first,archiveLast-first+10).map(s=>({...s,from:s.from-archiveFirst+first,to:s.to-archiveFirst+first}))};
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived v9 westbound profile near Lake Louise (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const LAKE_LOUISE_V9_WEST:WestStretch='+JSON.stringify(oldSlice)+';\nexport const LAKE_LOUISE_ROUTE_ID='+JSON.stringify(id)+';\nexport const LAKE_LOUISE_ALIGNMENT_FROM_M='+JSON.stringify(patches.map(p=>p.from))+' as const;\nexport const LAKE_LOUISE_MIGRATION_M='+JSON.stringify(ranges)+' as const;\n');
console.log(JSON.stringify({ranges,archive:[archiveFirst,archiveLast],stats},null,2));
