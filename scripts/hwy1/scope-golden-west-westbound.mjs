// Recompute the one reviewed two-carriageway stretch west of Golden,
// preserving all unrelated v7 survey rows and archived heights.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-golden-west-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='4dc2b5a8d7a00b5d64e2c713a2827e3eb245e96d7b83b776ec347700c353d9dc')throw Error('Wrong archived v7 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-revelstoke-golden-dev-v1',first=119500,last=125360;
const i=a.data[id].findIndex(r=>r.first===first&&r.last===last),old=a.data[id][i],regen=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regen)throw Error('Reviewed Golden west stretch boundaries changed');
for(const key of ['first','last','width','structure','east','west'])if(JSON.stringify(old[key])!==JSON.stringify(regen[key]))throw Error('Unexpected local width or structure change: '+key);
const archived={...old,apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
const x=unpackColumn(old.apart,2),y=unpackColumn(regen.apart,2);
if(x.some((v,j)=>v!==y[j]&&(first+j*10<123350||first+j*10>124400)))throw Error('Unexpected off-stitch separation change');
a.data[id][i]={...old,apart:regen.apart};
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived v7 westbound profile west of Golden (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const GOLDEN_WEST_V7_WEST:WestStretch='+JSON.stringify(archived)+';\nexport const GOLDEN_WEST_ROUTE_ID="hwy1-revelstoke-golden-dev-v1";\nexport const GOLDEN_WEST_ALIGNMENT_FROM_M=117651.92777379401;\nexport const GOLDEN_WEST_MIGRATION_M=[123350,124400] as const;\n');
