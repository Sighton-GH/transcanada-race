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
import type {SurfaceSampler} from '../world/surface-sampler';
import type {VegetationSpec} from '../world/vegetation-spec';
import {planRoadsideTrees,waterSpanAt,type PlannedTree} from '../world/roadside-vegetation';
import {CARD_TREE_HEIGHT_M,FOLIAGE_SPECIES} from './coastal-foliage';

export interface TreeInstance {x:number;z:number;variant:number;leaves:Float32Array;trunk:Float32Array|number[]}
export type TreeDrop='no-ground'|'slope'|'water'|'pavement'|'deck'|'interchange';
export interface TilePlanting {
 route:WorldRoute;
 spec:VegetationSpec;
 sampler:SurfaceSampler;
 anchor:Readonly<Vec3>;
 interval:readonly [number,number];
 cardsPerTree:number;
 /** Extra predicate for local water (e.g. the Howe Sound plane): true drops the tree. */
 inLocalWater?:(x:number,z:number,groundY:number)=>boolean;
 /** Counts trees dropped by each rule (for tests and surveys). */
 drops?:Partial<Record<TreeDrop,number>>;
}

/** Lateral distance from the centreline to the verge edge on one side, metres. */
export function vergeEdgeM(route:WorldRoute,chainage:number,width:number,side:-1|1){
 return side<0&&route.hasOppositeCarriageway(chainage)?-oppositeAt(route,chainage,width).vergeOuterM+6:width/2+10;
}

const MIN_NORMAL_Y=.72;

export function plantTileTrees(options:TilePlanting):TreeInstance[]{
 const {route,spec,sampler,anchor,interval,cardsPerTree}=options;
 const drop=(rule:TreeDrop)=>{if(options.drops)options.drops[rule]=(options.drops[rule]??0)+1;};
 const out:TreeInstance[]=[];
 for(const tree of planRoadsideTrees(spec,interval[0],interval[1])){
  const placed=placeTree(route,spec,sampler,anchor,tree,options.inLocalWater);
  if(typeof placed==='string'){drop(placed);continue;}
  out.push(instanceFor(tree,placed,cardsPerTree));
 }
 return out;
}

function placeTree(route:WorldRoute,spec:VegetationSpec,sampler:SurfaceSampler,anchor:Readonly<Vec3>,tree:PlannedTree,inLocalWater?:TilePlanting['inLocalWater']):TreeDrop|{x:number;y:number;z:number}{
 const p=route.sample(tree.station),lateral=tree.side*(vergeEdgeM(route,tree.station,p.width,tree.side)+tree.offsetM);
 const x=p.x+Math.cos(p.heading)*lateral,z=p.z-Math.sin(p.heading)*lateral;
 const hit=sampler.sample(x-anchor.x,z-anchor.z);
 if(!hit)return 'no-ground';
 const y=hit.height+anchor.y;
 if(Math.abs(hit.normal.y)<MIN_NORMAL_Y)return 'slope';
 if(inLocalWater?.(x,z,y))return 'water';
 const nearest=route.project(x,z,tree.station,350),side=nearest.lateral<0?-1:1;
 if(waterSpanAt(spec,nearest.chainage,nearest.lateral))return 'water';
 const reach=vergeEdgeM(route,nearest.chainage,nearest.sample.width,side);
 if(nearest.distance<reach)return 'pavement';
 if(insideInterchangeArea(route,nearest.chainage,nearest.lateral,4))return 'interchange';
 if(nearest.sample.structure==='bridge'){
  const crown=FOLIAGE_SPECIES[tree.speciesIndex]!.cardWidthM*tree.heightM/CARD_TREE_HEIGHT_M*tree.widthScale/2;
  if(nearest.distance<reach+crown+2&&y+tree.heightM>nearest.sample.y-1)return 'deck';
 }
 return {x,y:y-.3,z};
}

function instanceFor(tree:PlannedTree,at:{x:number;y:number;z:number},cardsPerTree:number):TreeInstance{
 const size=tree.heightM/CARD_TREE_HEIGHT_M,width=size*tree.widthScale,leaves=new Float32Array(16*cardsPerTree);
 for(let k=0;k<cardsPerTree;k++){
  Matrix.Compose(new Vector3(width,size,width),Quaternion.FromEulerAngles(0,tree.yaw+k*Math.PI/cardsPerTree,0),new Vector3(at.x,at.y+10.4*size,at.z)).copyToArray(leaves,k*16);
 }
 // Broadleaf, pine and shrub crowns: the trunk stops inside the crown instead of running to the top.
 const species=FOLIAGE_SPECIES[tree.speciesIndex]!,trunkY=species.trunkShare??(species.kind==='broadleaf'?.62:1);
 const trunk=Matrix.Compose(new Vector3(size,size*trunkY,size),Quaternion.Identity(),new Vector3(at.x,at.y+10*size*trunkY,at.z)).asArray();
 return {x:at.x,z:at.z,variant:tree.speciesIndex,leaves,trunk};
}
