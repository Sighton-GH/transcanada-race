// Recompute the one reviewed two-carriageway stretch west of Rogers Pass,
// preserving all unrelated v5 survey rows and archived heights.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-west-pass-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='d058cbe3566fbbc80740dadbc575b5df444977635f0194f49b6cf4319a3725e3')throw Error('Wrong archived v5 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-revelstoke-golden-dev-v1',first=39640,last=41850;
const i=a.data[id].findIndex(r=>r.first===first&&r.last===last),old=a.data[id][i],regen=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regen)throw Error('Reviewed western stretch boundaries changed');
for(const key of ['first','last','width','structure','east','west'])if(JSON.stringify(old[key])!==JSON.stringify(regen[key]))throw Error('Unexpected local width or structure change: '+key);
const archived={...old,apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
a.data[id][i]={...old,apart:regen.apart};
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived v5 westbound profile west of Rogers Pass (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const WEST_PASS_V5_WEST:WestStretch='+JSON.stringify(archived)+';\nexport const WEST_PASS_ROUTE_ID="hwy1-revelstoke-golden-dev-v1";\nexport const WEST_PASS_ALIGNMENT_FROM_M=39345.89200289603;\nexport const WEST_PASS_MIGRATION_M=[39300,42340] as const;\n');
