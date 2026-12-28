import {waterLattice} from '../world/water-lattice';
import {coverLevel} from '../world/pipe-crossing';
import {sourceSheet} from '../world/water-sheet';
import {closeGround} from '../world/close-ground';
import {pack4} from '../trials/pack-4';
import {outline,bankGrid} from '../world/water-outline';
import {wash,gullyDepth} from "../world/habitat";
import {channelDatum} from '../world/channel';
import {cutPavement} from '../world/pavement-cut';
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
import { besideRoute,roadside } from './tile-land';

/** Switched on by the map check only: measuring the mapped water costs time. */
export const waterAudit={on:false};
/** Ground this close to pavement or a building is never lowered. */
const SETBACK_M=8;
const NARROW_M=10;
/** A brook further above its ground than this belongs to another valley. */
const HANGING_M=3;
const WIDE_M=40;
export interface Sheet {
  positions:Float32Array; indices:Uint32Array; flow:Float32Array; shore:Uint8Array;
}
interface Wet {y:number;depth:number;vx:number;vz:number}

/** Build only after decimation. Shared terrain edges get the same bed/level intersection in either triangle. */
export function inlandWater(route:WorldRoute, tile:{mesh:SurfaceMesh;anchor:Vec3;uvs?:readonly number[]},use:LandUse,
  buildings:readonly PlacedBuilding[],from:number,to:number,raw?:(x:number,z:number)=>number|undefined){
  const {mesh,anchor}=tile;
  const near=pack4.water!=="now"?besideRoute(route):roadside(route,Math.max(0,from-300),Math.min(route.length,to+300));
  const clear=clearingBeside(route,near),finishGround=closeGround(tile,route,use,from,to,near,(x,z)=>!!clear(x,z,0,.5)&&!nearBuilding(buildings,x,z,2));
  const map=pack4.water==='now'?undefined:outline(use);
  // The parts of a split triangle keep its ground.
  // Two road pieces meet in a plane across the road.
  const ends=[from,to].map(m=>{const {x,z,heading}=route.sample(m);return {x,z,u:Math.sin(heading),v:Math.cos(heading)};});
  if(map)bankGrid(tile,map,(x,z)=>near(x,z).beyond,pack4.water,(x,z)=>ends.some(e=>
    Math.abs((x-e.x)*e.u+(z-e.z)*e.v)<.5+.01*Math.hypot(x-e.x,z-e.z)));
  const {positions:p,indices}=mesh,wet=new Map<number,Wet>();
  const water=(x:number,z:number)=>map?map.hit(x,z):use.at(x,z)===LAND.water;
  const protect=trials.rivers!=="now",mapped=new Uint8Array(p.length/3);
  if(trials.slopes!=='now'){
    const mask=clearingBeside(route,near);
    const rough=new SurfaceSampler([{positions:p.slice(),indices}],32);
    for(let i=0;i<p.length;i+=3){
      const x=p[i]+anchor.x,z=p[i+2]+anchor.z,kind=use.at(x,z);
      if(![LAND.none,LAND.bare,LAND.scrub,LAND.grassland,LAND.rock,LAND.wood,LAND.coniferWood].some(k=>kind===k))continue;
      if(!wash(x,z))continue;
      const {beyond,chainage,lateral}=near(x,z);
      if(beyond<22||beyond>150||!mask(x,z,0,18)||nearBuilding(buildings,x,z,18)||
        use.waterWithin(x,z,12)||onStationGround(route,chainage,lateral,12))continue;
      const hit=rough.sample(p[i],p[i+2]),region=use.region(x,z);
      if(!hit||!region)continue;
      const slope=Math.sqrt(Math.max(0,1-hit.normal.y**2));
      p[i+1]-=gullyDepth(region,x,z,slope)*Math.min(1,(beyond-22)/15,(150-beyond)/22);
    }
  }
  const bed=protect?new SurfaceSampler([{positions:p.slice(),indices}],24):null;
  const free=clearingBeside(route,near),course=courseAt(route.id);
  const scenery=sceneryFor(route.id);
  const crossings=waterCrossingsFor(route.id).filter(c=>c.tone!=='sea'&&c.fromM-c.halfWidthM<to+500&&c.toM+c.halfWidthM>from-500)
    .map(c=>waterPlane(c,route,route.frame));
  const partial=pack4.water==='j',graded=pack4.water==='h'||pack4.water==='i'||partial;
  function hasSurvey(x:number,z:number){
    return crossings.some(plane=>{
      const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing;
      return Math.max(c.waterFromM-plane.chainage-u,plane.chainage+u-c.waterToM,Math.abs(v)-c.halfWidthM)<=180;
    });
  }
  function baseLevel(x:number,z:number,reference:number,original:number,datum:number|undefined){
      for(const plane of crossings){
        const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing;
        const d=Math.max(0,c.waterFromM-plane.chainage-u,plane.chainage+u-c.waterToM,Math.abs(v)-c.halfWidthM);
        if(d>180)continue;
        const fixed=c.levelCGVD2013M+c.geoidM;
        datum=fixed+((datum??fixed)-fixed)*d/180;
        break;
      }
      return reference+(datum??original-.12)-original;
  }
  const grid=partial||pack4.water==='i'?waterLattice((x,z)=>{
    const reach=course(x,z),datum=reach?.height;
    let sample=raw?.(x,z);
    if(partial&&sample===undefined&&raw){
      // Search the same absolute DEM neighbourhood on either side of a tile.
      for(let r=2;r<=32;r*=2){
        let sum=0,n=0;
        for(const [dx,dz] of [[r,0],[-r,0],[0,r],[0,-r]]){
          const h=raw(x+dx,z+dz);
          if(h!==undefined&&Number.isFinite(h)){sum+=h;n++;}
        }
        if(n){sample=sum/n;break;}
      }
    }
    if(sample===undefined&&datum===undefined&&!hasSurvey(x,z))return;
    const reference=sample??route.sample(near(x,z).chainage).y;
    const water=baseLevel(x,z,reference,route.frame.toGlobal({x,y:reference,z}).height,datum);
    if(!partial||(reach?.width??4)>=20)return water;
    const {beyond,chainage}=near(x,z);
    if(beyond>=12)return water;
    const road=route.sample(chainage);
    return road.structure==='bridge'?water:coverLevel(water,road.y,beyond);
  }):undefined;
  for(let i=0;i<p.length;i+=3){
    const x=p[i]!+anchor.x,z=p[i+2]!+anchor.z;
    const land=water(x,z)?LAND.water:LAND.none;
    // A bridge can replace the mapped water with a street or a rail. Only
    // fill under a measured crossing, inside its channel and well below deck.
    const span=crossings.find(plane=>{
      const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing;
      return Math.abs(v)<c.halfWidthM&&plane.chainage+u>=c.waterFromM&&plane.chainage+u<=c.waterToM;
    });
    if(land!==LAND.water&&!span)continue;

    mapped[i/3]=1;
    const {chainage,lateral,beyond}=near(x,z);
    if(!map&&beyond<18&&route.sample(chainage).structure!=="bridge")continue;
    const y=p[i+1]!+anchor.y, original=route.frame.toGlobal({x,y,z}).height;
    if(!protect&&land!==LAND.water&&span&&original>span.crossing.levelCGVD2013M+span.crossing.geoidM+.75)continue;
    // Asked with the height of the drawn ground, which two road pieces share along their seam:
    // a brook up on a terrace must not take the level of the river in the valley below it.
    // In the outline of the river itself the river's course counts, however high a coarse cliff stands into it.
    const main=map?.river(x,z)?course(x,z):undefined;
    const reach=main&&main.width>=WIDE_M&&main.height<original+25&&main.height>original-160?main:course(x,z,original);
    let height=reach?.height, wake=0;
    // A course whose own heights went wrong (a valley side measured instead of the river) says nothing about the level here.
    // A wide river may stand well above the ground drawn under it, which has a coarse bed of its own, or deep in a gorge
    // that the ground is too coarse to show. A brook lies on its ground.
    const wide=(reach?.width??0)>=WIDE_M,over=(height??original)-original;
    const astray=!!map&&(over>(wide?25:HANGING_M)||over< -(reach===main?160:wide?18:5));
    if(astray)height=undefined;
    let gorge=false;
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
    if(scenery&&(height===undefined||Math.abs(height-original)>8&&!(map&&wide))){
      const canyon=riverLevelAt(scenery,chainage);
      if(canyon&&(!canyon.run.side||Math.sign(lateral)===canyon.run.side)&&
        Math.abs(Math.abs(lateral)-Math.abs(canyon.channelM))<canyon.run.halfWidthM*1.6){height=canyon.heightM;gorge=true;}
    }
    if(protect&&!span&&!(map&&gorge)&&(!map||!reach||astray)){
      // Only accept terrain from inside this channel. A neighbouring
      // mountain face across the bank cannot supply a water elevation.
      const samples:number[]=[];
      if(height===undefined||height-original>5||height-original< -18){
        for(const r of [4,12,24,48,96])for(let k=0;k<8;k++){
          const X=x+r*Math.cos(k*Math.PI/4),Z=z+r*Math.sin(k*Math.PI/4);
          if(use.at(X,Z)!==LAND.water||use.at((x+X)/2,(z+Z)/2)!==LAND.water)continue;
          const h=bed!.sampleHeight(X-anchor.x,Z-anchor.z);
          if(h!==undefined)samples.push(route.frame.toGlobal({x:X,y:h+anchor.y,z:Z}).height);
        }
        if(!map&&!reach&&!span&&samples.length<2&&samples.every(h=>Math.abs(h-original)>2))continue;
        height=channelDatum(height,samples,original);
      }
    }
    if(map&&!span&&!gorge){
      height??=original;
      if(!wide)height=Math.max(original-5,Math.min(original+HANGING_M,height));
    }
    const shared=grid?.(x,z);
    if(shared!==undefined)height=original+shared-y;
    if(height===undefined||!Number.isFinite(height)||!protect&&(height-original>5||height-original< -18))continue;
    let level=y+height-original;
    const deck=route.sample(chainage).structure==='bridge';
    const blocked=protect&&(!free(x,z,0,SETBACK_M)||nearBuilding(buildings,x,z,18)||onStationGround(route,chainage,lateral,SETBACK_M));
    if(graded&&(!partial||shared===undefined)&&!deck&&(reach?.width??4)<20)level=coverLevel(level,route.sample(chainage).y,beyond);
    const culvert=map&&!deck&&beyond<8&&(reach?.width??4)<20;
    if(culvert&&!graded)level=Math.min(level,route.sample(chainage).y-1.1);
    if(!culvert&&!free(x,z,0,protect?SETBACK_M:4,{foot:level,top:level})||onStationGround(route,chainage,lateral,protect?SETBACK_M:6)||nearBuilding(buildings,x,z,protect?18:5))continue;
    if(!culvert&&blocked&&level<=y){
      // The bed under an existing bridge is immutable inside the setback.
      if(!deck||y+.12>route.sample(chainage).y-2)continue;
      level=y+.12;
    }
    let inside=0;
    for(const r of [5,13,28]){
      if(use.at(x+r,z)!==LAND.water||use.at(x-r,z)!==LAND.water||
        use.at(x,z+r)!==LAND.water||use.at(x,z-r)!==LAND.water)break;
      inside++;
    }
    const depth=Math.max(level-y,Math.min(.38+(reach?.width??30)*.17,[.42,1.4,2.9,5.2][inside]!));
    const flow=map?Math.min(1.35,.62+.17*inside+.19*Math.sin(x*.14+z*.21)): .38+.21*inside;
    const vx=(reach?.vx??0)*flow,vz=(reach?.vz??0)*flow;
    const turn=wake*.32*Math.sin(chainage*.29);
    wet.set(i,{y:level-anchor.y,depth,vx:vx-vz*turn,vz:vz+vx*turn});
    if(!blocked&&!culvert&&['e','f','g','h','i','j'].includes(pack4.water)&&inside<2&&reach&&reach.kind){
      const bar=Math.max(0,Math.sin(x*.24+z*.12)*Math.cos(z*.38-x*.16));
      const rise=Math.max(0,bar-.58)*1.75;
      p[i+1]=level-anchor.y-Math.max(.09,Math.min(depth,.62))+rise;
    }
    else if(!blocked&&!culvert)p[i+1]=level-anchor.y-depth;
    else if(culvert)wet.get(i)!.depth=.35;
    else wet.get(i)!.depth=level-y;
  }
  if(waterAudit.on){
    // Every 3 m of ground, asked of the map itself: a creek narrower than a triangle counts too.
    let area=0;
    for(let k=0;k<indices.length;k+=3){
      const [a,b,c]=[indices[k]!*3,indices[k+1]!*3,indices[k+2]!*3];
      const size=Math.abs((p[b]!-p[a]!)*(p[c+2]!-p[a+2]!)-(p[c]!-p[a]!)*(p[b+2]!-p[a+2]!))*.5, n=Math.max(1,Math.min(24,Math.ceil(Math.sqrt(2*size)/3)));
      let hit=0;
      for(let i=0;i<n;i++)for(let j=0;j<2*(n-i)-1;j++){
        const u=(i+(j%2?2/3:1/3))/n, v=(Math.floor(j/2)+(j%2?2/3:1/3))/n, x=anchor.x+p[a]!+u*(p[b]!-p[a]!)+v*(p[c]!-p[a]!), z=anchor.z+p[a+2]!+u*(p[b+2]!-p[a+2]!)+v*(p[c+2]!-p[a+2]!);
        if(use.at(x,z)===LAND.water&&near(x,z).beyond>2)hit++;
      }
      area+=size*hit/(n*n);
    }
    mesh.mappedWaterM2=area;
  }
  if(map&&['a','b','d','e','f','g','h','i','j'].includes(pack4.water)){
    const sheet=sourceSheet(tile,use,(x,z,ground)=>{
      const {chainage,lateral,beyond}=near(x,z);
      if(nearBuilding(buildings,x,z,2)||onStationGround(route,chainage,lateral,2))return;
      const reach=course(x,z);
      // A shared uncut DEM sample is independent of the order tiles arrive.
      const reference=raw?.(x,z)??ground;
      const original=route.frame.toGlobal({x,y:reference,z}).height;
      const shared=grid?.(x,z);
      let y=shared??baseLevel(x,z,reference,original,reach?.height);
      const datum=reach?.height;
      if(datum===undefined&&!raw&&!grid&&!hasSurvey(x,z))y=ground+.19;
      const road=route.sample(chainage);
      if(graded&&(!partial||shared===undefined)&&road.structure!=='bridge'&&(reach?.width??4)<20)y=coverLevel(y,road.y,beyond);
      if(beyond<8&&road.structure!=='bridge'){
        if((reach?.width??4)>=20)return;
        if(!graded)y=Math.min(y,road.y-1.1);
      }else if(!free(x,z,0,1,{foot:y,top:y}))return;
      const pulse=['e','f','g','h','i','j'].includes(pack4.water)?.79+.28*Math.sin(x*.24+z*.12)+.17*Math.cos(z*.38-x*.16):1;
      const gain=Math.min(pulse,7.4/Math.max(.01,Math.hypot(reach?.vx??0,reach?.vz??0)));
      return {y,vx:(reach?.vx??0)*gain,vz:(reach?.vz??0)*gain};
    },['e','f','g','h','i','j'].includes(pack4.water)?2:pack4.water==='b'?6:3,pack4.water==='d'?undefined:(x,z)=>near(x,z).beyond,['g','h','i','j'].includes(pack4.water),!!grid,partial);
    if(sheet){mesh.inland=sheet;finishGround?.();return;}
  }
  if(!wet.size){finishGround?.();return;}
  const vertices:number[]=[],faces:number[]=[],flow:number[]=[],shore:number[]=[],ids=new Map<number,number>();
  const vertex=(a:number,b:number,w:Wet)=>{
    const key=a*p.length+b,existing=ids.get(key);
    if(existing!==undefined)return existing;
    const bank=p[b+1]!-w.y;
    // The limit is conservative at an embankment or a missing map cell.
    let t=a===b?0:Math.min(.86,w.depth/(w.depth+Math.max(.12,bank)));
    if(protect&&a!==b&&!mapped[b/3]){
      let lo=0,hi=1;
      for(let n=0;n<8;n++){
        const f=(lo+hi)*.5;
        if(water(anchor.x+p[a]+f*(p[b]-p[a]),anchor.z+p[a+2]+f*(p[b+2]-p[a+2])))lo=f;else hi=f;
      }
      // A creek narrower than the ground's own triangles would break up into scraps at its outline: there the bank's slope decides, as before.
      const wideM=lo*Math.hypot(p[b]!-p[a]!,p[b+2]!-p[a+2]!);
      if(wideM>NARROW_M||nearBuilding(buildings,anchor.x+p[a]!+t*(p[b]!-p[a]!),anchor.z+p[a+2]!+t*(p[b+2]!-p[a+2]!),4))t=Math.min(lo,w.depth/(w.depth+Math.max(0,bank)));
    }
    const edgeY=a===b?w.y:Math.min(w.y,p[a+1]!+(p[b+1]!-p[a+1]!)*t);
    const id=vertices.length/3;
    ids.set(key,id);
    vertices.push(p[a]!+(p[b]!-p[a]!)*t,edgeY,p[a+2]!+(p[b+2]!-p[a+2]!)*t);
    flow.push(w.vx*(1-t),w.vz*(1-t));
    shore.push(a===b?Math.min(32,Math.round(w.depth*12)):0);
    return id;
  };
  // The hem that hangs from a tile's edge is ground too, but nothing lies on it: water there would hang as a curtain.
  const upright=(a:number,b:number,c:number)=>{
    const ux=p[b]!-p[a]!,uy=p[b+1]!-p[a+1]!,uz=p[b+2]!-p[a+2]!,vx=p[c]!-p[a]!,vy=p[c+1]!-p[a+1]!,vz=p[c+2]!-p[a+2]!;
    return Math.abs(uz*vx-ux*vz)<.09*Math.hypot(uy*vz-uz*vy,ux*vy-uy*vx);
  };
  const poly:number[]=[];
  for(let i=0;i<indices.length;i+=3){
    if(!wet.has(indices[i]!*3)&&!wet.has(indices[i+1]!*3)&&!wet.has(indices[i+2]!*3))continue;
    if(upright(indices[i]!*3,indices[i+1]!*3,indices[i+2]!*3))continue;
    poly.length=0;
    for(let k=0;k<3;k++){
      const a=indices[i+k]!*3,b=indices[i+(k+1)%3]!*3,A=wet.get(a),B=wet.get(b);
      if(A){poly.push(vertex(a,a,A));if(!B)poly.push(vertex(a,b,A));}
      else if(B)poly.push(vertex(b,a,B));
    }
    for(let k=2;k<poly.length;k++)faces.push(poly[0]!,poly[k-1]!,poly[k]!);
  }
  finishGround?.();
  if(faces.length)mesh.inland={positions:Float32Array.from(vertices),indices:Uint32Array.from(faces),flow:Float32Array.from(flow),shore:Uint8Array.from(shore)};
}

/** Check the actual transported meshes too. Some verge triangles span tens of metres
 * and can extend past the point-wise map clearance. Reject the whole intersecting
 * triangle, including adjacent faces sharing its edge, before drawing or sampling. */
export function clearStructures(tile:{mesh:SurfaceMesh;anchor:Vec3},parts:readonly {kind:string;mesh:SurfaceMesh;anchor:Vec3}[]){
  const water=tile.mesh.inland;
  if(!water)return;
  if(trials.rivers!=="now"){
    const hosts=parts.filter(q=>["road","shoulder","building","rail"].includes(q.kind)).map(({mesh,anchor})=>{
      const positions=mesh.positions.slice();
      for(let i=0;i<positions.length;i+=3){
        positions[i]+=anchor.x-tile.anchor.x;
        positions[i+1]+=anchor.y-tile.anchor.y;
        positions[i+2]+=anchor.z-tile.anchor.z;
      }
      return {positions,indices:mesh.indices};
    });
    const shore:number[]=[];
    const cut=cutPavement({...water,uvs:Array.from(water.flow)},hosts,.12,{input:water.shore,output:shore});
    if(!cut.indices.length)delete tile.mesh.inland;
    else tile.mesh.inland={positions:cut.positions,indices:cut.indices,flow:Float32Array.from(cut.uvs),shore:Uint8Array.from(shore,Math.round)};
    return;
  }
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
