/* global Response */
// Drives a made road by itself, at each speed and in both directions. The map maker starts it in the checkout it built the road in:
//   TCR_ROUTE=<its map.json> node scripts/drive-map.mjs --out drives.json [--speeds 60,100,140,200] [--directions forward,reverse]
import {legsFile} from './route-input.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {parseArgs} from 'node:util';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const {values}=parseArgs({options:{out:{type:'string',default:'drives.json'},speeds:{type:'string',default:'60,100,140,200'},directions:{type:'string',default:'forward,reverse'}}});
const root=process.cwd(),{build}=createRequire(join(root,'package.json'))('esbuild');
const folder=join(root,'node_modules/.cache/drive-map-'+process.pid),file=join(folder,'drive.mjs');mkdirSync(folder,{recursive:true});
await build({stdin:{contents:"export {drive} from './scripts/map-maker/drive';export {loadRaceWorld} from './src/world/race-world';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',external:['@dimforge/*'],outfile:file,logLevel:'error',define:{'import.meta.env':'{}'}});
const legs=JSON.parse(readFileSync(legsFile,'utf8')).legs.map(l=>({prefix:l.servedAt,folder:l.world})).sort((a,b)=>b.prefix.length-a.prefix.length);
globalThis.fetch=async input=>{const path=String(input?.url??input),leg=legs.find(l=>path.startsWith(l.prefix));return new Response(Uint8Array.from(readFileSync(join(leg.folder,path.slice(leg.prefix.length)))));};
const m=await import(pathToFileURL(file).href),race=await m.loadRaceWorld(globalThis.fetch),rows=[];
for(const direction of values.directions.split(','))for(const speed of values.speeds.split(',').map(Number)){
  const began=performance.now(),row=await m.drive(race,speed,direction==='reverse');
  rows.push(row);console.error('Autopilot',speed,direction,row.reason,row.events.length,'events',((performance.now()-began)/1000).toFixed(0),'s');
}
writeFileSync(values.out,JSON.stringify(rows));
process.exit(0);
