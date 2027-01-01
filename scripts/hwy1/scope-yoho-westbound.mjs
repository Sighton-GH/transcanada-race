// Reproduce the local v5 westbound cut adjustment without changing unrelated
// sections or later stretches of the extensive Golden–Banff survey.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {packColumn,unpackColumn,unpackRuns} from '../../src/world/packed-rows.ts';
const [before,candidate,output,archive]=process.argv.slice(2);
if(!before||!candidate||!output||!archive||new Set([before,candidate,output,archive].map(p=>resolve(p))).size!==4)throw Error('Usage: scope-yoho-westbound.mjs BEFORE CANDIDATE OUTPUT ARCHIVE');
const prior=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(prior).digest('hex')!=='e156db05b0c6c0b7d222d296f7900327fb03ef2eb19b5d12db12754bf696f92b')throw Error('Wrong archived v4 westbound baseline');
const parse=text=>{const match=/JSON\.parse\('(.*)'\) as Record/.exec(text);if(!match)throw Error('Missing packed westbound table');return{data:JSON.parse(match[1]),text:match[1]};};
const a=parse(prior),b=parse(next),id='hwy1-golden-banff-dev-v1',first=62770,last=137640,old=a.data[id].find(r=>r.first===first&&r.last===last),regenerated=b.data[id].find(r=>r.first===first&&r.last===last);
if(!old||!regenerated)throw Error('Wrong paired stretch');
const range=[64100,68750],legacy=[64050,68800];
const original={apart:unpackColumn(old.apart,2),lift:unpackColumn(old.lift,2),width:unpackColumn(old.width,1),structure:unpackRuns(old.structure)};
const values=unpackColumn(regenerated.apart,2);if(values.length!==original.apart.length)throw Error('Changed station count');
// The source correction is horizontal only. A new height estimate is not
// inferred from an unrelated regenerated DEM profile. Width and deck tags stay.
old.apart=packColumn(original.apart.map((n,i)=>first+i*10>=range[0]&&first+i*10<=range[1]?values[i]:n),2);
const i0=(legacy[0]-first)/10,i1=(legacy[1]-first)/10+1,cols=Object.fromEntries(Object.entries(original).map(([k,v])=>[k,v.slice(i0,i1)]));
writeFileSync(output,prior.replace(a.text,JSON.stringify(a.data)));
writeFileSync(archive,'// Archived v4 westbound slice used only for Yoho pose migration (OSM ODbL).\nimport type {WestStretch} from "./westbound";\nexport const YOHO_V4_WEST:WestStretch='+JSON.stringify({first:legacy[0],last:legacy[1],...cols,east:[],west:[]})+';\nexport const YOHO_ROUTE_ID="hwy1-golden-banff-dev-v1";\nexport const YOHO_ALIGNMENT_FROM_M=64168.54544435279;\nexport const YOHO_MIGRATION_M=[64100,68750] as const;\n');
