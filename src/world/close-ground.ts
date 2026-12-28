import {pack7} from '../trials/pack-7';
import {projectedError,cliffLayer} from './canyon-error';
import {SurfaceSampler} from './surface-sampler';
import {outcrops} from './rock-pieces';
import {groundTier} from './ground-tier';
import {refine,type Bed} from './refine-ground';
import {sceneryFor,zoneAt} from './canyon-scenery';
import {groundCoverGroups} from './ground-cover';
import type {WorldRoute} from './route';
import type {LandUse} from './land-use';
import {LAND} from './land-classes';
import {GROUND_BUDGET,MOST_GROUND,segmentBudget,allocation} from './ground-budget';

/** How far from the pavement the ground is worked on, and how steep it must be. */
const REACH_M=60,STEEP=.32;
/** Heights of the steps in a blasted face, one for every half metre going up. */
const STEPS=[0,.22,.28,.19,-.08,-.13,.04,.13];
/** The shallow ditch between shoulder and bank, metres. */
export function ditch(d:number){
  return -.44*Math.max(0,Math.min(1,(d-1.2)/1.5,(5.8-d)/2))+.055*Math.max(0,1-Math.abs(d-1.1));
}
type Near=(x:number,z:number)=>{chainage:number;beyond:number};
/**
 * Banks and rock cuts beside the highway. Steep ground gets finer triangles, steps and benches like a blasted
 * face, and blocks of rock that stand out of it. The number of triangles goes by the graphics level, and each hundred
 * metres has its own share, so the first cut of a tile can't use it all. Minimum keeps the ground as it is.
 * Returns what is to be done once the water lies in its bed.
 */
export function closeGround(tile:Bed,route:WorldRoute,use:LandUse,from:number,to:number,near:Near,free:(x:number,z:number)=>boolean){
  const {terrain}=allocation(GROUND_BUDGET[groundTier()]!);
  if(!terrain)return;
  const limit=Math.min(Math.floor(terrain*(to-from)/200),Math.max(0,Math.floor((MOST_GROUND-tile.mesh.indices.length/3)/2))),spend=segmentBudget(from,to,terrain);
  const {mesh,anchor}=tile,spec=sceneryFor(route.id),start=mesh.indices.length;
  const adaptive=pack7.canyon!=="now",reach=adaptive?180:REACH_M;
  const sight=adaptive?new SurfaceSampler([mesh],32):undefined;
  refine(tile,6,(x,z,len,slope,_ax,_az,_bx,_bz,count)=>{
    if(slope<=STEEP||len<=2)return 0;
    const {chainage,beyond:d}=near(x,z);
    // The next tile splits its own side of the seam by its own budget: neither splits there, so no crack opens.
    if(d>reach+len/2||d< -len/2||chainage-from<len||to-chainage<len)return 0;
    if(sight){
      const eye=route.sample(chainage),y=sight.sampleHeight(x-anchor.x,z-anchor.z);
      if(y===undefined)return 0;
      const rise=y+anchor.y-eye.y-1.6;
      const error=projectedError(len,slope,Math.hypot(d,rise),true);
      if(pack7.canyon==='d'){
        const basin=sight.sampleHeight(x-anchor.x+len*.3,z-anchor.z-len*.3);
        const ridge=sight.sampleHeight(x-anchor.x-len*.3,z-anchor.z+len*.3);
        const curvature=basin===undefined||ridge===undefined?0:Math.abs(basin+ridge-2*y);
        if(error+935*curvature/Math.max(20,d)<7)return 0;
      }else if(error<3)return 0;
      for(const t of [.3,.6,.85]){
        const h=sight.sampleHeight(eye.x+(x-eye.x)*t-anchor.x,eye.z+(z-eye.z)*t-anchor.z);
        if(h!==undefined&&h+anchor.y>eye.y+1.6+t*rise+2)return 0;
      }
    }
    return spend(chainage,count)?.5:0;
  },Math.floor(limit*(pack7.canyon==="c"?.32:adaptive?.85:.55)),true);
  const p=mesh.positions;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]!+anchor.x,z=p[i+2]!+anchor.z,{chainage:s,beyond:d}=near(x,z);
    if(d<.5||d>=reach||!free(x,z)||use.waterWithin(x,z,3))continue;
    const road=route.sample(s);
    if(road.structure==='bridge'||road.structure==='tunnel')continue;
    const h=p[i+1]!+anchor.y-road.y,region=use.region(x,z),dry=region==='dry-thompson'||region==='thompson-canyon';
    const kind=use.at(x,z),hard=kind===LAND.rock||kind===LAND.bare||!!spec&&String(zoneAt(spec,s,.5).rock).includes('granite');
    if(adaptive&&(s-from<5||to-s<5))continue;
    let offset=pack7.canyon==="b"&&hard&&h>1?cliffLayer(x,z,h,d):0;
    offset+=ditch(d)*(dry?.65:1);
    if(h>d*.38&&d>5){
      const phase=x*.7+z*.31,layer=h/(hard?5:3.2)+.06*Math.sin(phase),bench=Math.max(0,1-Math.abs(layer-Math.round(layer))*6);
      const face=STEPS[Math.floor((h+Math.sin(s*.3))*2)&7]!+bench*.34+.065*Math.sin(phase*6)+.12*Math.cos(phase)+(h<5?.16*Math.abs(Math.sin(x*3+z)):0);
      offset+=face*(hard?1:.45);
    }else if(h< -2)offset+=.08*Math.sin(x*.7+z*.31)*Math.min(1,d/12);
    p[i+1]!+=Math.min(1,(reach-d)/8)*offset;
  }
  const left=2*limit-(mesh.indices.length-start)/3;
  const cover=()=>{mesh.groundCover=groundCoverGroups(spec,route,mesh.positions,mesh.indices,anchor,[from,to]);};
  if(left>=OUTCROP_LEAST)return ()=>{outcrops(tile,route,use,from,to,left,free,spend);cover();};
  cover();
}
/** Triangles of one block of rock. */
const OUTCROP_LEAST=10;
