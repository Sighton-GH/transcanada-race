import {writeFileSync} from 'node:fs';
import {basename} from 'node:path';
import {routeSpec,config,roadModule,json} from './route-input.mjs';

export function writeRules(){
  const keys=['mainRefs','mainClasses','mainWays','medianApproaches','sharedDeckCollectorWays','sharedDeckPathWays','excludedTunnels','flyoverStarts'];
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
  const layout={/** Service lanes that meet the shoulder with no rail between: way and side of the road. */openLanes:[],towns:[],shoulderLots:[],halfWidths:{},scale:-1,noBuilding:-1,legacyMemorials:false,...(config.layout?json(config.layout):{})};
  if(layout.towns.some(t=>t.length!==7||!t.slice(1).every(Number.isFinite)))throw Error('Bad town geometry');
  const siteData=source?"export {SITES,LANES} from '../routes/"+source+"';":
    "export const SITES:import('../land-sites').Site[]="+JSON.stringify(layout.sites??[])+";\nexport const LANES:Record<number,number[][]>="+JSON.stringify(layout.lanes??{})+";";
  writeFileSync('src/world/generated/route-sites.ts',siteData+'\nexport const layout='+JSON.stringify(layout)+';\n');
}

/** Only explicitly selected legacy inventories may enter a new route. */
export function writeInventory(){
 const module=config.inventoryModule,inventory=config.inventory?json(config.inventory):{};
 const legs=new Set(routeSpec.legs.map(l=>l.routeId));
 if(module&&!/^[a-z0-9_-]+$/i.test(module))throw Error('Invalid inventory module');
 const corridor=inventory.corridor??{routeId:'',minLanesEachWay:2,laneTaperM:180,laneSections:[],
   median:{kind:'concrete-barrier',status:'modelled',note:''},waterCrossings:[],
   opposite:{status:'modelled',note:'',exclusions:[]},checked:'',licences:[]};
 const structures=inventory.structures??{routeId:'',licence:'',overpasses:[],tunnels:[],signatures:[]};
 for(const id of [corridor.routeId,structures.routeId,...(inventory.stations??[]).map(s=>s.routeId),
   ...Object.keys(inventory.scenery??{}),...Object.keys(inventory.vegetation??{}),...Object.keys(inventory.water??{}),...Object.keys(inventory.walls??{})]){
   if(id&&!legs.has(id))throw Error('Inventory references unknown route '+id);
 }
 const source=[];
 const add=(key,type,value)=>source.push('export const '+key+':'+type+'='+JSON.stringify(value)+';');
 if(module)source.push("export * from './"+module+"';");
 else{
   add('ROUTE_SCENERY',"Readonly<Record<string,import('../scenery-spec').ScenerySpec>>",inventory.scenery??{});
   add('HWY1_LEG_VEGETATION',"Readonly<Record<string,import('../vegetation-spec').VegetationSpec>>",inventory.vegetation??{});
   add('HOPE_SPEED_ZONES',"readonly (readonly [number,number,import('../road-signs').SignStatus])[]",inventory.speedZones??[]);
   add('HOPE_EASTBOUND_EXITS',"readonly import('../road-signs').SignedExit[]",inventory.exits??[]);
   add('KM_ANCHORS','readonly (readonly [number,number])[]',inventory.anchors?.length?inventory.anchors:[[0,0]]);
   add('OVERHEAD_UNTIL_M','number',inventory.overheadUntilM??0);
   add('defaultSpeed','number',inventory.defaultSpeed??90);
   add('corridorData',"import('../corridor-spec').CorridorSpec",corridor);
   add('structureData',"import('../highway-structures').HighwayStructureData",structures);
   add('SPECS',"readonly import('../fuel-stations').FuelStationSpec[]",inventory.stations??[]);
   add('walls','Readonly<Record<string,readonly {id:string;name:string;from:number;to:number;side:number;above:boolean}[]>>',inventory.walls??{});
   if(config.structureSurvey)source.push("export {eastDecks} from './east-structures';");
   else add('eastDecks',"Readonly<Record<string,readonly import('../highway-structures').OverpassSpec[]>>",inventory.decks??{});
   if(config.signs)source.push("export {HIGHWAY_1_SIGNS as surveySigns} from './highway-1-signs';");
   else add('surveySigns',"Readonly<Record<string,import('../surveyed-signs').SurveyedSigns>>",inventory.signs??{});
   if(config.snowSheds)source.push("export {passRoute,sheds} from './pass-structures';");
   else source.push("export const passRoute:string='',sheds:{from:number;to:number;ids:number[];open:number}[]=[];");
 }
 add('otherWater',"Record<string,readonly import('../corridor-spec').WaterCrossing[]>",inventory.water??{});
 writeFileSync('src/world/generated/active-inventory.ts',source.join('\n')+'\n');
}
