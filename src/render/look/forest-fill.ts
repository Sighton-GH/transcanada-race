/**
 * The forest behind the planted trees. Beside the road stand a few hundred planted trees a kilometre, each with a solid
 * trunk; a real forest has ten times as many. This places the rest, whose trunks stop a car too (src/world/solid-land.ts): closed forest from FILL_FROM_M
 * beyond the verge outward, brush and sagebrush right up to it.
 *
 * It runs once a terrain tile, in the tile worker, on the same ground checks as the planted trees, and gives numbers, not
 * objects. They come shuffled, so a lighter graphics level draws the first part of the list and still has a whole forest.
 */
import {profileKeyAt} from '../../world/roadside-vegetation';
import {forestMix,FOREST_HEIGHT_M,FOREST_SPECIES,habitOf,pickFrom,type ForestMix} from '../../world/forest-mix';
import type {VegetationProfile} from '../../world/vegetation-spec';
import {placeTree,vergeEdgeM,type TilePlanting} from '../roadside-trees';
import {landBetween} from '../../world/medians';

/** Numbers a tree: x, y (ground), z in the route's frame, height in metres, and species plus a random share (0..1) of the tree's own. */
export const FILL_STRIDE=5;
/** Trees that are only drawn keep this far beyond the verge, where a car seldom gets, metres. */
export const FILL_FROM_M=10;
/** The front of the forest, which hides the rest from the road, is planted closest, metres. */
const FRONT_TO_M=52;
/** Where this forest ends, metres beyond the verge. Woods further out are the map's (surroundings). */
export const FOREST_REACH_M=190;
const FILL_TO_M=FOREST_REACH_M,BRUSH_TO_M=75,CELL_M=50;
/** Most stems a kilometre and side: closed forest, forest brush, and sagebrush country. */
export const FILL_PER_KM={front:1900,forest:2200,brush:1300,sage:1900} as const;
/** Height above sea level is taken from the road's ellipsoidal height with this offset (the geoid lies about 17 m under it). */
const GEOID_M=-17;

function random(seed:number){let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;let h=s;h=Math.imul(h^(h>>>15),2246822519);h^=h>>>13;return (h>>>0)/4294967296;};}
/** Slow noise 0..1 along the road and away from it: denser stands and clearings. */
function stand(a:number,b:number):number{
 const hash=(x:number,y:number)=>{let h=Math.imul(x,374761393)^Math.imul(y,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;};
 const x=Math.floor(a),y=Math.floor(b),u=a-x,v=b-y,s=u*u*(3-2*u),t=v*v*(3-2*v);
 return (hash(x,y)*(1-s)+hash(x+1,y)*s)*(1-t)+(hash(x,y+1)*(1-s)+hash(x+1,y+1)*s)*t;
}
/** How much closed forest and how much sage a planting profile stands for (0..1 each), and whether it is a wet bank. */
/** Stretches whose planted trees alone say too little: how much of the ground is wood there (looked at along the road). */
const WOODED:Readonly<Record<string,number>>={'canyon-montane':.7,'interior-fir-open':.32,'urban-mixed-belt':.5,'suburban-scattered':.16,'rural-woodlot':.2},BUSHY:Readonly<Record<string,number>>={'south-thompson-grass':.4};
export function coverOf(key:string,profile:VegetationProfile|undefined):{forest:number;sage:number;wet:boolean}{
 let trees=0,sage=0;
 for(const layer of profile?.layers??[]){
  if(layer.arrangement!=='scatter')continue;
  const total=Object.values(layer.species).reduce((a,b)=>a+b,0),bush=(layer.species['big-sagebrush']??0)/total;
  sage+=layer.perKm*bush;trees+=layer.perKm*(1-bush);
 }
 const wild=!/farm|town|built|paved|suburban|urban|woodlot|prairie|grass$/.test(key);
 return {forest:WOODED[key]??(wild&&trees>=55?Math.min(1,trees/95):0),sage:BUSHY[key]??(wild&&sage>=25?Math.min(1,.35+sage/170):0),wet:/riparian|riverbank/.test(key)};
}
/** `standsHere`: whether the mapped land lets a tree stand there (a field, a yard, a stream), when there is a map. */
export interface FillOptions extends Omit<TilePlanting,'cardsPerTree'|'drops'> {standsHere?:(tree:{x:number;z:number;offsetM:number})=>boolean}
export function fillTileForest(options:FillOptions):Float32Array{
 const {route,spec,sampler,anchor,interval}=options,out:number[]=[],order:number[]=[],covers=new Map<string,ReturnType<typeof coverOf>>();
 const cover=(key:string)=>{let c=covers.get(key);if(!c)covers.set(key,c=coverOf(key,spec.profiles[key]));return c;};
 for(let cell=Math.floor(interval[0]/CELL_M);cell*CELL_M<interval[1];cell++)for(const side of [-1,1] as const){
  const middle=(cell+.5)*CELL_M;if(middle<interval[0]||middle>=interval[1]||middle>route.length)continue;
  const key=profileKeyAt(spec,middle,side),c=cover(key);if(!c.forest&&!c.sage)continue;
  const rand=random(Math.imul(cell,7919)^(side<0?0x51ed:0x2f3b)),road=route.sample(middle),mixes=new Map<number,ForestMix>();
  const mixAt=(heightM:number,wet:number)=>{const id=Math.round(heightM/60)*8+Math.round(wet*4);let mix=mixes.get(id);if(!mix)mixes.set(id,mix=forestMix({lon:road.lon,lat:road.lat,heightM:Math.round(heightM/60)*60,wet:Math.round(wet*4)/4}));return mix;};
  const plant=(count:number,near:number,far:number,bias:number,wanted:(habit:ReturnType<typeof habitOf>)=>boolean,open:number,rank:number,young=false)=>{
   for(let i=0;i<count;i++){
    const station=(cell+rand())*CELL_M,offsetM=near+(far-near)*rand()**bias,u=rand(),pick=rand(),tall=(rand()+rand()*.8)/1.8,own=rand(),where=rand();
    if(station<interval[0]||station>=interval[1]||stand(station/38+side*91,offsetM/33)*.75+where*.25<open)continue;
    const at=placeTree(route,spec,sampler,anchor,{station,side,offsetM,species:'douglas-fir',speciesIndex:1,heightM:20,widthScale:1,yaw:0},options.inLocalWater,options.osm,options.buildings);
    if(typeof at==='string'||options.standsHere?.({x:at.x,z:at.z,offsetM})===false)continue;
    const rise=at.y-road.y,mix=mixAt(road.height-GEOID_M+rise,c.wet?.95:Math.max(.1,.5-Math.max(0,rise)*.006)),species=pickFrom(mix,pick,s=>wanted(habitOf(s)));if(!species)continue;
    // Saplings stay under the height at which a planted tree is solid (roadside-trees.ts), so what stops a car can be told by looking.
    const [low,high]=FOREST_HEIGHT_M[species];out.push(at.x,at.y,at.z,young&&habitOf(species)!=='shrub'?.9+1.9*tall:low+(high-low)*tall,FOREST_SPECIES.indexOf(species)+Math.min(.999,own));order.push(u*rank);
   }
  };
  const share=CELL_M/1000;
  if(c.forest){plant(Math.round(FILL_PER_KM.front*c.forest*share),FILL_FROM_M,FRONT_TO_M,1,h=>h!=='shrub',c.wet?.18:.24,.62);plant(Math.round(FILL_PER_KM.forest*c.forest*share),FRONT_TO_M,FILL_TO_M,1.1,h=>h!=='shrub',c.wet?.2:.28,1.35);plant(Math.round(FILL_PER_KM.brush*c.forest*share),0,38,1.1,h=>h!=='dead',.3,1,true);}
  // Where the two directions are two roads, the forest stands between them too.
  const between=side<0&&c.forest?landBetween(route,middle,road.width):undefined;
  if(between&&between[1]-between[0]>12){const edge=vergeEdgeM(route,middle,road.width,-1),wide=between[1]-between[0];plant(Math.round(FILL_PER_KM.front*c.forest*share*wide/(FRONT_TO_M-FILL_FROM_M)),between[0]+4-edge,between[1]-4-edge,1,h=>h!=='shrub',c.wet?.18:.24,.62);}
  if(c.sage)plant(Math.round(FILL_PER_KM.sage*c.sage*share),0,BRUSH_TO_M,1.35,h=>h==='shrub',.33,1);
 }
 const list=order.map((u,i)=>[u,i] as const).sort((a,b)=>a[0]-b[0]),sorted=new Float32Array(out.length);
 list.forEach(([,from],to)=>{for(let k=0;k<FILL_STRIDE;k++)sorted[to*FILL_STRIDE+k]=out[from*FILL_STRIDE+k]!;});
 return sorted;
}
