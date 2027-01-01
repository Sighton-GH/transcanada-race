// Preserve the previously reviewed westbound geography everywhere; only
// the generated three-through-lane width column changes at Port Mann.
// Usage: node scripts/hwy1/scope-port-mann-westbound-width.mjs BEFORE FULL_CANDIDATE OUTPUT
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {unpackColumn} from '../../src/world/packed-rows.ts';
const [before,candidate,output]=process.argv.slice(2);
if(!before||!candidate||!output||new Set([before,candidate,output].map(p=>resolve(p))).size!==3)throw Error('Provide distinct archived, regenerated and output paths');
const old=readFileSync(before,'utf8'),next=readFileSync(candidate,'utf8');
if(createHash('sha256').update(old).digest('hex')!=='fd76ff6a850db3a063e16db488924538ea324ab1a018a79e66def0fc2037c82f')throw Error('Wrong archived v11 westbound source');
const parse=t=>{const m=/JSON\.parse\('(.*)'\) as Record/.exec(t);if(!m)throw Error('Missing packed westbound table');return {text:m[1],data:JSON.parse(m[1])};};
const a=parse(old),b=parse(next),id='nrn-bc-hope-offline-v1';
if(a.data[id].length!==1||b.data[id].length!==1)throw Error('Port Mann requires the single Hope stretch');
const x=a.data[id][0],y=b.data[id][0];
for(const k of ['first','last','east','west','structure'])if(JSON.stringify(x[k])!==JSON.stringify(y[k]))throw Error('Unexpected source change '+k);
const u=unpackColumn(x.width,1),v=unpackColumn(y.width,1);if(u.length!==v.length)throw Error('Changed station count');
let changed=0;
for(let i=0;i<u.length;i++)if(u[i]!==v[i]){const s=x.first+i*10;if(s<44300||s>46800)throw Error('Unrelated width change '+s);changed++;}
if(!changed)throw Error('Missing Port Mann width correction');
x.width=y.width;writeFileSync(output,old.replace(a.text,JSON.stringify(a.data)));console.log('Changed only '+changed+' scoped westbound width rows');
