/**
 * Where grass stands beside the road: rows of points on the finished ground from the edge of the gravel outward, on both
 * sides and in a grass median. Worked out once a tile in the tile worker; look/verge.ts grows the grass between them
 * near the camera. A point that is no place for grass (water, a building, a ramp, a cliff) is NaN.
 */
import {crossSection,undividedSection} from '../../world/carriageway';
import {oppositeAt,medianAt} from '../../world/medians';
import type {TilePlanting} from '../roadside-trees';
import {insideInterchangeArea} from '../../world/interchanges';
import {hasRoadLinks,onLinkPavement} from '../../world/road-links';
import {nearHighwayStructure} from '../../world/highway-structures';
import {onStationGround} from '../../world/fuel-stations';
import {nearBuilding} from '../../world/roadside-buildings';

/** Strips a tile (left, right, median), points across a strip, and metres between rows. */
export const VERGE_STRIPS=3,VERGE_COLUMNS=10,VERGE_ROW_M=6;
/** Intervals between rows in one stretch of blades (12 m). */
export const BLADE_ROWS=2;
/** Distance of the points of a row from the gravel's edge, metres. The last ones carry the grass on up the slope, where it thins out to nothing (verge.ts): it used to end in a line 18 m off. */
export const VERGE_OFFSETS_M=[.15,1.4,3.4,6.6,11.5,16,21,27,34,42] as const;
/** Grass keeps this far off the pavement of a ramp or crossroad, metres; their banks are as green as the highway's. */
const RAMP_MARGIN_M=1.3;
/** `bare`: mapped ground no grass grows on, such as a street or a parking lot. */
export function vergeStrips(options:Omit<TilePlanting,'cardsPerTree'|'drops'>,bare?:(x:number,z:number)=>boolean):Float32Array{
 const {route,sampler,anchor,interval}=options,rows=Math.max(2,Math.floor((interval[1]-interval[0])/VERGE_ROW_M)+1),out=new Float32Array(VERGE_STRIPS*rows*VERGE_COLUMNS*3).fill(NaN),links=hasRoadLinks(route);
 for(let r=0;r<rows;r++){
  const station=Math.min(interval[0]+r*VERGE_ROW_M,Math.min(interval[1],route.length)),p=route.sample(station),cos=Math.cos(p.heading),sin=Math.sin(p.heading),two=route.hasOppositeCarriageway(station);
  if(p.structure==='bridge'||p.structure==='tunnel')continue;
  const own=two||!route.undivided?crossSection(p.width):undividedSection(p.width),far=two?oppositeAt(route,station,p.width):null;
  const put=(strip:number,column:number,lateral:number):boolean=>{
   const x=p.x+cos*lateral,z=p.z-sin*lateral,hit=sampler.sample(x-anchor.x,z-anchor.z);if(!hit||Math.abs(hit.normal.y)<.66)return false;
   const y=hit.height+anchor.y;if(options.inLocalWater?.(x,z,y)||bare?.(x,z))return false;
   // On the inside of a bend the outer points can come round to the road again.
   if(column>2){const at=route.project(x,z,station,200);if(at.distance<Math.abs(lateral)*.72)return false;}
   if((links?onLinkPavement(route,station,lateral,RAMP_MARGIN_M):insideInterchangeArea(route,station,lateral,1))||onStationGround(route,station,lateral,1)||nearHighwayStructure(route,x,z,1)||(options.buildings?.length&&nearBuilding(options.buildings,x,z,.4))||options.osm?.waterAt(station,lateral))return false;
   out.set([x,y,z],((strip*rows+r)*VERGE_COLUMNS+column)*3);return true;
  };
  for(const strip of [0,1]){
   const at=(d:number)=>strip?own.vergeRightM+d:(far?far.vergeOuterM:own.vergeLeftM)-d,grown=VERGE_OFFSETS_M.map((d,c)=>put(strip,c,at(d)));
   // Where the grass ends at a street or the like, the last point moves in to its edge, unless grass goes on beyond it.
   for(let c=1;c<VERGE_COLUMNS;c++)if(!grown[c]&&grown[c-1]&&!grown[c+1]){const from=VERGE_OFFSETS_M[c-1]!,step=(VERGE_OFFSETS_M[c]!-from)/5;for(let k=4;k&&!put(strip,c,at(from+step*k));k--);}
  }
  if(far){const gap=medianAt(route.id,station).gapM;if(gap>4){const from=own.vergeLeftM-.4,to=far.pavedInnerM+.7;for(let c=0;c<VERGE_COLUMNS;c++)put(2,c,from+(to-from)*c/(VERGE_COLUMNS-1));}}
 }
 return out;
}
