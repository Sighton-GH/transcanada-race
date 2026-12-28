import {parseArgs} from 'node:util';
import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync} from 'node:fs';
import {relative,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const {values}=parseArgs({options:{reference:{type:'string'},route:{type:'string'},restart:{type:'boolean'}}});
if(!values.route)throw Error('Supply --route tools/legs/highway-1.json or a route description');
process.env.TCR_ROUTE=relative(process.cwd(),resolve(values.route));
const {config,legsFile,legName,routeSpec}=await import('./route-input.mjs');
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
  node('surroundings/build-surroundings',...(config.extract?['--extract',config.extract]:[])),
  node('surroundings/fit-land','keep'),
  node('road-links','build'),['links'],node('road-places','build'),
  node('surroundings/fit-land','build'),
  ['python3','scripts/water/profiles.py'],
  ...(values.reference?[['parity',resolve(values.reference)]]:[]),
  [process.platform==='win32'?'npm.cmd':'npm','run','audit:map']
];
const hash=createHash('sha256').update(JSON.stringify([config,routeSpec,steps]));
for(const path of [import.meta.filename,'scripts/synthetic-leg.mjs','scripts/route-registry.mjs','scripts/route-input.mjs',
  ...steps.filter(([cmd])=>cmd===process.execPath||cmd==='python3').map(([,path])=>path),
  ...(config.synthetic?[]:[config.inventory,config.roads,config.extract,config.forestExtract,config.layout,config.structureSurvey?.source,...Object.values(config.signs??{}),routeSpec.survey,...routeSpec.legs.map(l=>l.world+'/route-manifest.json'),...(config.roadside??[])])]){
  if(path&&existsSync(path))hash.update(readFileSync(path));
}
const digest=hash.digest('hex');
const dir='node_modules/.cache/make-leg',state=dir+'/current.json';
mkdirSync(dir,{recursive:true});
const old=!values.restart&&existsSync(state)?JSON.parse(readFileSync(state,'utf8')):null;
const start=old?.digest===digest&&old.next<steps.length?old.next:0;
function activate(){
  writeRules();writeSites();writeInventory();
  const symbol=legName.replace(/[^a-zA-Z0-9]+/g,'_').toUpperCase();
  writeFileSync('src/race/generated/active-route.ts',`export {${symbol} as ACTIVE_LEGS} from './${legName}';\n`);
  writeFileSync('src/world/generated/region-ends.ts',`export const regionEndsKm:readonly number[]=${JSON.stringify(config.regionEndsKm)};\nexport const joinedId=${JSON.stringify(config.routeId??legName)};\nexport const regionNames:readonly string[]=${JSON.stringify(config.regions)};\n`);
}
for(let i=start;i<steps.length;i++){
  const [cmd,...args]=steps[i];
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
  else execFileSync(cmd,args,{stdio:'inherit',env:process.env});
  writeFileSync(state+'.next',JSON.stringify({digest,next:i+1}));
  renameSync(state+'.next',state);
}
