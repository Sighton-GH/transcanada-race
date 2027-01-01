// Recompute the one reviewed two-carriageway stretch east of Savona,
// preserving all unrelated v6 survey rows and archived heights.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-savona-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='1ca1cdc1fa3120b027ba9aa2c9d5cc6590ba3327b2c3135d6841efe5aa9cda56')throw Error('Wrong archived v6 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-cache-creek-kamloops-dev-v1',first=50240,last=50760;
const i=a.data[id].findIndex(r=>r.first===first&&r.last===last),old=a.data[id][i],regen=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regen)throw Error('Reviewed Savona stretch boundaries changed');
for(const key of ['first','last','width','structure','east','west'])if(JSON.stringify(old[key])!==JSON.stringify(regen[key]))throw Error('Unexpected local width or structure change: '+key);
const archived={...old,apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
a.data[id][i]={...old,apart:regen.apart};
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived v6 westbound profile east of Savona (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const SAVONA_V6_WEST:WestStretch='+JSON.stringify(archived)+';\nexport const SAVONA_ROUTE_ID="hwy1-cache-creek-kamloops-dev-v1";\nexport const SAVONA_ALIGNMENT_FROM_M=49924.096114817716;\nexport const SAVONA_MIGRATION_M=[49880,51070] as const;\n');
