import {writeFileSync} from 'node:fs';
import {basename} from 'node:path';
import {routeSpec,config,roadModule,json} from './route-input.mjs';

export function writeRules(){
  const keys=['mainRefs','mainClasses','mainWays','medianApproaches','excludedTunnels','flyoverStarts'];
  const rules=Object.fromEntries(keys.map(key=>[key,config[key]??[]]));
  rules.historicAlignments=config.historicAlignments??{};
  if(!rules.mainClasses.length||!rules.mainRefs.length||!config.roads)throw Error('Missing road source, classes or references');
  const type=keys.map((key,i)=>key+':'+(i<2?'string':'number')+'[]').join(';');
  writeFileSync('scripts/road-links/active-rules.ts',
    'const rules:{'+type+';historicAlignments:Record<string,number[][]>}='+JSON.stringify(rules)+';\nexport default rules;\n');
}
export function registry(name){
  const parts=name==='links'?routeSpec.legs.map(leg=>['LINKS','road-links/'+roadModule(leg)]):
    (config.roadside??[]).map(path=>{
      const module=basename(json(path).generatedModule,'.ts');
      if(!/^[a-z][a-z0-9_-]*$/i.test(module))throw Error('Invalid roadside module');
      return [module.replace(/[^a-zA-Z0-9]+/g,'_').toUpperCase(),module];
    });
  const imports=parts.map(([symbol,path],i)=>`import {${symbol} as part${i}} from './${path}';`);
  const type=parts.length?'':":readonly import('../osm-roadside').OsmRoadsideIndex[]";
  writeFileSync('src/world/generated/active-'+name+'.ts',imports.join('\n')+'\nexport const '+name+type+'=['+parts.map((_,i)=>'part'+i).join(',')+'];\n');
}

export function writeSites(){
  const source=config.sitesModule;
  if(source&&!/^[a-z0-9_-]+$/i.test(source))throw Error('Invalid site inventory module');
  const layout={towns:[],shoulderLots:[],halfWidths:{},scale:-1,noBuilding:-1,legacyMemorials:false,...(config.layout?json(config.layout):{})};
  if(layout.towns.some(t=>t.length!==7||!t.slice(1).every(Number.isFinite)))throw Error('Bad town geometry');
  const siteData=source?"export {SITES,LANES} from '../routes/"+source+"';":
    "export const SITES:import('../land-sites').Site[]="+JSON.stringify(layout.sites??[])+";\nexport const LANES:Record<number,number[][]>="+JSON.stringify(layout.lanes??{})+";";
  writeFileSync('src/world/generated/route-sites.ts',siteData+'\nexport const layout='+JSON.stringify(layout)+';\n');
}
