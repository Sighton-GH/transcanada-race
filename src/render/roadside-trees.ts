/**
 * Turns the planned roadside trees of one streamed terrain tile into instance matrices.
 *
 * Placement rules (tests/roadside-vegetation.test.ts):
 * - a tree stands on the tile's terrain, never on a slope steeper than about 44 degrees;
 * - never on the pavement or verge of either carriageway, measured from the nearest road
 *   point, so curves and loops are respected;
 * - never on an interchange ramp, crossroad or their earthwork slopes (src/world/interchanges.ts);
 * - never in open water under a bridge (the modelled water spans of the vegetation file);
 * - never where its crown would reach a bridge deck: beside a deck only trees whose top
 *   stays below the deck stand (in the valley under it).
 */
import {Matrix,Quaternion,Vector3} from '@babylonjs/core/Maths/math.vector';
import type {WorldRoute} from '../world/route';
import type {Vec3} from '../world/geodesy';
import {oppositeAt} from '../world/medians';
import {insideInterchangeArea} from '../world/interchanges';
import {nearHighwayStructure} from '../world/highway-structures';
import {onStationGround} from '../world/fuel-stations';
import type {SurfaceSampler} from '../world/surface-sampler';
import type {TreeSpecies,VegetationSpec} from '../world/vegetation-spec';
import {planRoadsideTrees,waterSpanAt,type PlannedTree} from '../world/roadside-vegetation';
import {HOPE_HIGHWAY_1_VEGETATION} from '../world/generated/hope-highway-1-vegetation';
import {legVegetation} from '../world/hwy1-vegetation';
import {inRiverWater,sceneryFor} from '../world/canyon-scenery';
import {inSectionWater,waterFieldFor} from '../world/section-water';
import {CARD_TREE_HEIGHT_M,FOLIAGE_SPECIES} from './coastal-foliage';
import {HOPE_HIGHWAY_1_OSM_ROADSIDE} from '../world/generated/hope-highway-1-osm-roadside';
import type {OsmRoadside} from '../world/osm-roadside';
import {osmRoadsideFor} from '../world/osm-roadside-routes';
import {nearBuilding,type PlacedBuilding} from '../world/roadside-buildings';

/** A drawn tree: its foot in the route frame (doubles), and its card and trunk matrices as they stand on that foot.
 * The frame reaches 4,000 km, where 32-bit matrices only resolve a quarter of a metre: whoever draws trees adds the
 * foot against an anchor nearby (`standTree`). */
export interface TreeInstance {x:number;y:number;z:number;variant:number;leaves:Float32Array;trunk:Float32Array|number[];
 /** Planted trees: distance beyond the verge and height, metres. */
 readonly roadsideM?:number;readonly heightM?:number}
/** A planned tree that passed every ground check: x, z and its ground height y, in the route frame. */
export type PlacedTree=PlannedTree&{readonly x:number;readonly y:number;readonly z:number};
export type TreeDrop='no-ground'|'slope'|'water'|'pavement'|'deck'|'interchange'|'building'|'structure'|'station';
/** Trees keep this far from the walls of a mapped building, metres. */
export const TREE_BUILDING_MARGIN_M=2.5;
export interface TilePlanting {
 route:WorldRoute;
 spec:VegetationSpec;
 sampler:SurfaceSampler;
 anchor:Readonly<Vec3>;
 interval:readonly [number,number];
 cardsPerTree:number;
 /** Extra predicate for local water (e.g. the Howe Sound plane): true drops the tree. */
 inLocalWater?:(x:number,z:number,groundY:number)=>boolean;
 /** Mapped water and buildings beside the road (OpenStreetMap), when loaded. */
 osm?:OsmRoadside|null;
 /** Buildings placed on this tile; no tree stands in or against one. */
 buildings?:readonly PlacedBuilding[];
 /** Counts trees dropped by each rule (for tests and surveys). */
 drops?:Partial<Record<TreeDrop,number>>;
}

/** Lateral distance from the centreline to the verge edge on one side, metres. */
export function vergeEdgeM(route:WorldRoute,chainage:number,width:number,side:-1|1){
 return side<0&&route.hasOppositeCarriageway(chainage)?-oppositeAt(route,chainage,width).vergeOuterM+6:width/2+10;
}

const MIN_NORMAL_Y=.72;

/** The roadside planting of a streamed route, if it has one (Hope route or a Highway 1 leg). */
export function vegetationForRoute(route:WorldRoute):VegetationSpec|undefined{
 return route.id==='nrn-bc-hope-offline-v1'&&route.endsAtHope?HOPE_PLANTING:legPlanting(route.id);
}
/**
 * A Highway 1 leg's planting, with its OpenStreetMap land-use overrides once they are fetched.
 * Kept by the data it is made of, not by route id: a section beyond Banff brings its planting with
 * its package, which can load (and be let go, and load again) at any time during the drive.
 */
const legPlantings=new WeakMap<VegetationSpec,{overrides:VegetationSpec['overrides'];planting:VegetationSpec}>();
function legPlanting(routeId:string):VegetationSpec|undefined{
 const spec=legVegetation(routeId),osm=osmRoadsideFor(routeId);
 if(!spec||!osm?.available||!osm.overrides.length)return spec;
 const made=legPlantings.get(spec);
 if(made?.overrides===osm.overrides)return made.planting;
 const planting={...spec,overrides:osm.overrides};
 legPlantings.set(spec,{overrides:osm.overrides,planting});return planting;
}
/**
 * The Hope drive's planting: the modelled stretches, with the land use that OpenStreetMap maps
 * beside the road choosing the profile where it is known (src/world/osm-roadside.ts).
 */
export const HOPE_PLANTING:VegetationSpec=HOPE_HIGHWAY_1_OSM_ROADSIDE.available
 ?{...HOPE_HIGHWAY_1_VEGETATION,overrides:HOPE_HIGHWAY_1_OSM_ROADSIDE.overrides}
 :HOPE_HIGHWAY_1_VEGETATION;

/**
 * Water that no tree may stand in beside a tile: the flat Howe Sound plane (confined to the
 * coastal launch) when its level is known, and the rivers drawn beside the road.
 */
export function localTreeWater(route:WorldRoute,waterLevelLocal:number|undefined,interval:readonly [number,number]):(x:number,z:number,groundY:number)=>boolean{
 const scenery=sceneryFor(route.id),hint=(interval[0]+interval[1])/2,mapped=waterFieldFor(route.id);
 return (x,z,y)=>(waterLevelLocal!==undefined&&Math.abs(x)<12000&&Math.abs(z)<12000&&y<waterLevelLocal+2)||(!!scenery&&inRiverWater(scenery,route,x,z,y,hint))||(!!mapped&&inSectionWater(mapped,route.frame,x,y,z));
}

/**
 * Every tree of one tile that passes the ground checks. The one source of tree positions:
 * the renderer draws these and the physics world gives the same trees their trunk colliders
 * (src/app/tree-colliders.ts), so what you see is what you hit.
 */
export function placeTileTrees(options:Omit<TilePlanting,'cardsPerTree'>):PlacedTree[]{
 const {route,spec,sampler,anchor,interval}=options;
 const drop=(rule:TreeDrop)=>{if(options.drops)options.drops[rule]=(options.drops[rule]??0)+1;};
 const out:PlacedTree[]=[];
 for(const tree of planRoadsideTrees(spec,interval[0],interval[1])){
  const placed=placeTree(route,spec,sampler,anchor,tree,options.inLocalWater,options.osm,options.buildings);
  if(typeof placed==='string'){drop(placed);continue;}
  out.push({...tree,...placed});
 }
 return out;
}

/** Card and trunk instances of placed trees. */
export function treeInstances(trees:readonly PlacedTree[],cardsPerTree:number):TreeInstance[]{
 return trees.map(tree=>instanceFor(tree,{x:tree.x,y:tree.y-.3,z:tree.z},cardsPerTree));
}

/**
 * The solid part of a tree: a vertical cylinder standing on the ground, matching the drawn
 * trunk (a cone 0.64 x size wide at the base). Route frame, metres.
 */
export interface TreeTrunk {readonly x:number;readonly y:number;readonly z:number;readonly radiusM:number;readonly heightM:number;readonly speciesIndex:number}
/**
 * Trunk thickness by species relative to the drawn trunk base. Old cedars and firs are the
 * stoutest, alder and poplar slim; big sagebrush is a shrub a car drives through (0: not solid).
 */
export const TRUNK_SCALE:Readonly<Record<TreeSpecies,number>>={
 'western-red-cedar':1.1,'douglas-fir':1,'veteran-red-cedar':1.25,'western-hemlock':.9,
 'bigleaf-maple':.95,'black-cottonwood':1,'red-alder':.8,'lombardy-poplar':.85,
 'ponderosa-pine':.95,'big-sagebrush':0,
 'engelmann-spruce':.95,'subalpine-fir':.75,'lodgepole-pine':.75,'trembling-aspen':.7,'paper-birch':.75,
};
/** Saplings and shrubs below this height bend under a car: no collider. */
export const MIN_SOLID_TREE_HEIGHT_M=3;
/** A trunk collider only needs to reach above any car's roof. */
export const TRUNK_SOLID_HEIGHT_M=6;

/** The trunk collider of a placed tree, or null when a car passes through it. */
export function trunkFor(tree:PlacedTree):TreeTrunk|null{
 const scale=TRUNK_SCALE[tree.species];
 if(!scale||tree.heightM<MIN_SOLID_TREE_HEIGHT_M)return null;
 const size=tree.heightM/CARD_TREE_HEIGHT_M,species=FOLIAGE_SPECIES[tree.speciesIndex]!,trunkY=species.trunkShare??(species.kind==='broadleaf'?.62:1);
 return {x:tree.x,y:tree.y,z:tree.z,radiusM:Math.max(.1,.32*size*scale),heightM:Math.min(TRUNK_SOLID_HEIGHT_M,20*size*trunkY),speciesIndex:tree.speciesIndex};
}

export function plantTileTrees(options:TilePlanting):TreeInstance[]{
 return treeInstances(placeTileTrees(options),options.cardsPerTree);
}

function placeTree(route:WorldRoute,spec:VegetationSpec,sampler:SurfaceSampler,anchor:Readonly<Vec3>,tree:PlannedTree,inLocalWater?:TilePlanting['inLocalWater'],osm?:OsmRoadside|null,buildings?:readonly PlacedBuilding[]):TreeDrop|{x:number;y:number;z:number}{
 const p=route.sample(tree.station),lateral=tree.side*(vergeEdgeM(route,tree.station,p.width,tree.side)+tree.offsetM);
 const x=p.x+Math.cos(p.heading)*lateral,z=p.z-Math.sin(p.heading)*lateral;
 const hit=sampler.sample(x-anchor.x,z-anchor.z);
 if(!hit)return 'no-ground';
 const y=hit.height+anchor.y;
 if(Math.abs(hit.normal.y)<MIN_NORMAL_Y)return 'slope';
 if(inLocalWater?.(x,z,y))return 'water';
 const nearest=route.project(x,z,tree.station,350),side=nearest.lateral<0?-1:1;
 if(waterSpanAt(spec,nearest.chainage,nearest.lateral)||osm?.waterAt(nearest.chainage,nearest.lateral))return 'water';
 const reach=vergeEdgeM(route,nearest.chainage,nearest.sample.width,side);
 if(nearest.distance<reach)return 'pavement';
 if(insideInterchangeArea(route,nearest.chainage,nearest.lateral,4))return 'interchange';
 // Fuel stops: no tree through the canopy, the shop or the forecourt (crowns reach a few metres out).
 if(onStationGround(route,nearest.chainage,nearest.lateral,3))return 'station';
 if(buildings?.length&&nearBuilding(buildings,x,z,TREE_BUILDING_MARGIN_M))return 'building';
 if(nearHighwayStructure(route,x,z,4))return 'structure';
 if(nearest.sample.structure==='bridge'){
  const crown=FOLIAGE_SPECIES[tree.speciesIndex]!.cardWidthM*tree.heightM/CARD_TREE_HEIGHT_M*tree.widthScale/2;
  if(nearest.distance<reach+crown+2&&y+tree.heightM>nearest.sample.y-1)return 'deck';
 }
 return {x,y,z};
}

/** Copies a tree's matrices to `out` from `at`, on the tree's foot relative to `anchor`. */
export function standTree(tree:TreeInstance,matrices:ArrayLike<number>,anchor:Readonly<{x:number;y:number;z:number}>,out:Float32Array,at:number):void{
 out.set(matrices,at);
 for(let k=at+12;k<at+matrices.length;k+=16){const m=k-at;out[k]=tree.x-anchor.x+matrices[m]!;out[k+1]=tree.y-anchor.y+matrices[m+1]!;out[k+2]=tree.z-anchor.z+matrices[m+2]!;}
}

function instanceFor(tree:PlannedTree,at:{x:number;y:number;z:number},cardsPerTree:number):TreeInstance{
 const size=tree.heightM/CARD_TREE_HEIGHT_M,width=size*tree.widthScale,leaves=new Float32Array(16*cardsPerTree);
 for(let k=0;k<cardsPerTree;k++){
  Matrix.Compose(new Vector3(width,size,width),Quaternion.FromEulerAngles(0,tree.yaw+k*Math.PI/cardsPerTree,0),new Vector3(0,10.4*size,0)).copyToArray(leaves,k*16);
 }
 // Broadleaf, pine and shrub crowns: the trunk stops inside the crown instead of running to the top.
 const species=FOLIAGE_SPECIES[tree.speciesIndex]!,trunkY=species.trunkShare??(species.kind==='broadleaf'?.62:1);
 const trunk=Matrix.Compose(new Vector3(size,size*trunkY,size),Quaternion.Identity(),new Vector3(0,10*size*trunkY,0)).asArray();
 return {x:at.x,y:at.y,z:at.z,variant:tree.speciesIndex,leaves,trunk,roadsideM:tree.offsetM,heightM:tree.heightM};
}
