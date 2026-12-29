import {atPlace} from './styles/select'
import {look as routeLook} from '../world/styles/active'
/**
 * Which trees grow where: the mix of kinds for a place, from its position, its height above sea level and how wet its
 * ground is. One function for the whole game, so trees beside the road, on the hillsides and in the distance agree.
 *
 * It follows British Columbia's biogeoclimatic zones as the highway crosses them (docs/ROADSIDE-VEGETATION.md names the
 * sources), and the montane and subalpine forest of Banff:
 *
 * - wet coast to Hope (Coastal Western Hemlock): hemlock, red cedar, Douglas-fir, alder, maple, cottonwood;
 * - lower Fraser Canyon (the wet, warm Interior Douglas-fir): Douglas-fir, cedar, bigleaf and vine maple, birch;
 * - Lytton to Chase: ponderosa pine and sagebrush low down (Ponderosa Pine, Bunchgrass), Douglas-fir higher up;
 * - Shuswap to Revelstoke and the Columbia (Interior Cedar–Hemlock): cedar, hemlock, white pine, birch, some larch;
 * - Rogers Pass, Kicking Horse Pass (Engelmann Spruce–Subalpine Fir): spruce and subalpine fir;
 * - Golden and the Bow Valley (Montane Spruce and Alberta's montane): lodgepole pine, white spruce, Douglas-fir, aspen.
 *
 * It says what is drawn. Which trees are solid, and how thick their trunks are, stays with the planted trees
 * (roadside-vegetation.ts), so nothing here changes how a car drives or crashes.
 */
import {TREE_SPECIES,type TreeSpecies} from './vegetation-spec';

/** Species the pictures know: the planted ones, then those that are only drawn. */
export const FOREST_SPECIES=[...TREE_SPECIES,'western-larch','grand-fir','white-spruce','western-white-pine','vine-maple','willow','rocky-mountain-juniper','snag'] as const;
export type ForestSpecies=typeof FOREST_SPECIES[number];
export type ForestZone='coast'|'mountain-hemlock'|'canyon'|'grassland'|'ponderosa'|'douglas-fir'|'cedar-hemlock'|'spruce-fir'|'montane';
export interface ForestPlace {readonly lon:number;readonly lat:number;/** Height above sea level, metres. */readonly heightM:number;/** 0 dry slope, .5 ordinary ground, 1 stream bank or valley floor. */readonly wet?:number}
export type ForestMix=Partial<Record<ForestSpecies,number>>;

/** Relative numbers of stems in each zone on ordinary ground. */
export const ZONE_MIX:Readonly<Record<ForestZone,ForestMix>>={
 coast:{'western-hemlock':27,'western-red-cedar':20,'douglas-fir':22,'veteran-red-cedar':3,'red-alder':9,'bigleaf-maple':7,'grand-fir':4,'vine-maple':4,'black-cottonwood':2,snag:2},
 'mountain-hemlock':{'western-hemlock':44,'subalpine-fir':26,'grand-fir':16,'western-red-cedar':10,snag:4},
 canyon:{'douglas-fir':50,'western-red-cedar':14,'bigleaf-maple':9,'vine-maple':6,'paper-birch':5,'western-hemlock':5,'grand-fir':3,'ponderosa-pine':4,'red-alder':2,snag:2},
 grassland:{'big-sagebrush':82,'ponderosa-pine':9,'rocky-mountain-juniper':7,'douglas-fir':2},
 ponderosa:{'ponderosa-pine':50,'big-sagebrush':26,'douglas-fir':16,'rocky-mountain-juniper':7,snag:1},
 'douglas-fir':{'douglas-fir':58,'lodgepole-pine':18,'ponderosa-pine':10,'trembling-aspen':6,'white-spruce':3,'rocky-mountain-juniper':2,'paper-birch':1,snag:2},
 'cedar-hemlock':{'western-red-cedar':27,'western-hemlock':25,'douglas-fir':15,'white-spruce':7,'western-white-pine':6,'paper-birch':8,'trembling-aspen':3,'grand-fir':2,'veteran-red-cedar':2,'subalpine-fir':3,snag:2},
 'spruce-fir':{'engelmann-spruce':46,'subalpine-fir':40,'lodgepole-pine':9,snag:5},
 montane:{'lodgepole-pine':42,'white-spruce':24,'douglas-fir':14,'trembling-aspen':13,'engelmann-spruce':3,'rocky-mountain-juniper':2,snag:2},
};
/** What stands on stream banks and wet valley floors in each part of the route. */
const WET_MIX:Readonly<Record<'coast'|'dry'|'wet'|'rockies',ForestMix>>={
 coast:{'black-cottonwood':32,'red-alder':32,'western-red-cedar':16,'bigleaf-maple':9,willow:8,'vine-maple':3},
 dry:{'black-cottonwood':44,'trembling-aspen':18,willow:24,'paper-birch':8,'white-spruce':3,'douglas-fir':3},
 wet:{'black-cottonwood':32,'western-red-cedar':20,'paper-birch':15,'white-spruce':12,willow:13,'trembling-aspen':8},
 rockies:{'white-spruce':34,willow:26,'trembling-aspen':22,'black-cottonwood':18},
};
const smooth=(e0:number,e1:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-e0)/(e1-e0)));return t*t*(3-2*t);};
/**
 * How much of each zone a place belongs to (adds up to 1). The canyon is told from the coast by latitude, because the
 * river runs due north there; the interior by longitude.
 */
export function forestZones(place:ForestPlace):Partial<Record<ForestZone,number>>{
 if(routeLook)return {'cedar-hemlock':1}
 const {lon,lat,heightM:h}=place;
 const inland=smooth(-121.2,-121.05,lon),canyon=Math.max(inland,smooth(49.5,49.85,lat)),dry=Math.max(inland,smooth(50.02,50.3,lat));
 const shuswap=smooth(-119.75,-119.3,lon),trench=smooth(-117.12,-116.95,lon);
 const zones:Partial<Record<ForestZone,number>>={},add=(zone:ForestZone,share:number)=>{if(share>1e-4)zones[zone]=(zones[zone]??0)+share;};
 const west=1-canyon,high=smooth(850,1100,h);add('coast',west*(1-high));add('mountain-hemlock',west*high);
 const middle=canyon-dry,steep=smooth(950,1350,h);add('canyon',middle*(1-steep));add('spruce-fir',middle*steep);
 {// Lytton to Chase: grass and sage on the valley floor, pine above it, fir above that, spruce on the tops.
  const share=dry*(1-shuswap),pine=smooth(330,560,h),fir=smooth(640,980,h),spruce=smooth(1350,1650,h);
  add('grassland',share*(1-pine));add('ponderosa',share*(pine-Math.min(pine,fir)));add('douglas-fir',share*(Math.min(pine,fir)-spruce*Math.min(pine,fir)));add('spruce-fir',share*spruce*Math.min(pine,fir));
 }
 {const share=dry*shuswap*(1-trench),spruce=smooth(1020,1330,h);add('cedar-hemlock',share*(1-spruce));add('spruce-fir',share*spruce);}
 {const share=dry*shuswap*trench,spruce=smooth(1460,1640,h),pass=smooth(-116.75,-116.4,lon)*(1-smooth(-116.12,-115.85,lon))*smooth(1180,1500,h),up=Math.max(spruce,pass);add('montane',share*(1-up));add('spruce-fir',share*up);}
 return zones;
}
/** Western larch grows in the drier cedar and Douglas-fir forest of the south; along this road only about the Shuswap. */
function larchShare(place:ForestPlace):number{return routeLook?0:smooth(-119.6,-119.2,place.lon)*(1-smooth(-118.6,-118.3,place.lon))*(1-smooth(900,1300,place.heightM));}
/** The share of stems of each species at a place (adds up to 1). */
export function forestMix(place:ForestPlace):ForestMix{
 if(routeLook){const band=atPlace(place.lon,place.lat),trees=band?.trees; if(trees&&FOREST_SPECIES.some(k=>trees[k]>0))return trees;return ZONE_MIX[(band?.rain??750)<400?"grassland":"cedar-hemlock"]}
 const zones=forestZones(place),wet=smooth(.55,1,place.wet??.5),dryGround=1-smooth(0,.4,place.wet??.5),out:ForestMix={};
 const add=(mix:ForestMix,share:number)=>{if(share<=0)return;const total=Object.values(mix).reduce((a,b)=>a+b,0);for(const [key,n] of Object.entries(mix) as [ForestSpecies,number][])out[key]=(out[key]??0)+n/total*share;};
 for(const [zone,share] of Object.entries(zones) as [ForestZone,number][])add(ZONE_MIX[zone],share*(1-wet));
 if(wet>0){
  const coast=(zones.coast??0)+(zones['mountain-hemlock']??0)+(zones.canyon??0),dry=(zones.grassland??0)+(zones.ponderosa??0)+(zones['douglas-fir']??0),rockies=zones.montane??0;
  add(WET_MIX.coast,wet*coast);add(WET_MIX.dry,wet*dry);add(WET_MIX.rockies,wet*rockies);add(WET_MIX.wet,wet*Math.max(0,1-coast-dry-rockies));
 }
 const larch=larchShare(place);if(larch>0)out['western-larch']=(out['western-larch']??0)+.07*larch;
 // Thirsty kinds thin out on dry slopes.
 if(dryGround>0)for(const key of ['western-red-cedar','western-hemlock','black-cottonwood','willow','red-alder'] as const)if(out[key])out[key]*=1-.6*dryGround;
 const total=Object.values(out).reduce((a,b)=>a+b,0);for(const key of Object.keys(out) as ForestSpecies[])out[key]=out[key]!/total;
 return out;
}
/** One species of a mix by a number 0..1; only those `allowed`, or null when none of them is in it. */
export function pickFrom(mix:ForestMix,u:number,allowed?:(species:ForestSpecies)=>boolean):ForestSpecies|null{
 const list=(Object.entries(mix) as [ForestSpecies,number][]).filter(([key])=>!allowed||allowed(key)),total=list.reduce((sum,[,n])=>sum+n,0);
 if(!(total>0))return null;let t=u*total;for(const [key,n] of list){if((t-=n)<0)return key;}return list.at(-1)![0];
}
/** Kinds that can stand in for each other without the outline of a solid trunk giving the lie. */
const HABIT:Readonly<Record<ForestSpecies,'conifer'|'pine'|'broadleaf'|'shrub'|'dead'>>={
 'western-red-cedar':'conifer','douglas-fir':'conifer','veteran-red-cedar':'conifer','western-hemlock':'conifer','engelmann-spruce':'conifer','subalpine-fir':'conifer','grand-fir':'conifer','white-spruce':'conifer','western-larch':'conifer',
 'ponderosa-pine':'pine','lodgepole-pine':'pine','western-white-pine':'pine','bigleaf-maple':'broadleaf','black-cottonwood':'broadleaf','red-alder':'broadleaf','lombardy-poplar':'broadleaf','trembling-aspen':'broadleaf','paper-birch':'broadleaf',
 'big-sagebrush':'shrub','vine-maple':'shrub',willow:'shrub','rocky-mountain-juniper':'shrub',snag:'dead'};
export const habitOf=(species:ForestSpecies)=>HABIT[species];
/** Planted by people, so they stay what they are wherever they stand. */
const PLANTED:ReadonlySet<ForestSpecies>=new Set(['lombardy-poplar']);
/**
 * What a planted tree is drawn as: about half the time the species its stretch asks for, otherwise one that grows at
 * that very place, of the same build. So the mix follows height and region finely while each trunk stays where it was.
 */
export function drawnSpecies(planted:TreeSpecies,mix:ForestMix,keep:number,pick:number):ForestSpecies{
 if(PLANTED.has(planted)||planted==='big-sagebrush')return planted;
 const natural=mix[planted]??0;if(keep<(natural>.02?.55:.2))return planted;
 const habit=HABIT[planted];
 const alike=(species:ForestSpecies)=>HABIT[species]===habit||(habit==='pine'&&HABIT[species]==='conifer')||(habit==='conifer'&&HABIT[species]==='pine');
 // A dead tree now and then stands among living ones, never where nothing of this build grows.
 return pickFrom(mix,pick,alike)?pickFrom(mix,pick,species=>alike(species)||species==='snag')??planted:planted;
}

/** Tree models by species: young, grown and old ones, with the heights each is right for (metres). Names are rows of the tree table. */
export const FOREST_FORMS:Readonly<Record<ForestSpecies,readonly {readonly model:string;readonly fromM:number;readonly toM:number;readonly share:number}[]>>={
 'western-red-cedar':[{model:'young-red-cedar',fromM:0,toM:19,share:1.4},{model:'western-red-cedar',fromM:14,toM:60,share:1}],
 'veteran-red-cedar':[{model:'veteran-red-cedar',fromM:0,toM:70,share:1}],
 'douglas-fir':[{model:'young-douglas-fir',fromM:0,toM:21,share:1.4},{model:'douglas-fir',fromM:14,toM:60,share:1},{model:'old-douglas-fir',fromM:25,toM:70,share:.8}],
 'western-hemlock':[{model:'young-hemlock',fromM:0,toM:18,share:1.4},{model:'western-hemlock',fromM:13,toM:60,share:1}],
 'bigleaf-maple':[{model:'bigleaf-maple',fromM:0,toM:40,share:1},{model:'tall-maple',fromM:13,toM:40,share:1}],
 'black-cottonwood':[{model:'black-cottonwood',fromM:0,toM:50,share:1},{model:'spreading-cottonwood',fromM:16,toM:50,share:.8}],
 'red-alder':[{model:'red-alder',fromM:0,toM:40,share:1},{model:'slim-alder',fromM:0,toM:40,share:1}],
 'lombardy-poplar':[{model:'lombardy-poplar',fromM:0,toM:40,share:1}],
 'ponderosa-pine':[{model:'young-ponderosa-pine',fromM:0,toM:19,share:1.5},{model:'ponderosa-pine',fromM:14,toM:60,share:1},{model:'old-ponderosa-pine',fromM:20,toM:60,share:1}],
 'big-sagebrush':[{model:'big-sagebrush',fromM:0,toM:40,share:1}],
 'engelmann-spruce':[{model:'white-spruce',fromM:0,toM:15,share:1.2},{model:'engelmann-spruce',fromM:0,toM:60,share:1},{model:'old-engelmann-spruce',fromM:18,toM:60,share:.9}],
 'subalpine-fir':[{model:'subalpine-fir',fromM:0,toM:50,share:1}],
 'lodgepole-pine':[{model:'young-lodgepole-pine',fromM:0,toM:17,share:1.6},{model:'lodgepole-pine',fromM:12,toM:50,share:1}],
 'trembling-aspen':[{model:'trembling-aspen',fromM:0,toM:40,share:1},{model:'slim-aspen',fromM:0,toM:40,share:1}],
 'paper-birch':[{model:'paper-birch',fromM:0,toM:40,share:1}],
 'western-larch':[{model:'western-larch',fromM:0,toM:60,share:1}],
 'grand-fir':[{model:'grand-fir',fromM:0,toM:60,share:1}],
 'white-spruce':[{model:'white-spruce',fromM:0,toM:60,share:1}],
 'western-white-pine':[{model:'western-white-pine',fromM:0,toM:60,share:1}],
 'vine-maple':[{model:'vine-maple',fromM:0,toM:40,share:1}],
 willow:[{model:'willow',fromM:0,toM:40,share:1}],
 'rocky-mountain-juniper':[{model:'rocky-mountain-juniper',fromM:0,toM:40,share:1}],
 snag:[{model:'snag',fromM:0,toM:60,share:1}],
};
/** The model of a species for a tree of this height. */
export function formOf(species:ForestSpecies,heightM:number,u:number):string{
 const all=FOREST_FORMS[species],fit=all.filter(f=>heightM>=f.fromM&&heightM<=f.toM),list=fit.length?fit:[all.at(-1)!];
 let t=u*list.reduce((sum,f)=>sum+f.share,0);for(const f of list){if((t-=f.share)<0)return f.model;}return list.at(-1)!.model;
}
/** Heights of forest trees that are only drawn, metres: from saplings to the tallest usual beside the road. */
export const FOREST_HEIGHT_M:Readonly<Record<ForestSpecies,readonly [number,number]>>={
 'western-red-cedar':[5,34],'veteran-red-cedar':[24,42],'douglas-fir':[5,40],'western-hemlock':[4,36],'bigleaf-maple':[8,22],'black-cottonwood':[12,34],'red-alder':[7,20],'lombardy-poplar':[14,24],
 'ponderosa-pine':[5,32],'big-sagebrush':[3.2,6.4],'engelmann-spruce':[5,34],'subalpine-fir':[3,24],'lodgepole-pine':[5,26],'trembling-aspen':[6,20],'paper-birch':[7,21],
 'western-larch':[8,36],'grand-fir':[6,36],'white-spruce':[4,30],'western-white-pine':[8,34],'vine-maple':[9,20],willow:[8,18],'rocky-mountain-juniper':[2.5,7],snag:[7,26]};
