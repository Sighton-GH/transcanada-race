import {trials} from "../trials/pack-3";
import { SurfaceSampler } from '../world/surface-sampler';
import type { SurfaceMesh } from '../render/world';
import { planeCoordinates, waterCrossingsFor, waterPlane } from '../world/water-crossings';
import { riverLevelAt, sceneryFor } from '../world/canyon-scenery';
import { clearingBeside } from '../world/clear-of-pavement';
import { onStationGround } from '../world/fuel-stations';
import type { Vec3 } from '../world/geodesy';
import { LAND } from '../world/land-classes';
import type { LandUse } from '../world/land-use';
import { nearBuilding, type PlacedBuilding } from '../world/roadside-buildings';
import type { WorldRoute } from '../world/route';
import { courseAt } from '../world/water-course';
import { roadside } from './tile-land';

export interface Sheet {
  positions:Float32Array; indices:Uint32Array; flow:Float32Array; shore:Uint8Array;
}
interface Wet {y:number;depth:number;vx:number;vz:number}

/** Build only after decimation. Shared terrain edges get the same bed/level intersection in either triangle. */
export function inlandWater(route:WorldRoute, {mesh,anchor}:{mesh:SurfaceMesh;anchor:Vec3},use:LandUse,
  buildings:readonly PlacedBuilding[],from:number,to:number){
  const {positions:p,indices}=mesh,wet=new Map<number,Wet>();
  const near=roadside(route,Math.max(0,from-300),Math.min(route.length,to+300));
  const free=clearingBeside(route,near),course=courseAt(route.id);
  const scenery=sceneryFor(route.id);
  const crossings=waterCrossingsFor(route.id).filter(c=>c.tone!=='sea'&&c.fromM-c.halfWidthM<to+500&&c.toM+c.halfWidthM>from-500)
    .map(c=>waterPlane(c,route,route.frame));
  for(let i=0;i<p.length;i+=3){
    const x=p[i]!+anchor.x,z=p[i+2]!+anchor.z;
    const land=use.at(x,z);
    // A bridge can replace the mapped water with a street or a rail. Only
    // fill under a measured crossing, inside its channel and well below deck.
    const span=crossings.find(plane=>{
      const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing;
      return Math.abs(v)<c.halfWidthM&&plane.chainage+u>=c.waterFromM&&plane.chainage+u<=c.waterToM;
    });
    if(land!==LAND.water&&!span)continue;

    const {chainage,lateral,beyond}=near(x,z);
    if(beyond<18&&route.sample(chainage).structure!=="bridge")continue;
    const y=p[i+1]!+anchor.y, original=route.frame.toGlobal({x,y,z}).height;
    if(land!==LAND.water&&span&&original>span.crossing.levelCGVD2013M+span.crossing.geoidM+.75)continue;
    const reach=course(x,z,original);
    let height=reach?.height, wake=0;
    // A surveyed bridge datum wins over a valley estimate. Fade the correction into its approaches.
    for(const plane of crossings){
      const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing,along=u+plane.chainage;
      const distance=Math.max(0,c.waterFromM-along,along-c.waterToM,Math.abs(v)-c.halfWidthM);
      if(distance>180)continue;
      const surveyed=c.levelCGVD2013M+c.geoidM;
      height=surveyed+((height??surveyed)-surveyed)*distance/180;
      if(!distance&&Math.abs(v)<40)wake=1-Math.abs(v)/40;
      break;
    }
    // In a deep gorge the middle of the river may lie beyond the DEM strip.
    if(scenery&&(height===undefined||Math.abs(height-original)>8)){
      const canyon=riverLevelAt(scenery,chainage);
      if(canyon&&(!canyon.run.side||Math.sign(lateral)===canyon.run.side)&&
        Math.abs(Math.abs(lateral)-Math.abs(canyon.channelM))<canyon.run.halfWidthM*1.6)height=canyon.heightM;
    }
    if(height===undefined||height-original>5||height-original<(trials.rivers==="now"?-18:-45))continue;
    const level=y+height-original;
    const protect=trials.rivers!=="now";
    if(!free(x,z,0,protect?18:4,{foot:level,top:level})||onStationGround(route,chainage,lateral,protect?18:6)||nearBuilding(buildings,x,z,protect?18:5))continue;
    let inside=0;
    for(const r of [5,13,28]){
      if(use.at(x+r,z)!==LAND.water||use.at(x-r,z)!==LAND.water||
        use.at(x,z+r)!==LAND.water||use.at(x,z-r)!==LAND.water)break;
      inside++;
    }
    const depth=Math.max(level-y,Math.min(.38+(reach?.width??30)*.17,[.42,1.4,2.9,5.2][inside]!));
    const flow=.38+.21*inside;
    const vx=(reach?.vx??0)*flow,vz=(reach?.vz??0)*flow;
    const turn=wake*.32*Math.sin(chainage*.29);
    wet.set(i,{y:level-anchor.y,depth,vx:vx-vz*turn,vz:vz+vx*turn});
    p[i+1]=level-anchor.y-depth;
  }
  if(!wet.size)return;
  const vertices:number[]=[],faces:number[]=[],flow:number[]=[],shore:number[]=[],ids=new Map<number,number>();
  const vertex=(a:number,b:number,w:Wet)=>{
    const key=a*p.length+b,existing=ids.get(key);
    if(existing!==undefined)return existing;
    const bank=p[b+1]!-w.y;
    // The limit is conservative at an embankment or a missing map cell.
    const t=a===b?0:Math.min(.86,w.depth/(w.depth+Math.max(.12,bank)));
    const edgeY=a===b?w.y:Math.min(w.y,p[a+1]!+(p[b+1]!-p[a+1]!)*t);
    const id=vertices.length/3;
    ids.set(key,id);
    vertices.push(p[a]!+(p[b]!-p[a]!)*t,edgeY,p[a+2]!+(p[b+2]!-p[a+2]!)*t);
    flow.push(w.vx*(1-t),w.vz*(1-t));
    shore.push(a===b?Math.min(32,Math.round(w.depth*12)):0);
    return id;
  };
  const poly:number[]=[];
  for(let i=0;i<indices.length;i+=3){
    if(!wet.has(indices[i]!*3)&&!wet.has(indices[i+1]!*3)&&!wet.has(indices[i+2]!*3))continue;
    poly.length=0;
    for(let k=0;k<3;k++){
      const a=indices[i+k]!*3,b=indices[i+(k+1)%3]!*3,A=wet.get(a),B=wet.get(b);
      if(A){poly.push(vertex(a,a,A));if(!B)poly.push(vertex(a,b,A));}
      else if(B)poly.push(vertex(b,a,B));
    }
    for(let k=2;k<poly.length;k++)faces.push(poly[0]!,poly[k-1]!,poly[k]!);
  }
  if(faces.length)mesh.inland={positions:Float32Array.from(vertices),indices:Uint32Array.from(faces),flow:Float32Array.from(flow),shore:Uint8Array.from(shore)};
}

/** Check the actual transported meshes too. Some verge triangles span tens of metres
 * and can extend past the point-wise map clearance. Reject the whole intersecting
 * triangle, including adjacent faces sharing its edge, before drawing or sampling. */
export function clearStructures(tile:{mesh:SurfaceMesh;anchor:Vec3},parts:readonly {kind:string;mesh:SurfaceMesh;anchor:Vec3}[]){
  const water=tile.mesh.inland;
  if(!water)return;
  const sampler=new SurfaceSampler([water],24),faces=water.indices;
  const remove=new Set<number>();
  for(const {mesh,kind,anchor} of parts){
    if(kind!=='rail'&&kind!=='building'&&kind!=='road'&&kind!=='shoulder')continue;
    const p=mesh.positions,dx=anchor.x-tile.anchor.x,dy=anchor.y-tile.anchor.y,dz=anchor.z-tile.anchor.z;
    for(let k=0;k<p.length;k+=3){
      const x=p[k]!+dx,y=p[k+1]!+dy,z=p[k+2]!+dz;
      const hit=sampler.sample(x,z,y-.12);
      if(!hit)continue;
      const at=hit.triangleIndex*3;
      remove.add(faces[at]!);remove.add(faces[at+1]!);remove.add(faces[at+2]!);
    }
  }
  if(!remove.size)return;
  let n=0;
  for(let k=0;k<faces.length;k+=3){
    if(remove.has(faces[k]!)||remove.has(faces[k+1]!)||remove.has(faces[k+2]!))continue;
    faces[n++]=faces[k]!;faces[n++]=faces[k+1]!;faces[n++]=faces[k+2]!;
  }
  if(n)water.indices=faces.slice(0,n);
  else delete tile.mesh.inland;
}
