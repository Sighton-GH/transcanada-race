// Preserve the exact v3 westbound survey outside the reviewed Rogers Pass stretch.
// The full generator can vary unrelated rows, and old saves use the archived lane.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-rogers-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='ee79d533c117f52a2684c834b0b8415181534198ee1493cf69b131f86fdd3bae')throw Error('Wrong archived v3 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-revelstoke-golden-dev-v1',first=71300,last=73400;
const i=a.data[id].findIndex(r=>r.first===first&&r.last===last),old=a.data[id][i],regenerated=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regenerated)throw Error('Wrong local stretch');
for(const key of ['first','last','width','structure','lift'])if(JSON.stringify(old[key])!==JSON.stringify(regenerated[key]))throw Error('Unexpected width, grade or structure change: '+key);
const archived={...old,apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
a.data[id][i]=regenerated;
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived Rogers Pass westbound profile from geometry v3 (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const ROGERS_V3_WEST:WestStretch='+JSON.stringify(archived)+';\nexport const ROGERS_ROUTE_ID="hwy1-revelstoke-golden-dev-v1";\nexport const ROGERS_ALIGNMENT_FROM_M=70795.69690971341;\nexport const ROGERS_MIGRATION_M=[70750,73800] as const;\n');
