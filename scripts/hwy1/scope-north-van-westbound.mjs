// Reproducible, deliberately one-time splice of the regenerated westbound survey.
// Input 1 is the exact archived v2 source; input 2 is the full generator output
// after adding the North Vancouver alignment. Never apply an unscoped regeneration
// to older poses or other road sections as part of this change.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {packColumn,unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,legacyOutput]=process.argv.slice(2);
if(!before||!candidate||!output||!legacyOutput||new Set([before,candidate,output,legacyOutput].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-north-van-westbound.mjs BEFORE CANDIDATE OUTPUT LEGACY_OUTPUT');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='54162d2f0375f478a0deecf27a3c7715d483b001b0fdbb8c039c1104e59574a0')throw Error('Wrong archived v2 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return {data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='nrn-bc-hope-offline-v1',old=a.data[id][0],regenerated=b.data[id][0],range=[19550,21810],legacy=[19500,21840];
for(const key of ['first','last','east','west','width','structure'])if(JSON.stringify(old[key])!==JSON.stringify(regenerated[key]))throw Error('Unexpected local metadata change: '+key);
const original={apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
for(const k of ['apart','lift']){
 const values=unpackColumn(regenerated[k],2);
 if(values.length!==original[k].length)throw Error('Changed station count');
 old[k]=packColumn(original[k].map((n,i)=>old.first+i*10>=range[0]&&old.first+i*10<=range[1]?values[i]:n),2);
}
const i0=(legacy[0]-old.first)/10,i1=(legacy[1]-old.first)/10+1,cols=Object.fromEntries(Object.entries(original).map(([k,v])=>[k,v.slice(i0,i1)]));
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(legacyOutput,'// Archived local profile from 01ed41f3709a7159368071cfbb4986ca863d9956 (OSM ODbL).\n// Used solely to relocate v2 saves when the 19.6–21.75 km alignment changes.\nimport type {WestStretch} from "./westbound";\nexport const NORTH_VAN_V2_WEST:WestStretch='+JSON.stringify({first:legacy[0],last:legacy[1],...cols,east:[],west:[]})+';\nexport const NORTH_VAN_MIGRATION_M=[19520,21820] as const;\n');
