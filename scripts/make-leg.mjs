/* global performance */
import {checkLegs} from './leg-guard.mjs';
import {parseArgs} from 'node:util';
import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync} from 'node:fs';
import {relative,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const {values}=parseArgs({options:{/** Build everything again in a copy and compare: the tools must give the stored route. */check:{type:'boolean'},/** Leave the map check out, which takes longer than all the rest. */'no-audit':{type:'boolean'},reference:{type:'string'},route:{type:'string'},restart:{type:'boolean'}}});
if(!values.route)throw Error('Supply --route tools/legs/highway-1.json or a route description');
process.env.TCR_ROUTE=relative(process.cwd(),resolve(values.route));
const {config,legsFile,legName,routeSpec}=await import('./route-input.mjs');
if(values.check){checkLegs(routeSpec.legs,values.route);process.exit(0);}
if(!/^[a-z][a-z0-9_-]*$/i.test(legName)||!routeSpec.legs.length)throw Error('Invalid leg list');
for(const l of routeSpec.legs)if(!l.routeId||!l.world||!l.servedAt)throw Error('Missing package metadata for '+l.id);
if(!config.regionEndsKm?.every((n,i,a)=>Number.isFinite(n)&&n>(a[i-1]??0)))throw Error('Expected increasing region boundaries');
if(config.regions?.length!==config.regionEndsKm.length+1)throw Error('Supply a region for each distance band');
for(const key of ['id','routeId','world','servedAt']){
  const values=new Set();
  for(const leg of routeSpec.legs){
    if(!leg[key]||values.has(leg[key]))throw Error('Missing or duplicate '+key+' on '+leg.id);
    values.add(leg[key]);
  }
}
const {roadModule}=await import('./route-input.mjs');
if(new Set(routeSpec.legs.map(roadModule)).size!==routeSpec.legs.length)throw Error('Duplicate road module. Set roadModule on each leg.');
// Inputs too large for the repository, by the checksum they had when the route was made. Without them the mapped land already in
// the packages stays: compiling it from the narrower answers in the repository would take railways, streets and wires away.
const offline=Object.entries(config.offline??{}),missing=offline.filter(([path])=>!existsSync(path)).map(([path])=>path);
for(const [path,sha] of offline)if(!missing.includes(path)&&createHash('sha256').update(readFileSync(path)).digest('hex')!==sha)
  throw Error(path+' is not the file this route was made from. Put the original there, or write the new checksum into '+values.route);
const landStays=missing.length>0&&routeSpec.legs.every(l=>existsSync(l.world+'/land'));
if(missing.length&&!landStays)throw Error('Missing input: '+missing.join(', '));
if(landStays)console.log('Kept as it is: the mapped land. To compile it again, supply '+missing.join(' and '));
const {writeRules,registry,writeSites,writeInventory}=await import('./route-registry.mjs');
const node=(script,...args)=>[process.execPath,'scripts/'+script+'.mjs',...args];
const steps=[
  ...(config.synthetic?[['synthetic']]:[]),
  node('race-legs','build',legsFile),
  ['activate'],
  node('route-protection'),
  ...(config.signs?[node('highway-signs','build')]:[]),
  ...(config.structureSurvey?[node('east-structures','build')]:[]),
  ...(config.snowSheds?[node('pass-structures','build')]:[]),
  ...(config.roadside??[]).map(path=>node('osm/build-roadside','build',path)),
  ['roadside'],
  // Only cells straight from the map are kept as mapped: those in the packages are fitted to the road already.
  ...(landStays?[]:[node('surroundings/build-surroundings',...(config.extract?['--extract',config.extract]:[]),...(config.roadsideExtract?['--roadside',config.roadsideExtract]:[])),node('surroundings/fit-land','keep')]),
  node('road-links','build'),['links'],node('road-places','build'),
  node('surroundings/fit-land','build'),
  ['python3','scripts/water/profiles.py'],
  ...(values.reference?[['parity',resolve(values.reference)]]:[]),
  ...(values['no-audit']?[]:[[process.platform==='win32'?'npm.cmd':'npm','run','audit:map']])
];
const hash=createHash('sha256').update(JSON.stringify([config,routeSpec,steps.map(([cmd,...args])=>[cmd===process.execPath?'node':cmd,...args])]));
for(const path of [import.meta.filename,'scripts/water/continuity.py','scripts/leg-guard.mjs','scripts/surroundings/civic.mjs','scripts/synthetic-leg.mjs','scripts/route-registry.mjs','scripts/route-input.mjs',
  ...steps.filter(([cmd])=>cmd===process.execPath||cmd==='python3').map(([,path])=>path),
  ...(config.synthetic?[]:[config.inventory,config.roads,config.extract,config.roadsideExtract,config.forestExtract,config.furniture,config.layout,config.structureSurvey?.source,...Object.values(config.signs??{}),routeSpec.survey,...routeSpec.legs.map(l=>l.world+'/route-manifest.json'),...(config.roadside??[])])]){
  if(path&&existsSync(path))hash.update(readFileSync(path));
}
const digest=hash.digest('hex');
const dir='node_modules/.cache/make-leg',state=dir+'/current.json';
mkdirSync(dir,{recursive:true});
// A step may be left out only while what the steps before it wrote still stands: another route or a clean checkout replaces it.
const active=['src/race/generated/active-route.ts',`src/race/generated/${legName}.ts`,'scripts/road-links/active-rules.ts',
  ...['region-ends','route-sites','active-inventory','active-roadside','active-links','land-cells'].map(name=>`src/world/generated/${name}.ts`)];
const written=()=>{const all=createHash('sha256');for(const path of active)all.update(path).update(existsSync(path)?readFileSync(path):'');return all.digest('hex');};
const old=!values.restart&&existsSync(state)?JSON.parse(readFileSync(state,'utf8')):null;
const same=old?.digest===digest&&old.next<steps.length,start=same&&old.written===written()?old.next:0;
if(start)console.log('Going on at step',start+1,'of',steps.length);
else if(same)console.log('What the earlier steps wrote has been replaced since: starting over');
function activate(){
  writeRules();writeSites();writeInventory();
  const symbol=legName.replace(/[^a-zA-Z0-9]+/g,'_').toUpperCase();
  writeFileSync('src/race/generated/active-route.ts',`export {${symbol} as ACTIVE_LEGS} from './${legName}';\n`);
  writeFileSync('src/world/generated/region-ends.ts',`export const regionEndsKm:readonly number[]=${JSON.stringify(config.regionEndsKm)};\nexport const joinedId=${JSON.stringify(config.routeId??legName)};\nexport const regionNames:readonly string[]=${JSON.stringify(config.regions)};\n`);
}
for(let i=start;i<steps.length;i++){
  const [cmd,...args]=steps[i];
  const started=performance.now();
  console.log(i+1,steps.length,cmd,...args);
  if(cmd==='parity'){
    const {inventory,differences}=await import('./route-parity.mjs');
    const paths=[...routeSpec.legs.map(l=>l.world),'src/world/generated/road-links'];
    const errors=differences(inventory(args[0],paths),inventory(process.cwd(),paths));
    if(errors.length)throw Error('Reference package differences: '+errors.join(', '));
  }
  else if(cmd==='synthetic')(await import('./synthetic-leg.mjs')).writeSynthetic(routeSpec);
  else if(cmd==='activate')activate();
  else if(cmd==='links'||cmd==='roadside')registry(cmd);
  else try{execFileSync(cmd,args,{stdio:'inherit',env:process.env});}catch(error){
    if(!error.status)throw error;
    console.error(args.includes('audit:map')?'The route is built, and the map check above found faults in it. They are listed in audit-map.json.'
      :`Step ${i+1} of ${steps.length} stopped. Run the same command again once its cause is gone: it goes on from there.`);
    process.exit(1);
  }
  console.log(JSON.stringify({step:i+1,task:args[0]??cmd,elapsedMs:Math.round(performance.now()-started),result:'completed',omitted:cmd==='activate'&&landStays?missing.map(path=>({path,reason:'source missing, keeping stored land'})):[]}));
  writeFileSync(state+'.next',JSON.stringify({digest,next:i+1,written:written()}));
  renameSync(state+'.next',state);
}
