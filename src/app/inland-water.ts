import { mappedDeckSides } from '../world/directional-bridges';
import { directionalBridges } from '../world/generated/river-structures';
import {collapseWetBankSlivers} from '../world/wet-bank-slivers';
import type {SectionMeeting} from '../world/section-meeting';
import {bankCut} from '../world/river-bank';
import {fraserTributaryBank} from '../world/fraser-tributary-bank';
import {fraser232Survey} from '../world/fraser-232-tributary';
import {schkamLakeBank} from '../world/schkam-lake-bank';
import {closeGround} from '../world/close-ground';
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
import { crossSection, MEDIAN_BARRIER_WIDTH_M, MEDIAN_VERGE_M } from '../world/carriageway';
import { westboundProfile } from '../world/westbound';
import { linkPavementAt } from '../world/road-links';
import { onStationGround } from '../world/fuel-stations';
import type { Vec3 } from '../world/geodesy';
import { LAND } from '../world/land-classes';
import type { LandUse } from '../world/land-use';
import { nearBuilding, type PlacedBuilding } from '../world/roadside-buildings';
import type { WorldRoute } from '../world/route';
import { courseAt } from '../world/water-course';
import { besideRoute } from './tile-land';

/** Switched on by the map check only: measuring the mapped water costs time. */
export const waterAudit={on:false};
/** Ground this close to pavement or a building is never lowered. */
const SETBACK_M=8;
const NARROW_M=10;
/** A river lies at most this far below the coarse ground drawn into its own outline. */
const GORGE_M=220;
/** A brook further above its ground than this belongs to another valley. */
const HANGING_M=1.5;
/** Steeper than this a river is a cascade: it falls with its ground, like a brook. Its level is known only every few hundred metres. */
const CASCADE=.04;
/** The bank over a river is no water: so far above its level a place in its outline is the brink of the gorge, where the river itself lies beside it. */
const PERCHED_M=6;
/** And no brook is dug in deeper than this: down a slope it falls with its ground. */
const DUG_M=3;
/** The level of a river may stand so far above the coarse ground in its outline: less, the narrower it is, for only a wide one has a bed that the coarse ground doesn't show, and less, the steeper it is, since a level is known only every few hundred metres. */
const standsOver=({grade,width}:{grade:number;width:number})=>3+22*Math.max(0,1-grade/CASCADE)*Math.min(1,width/WIDE_M)**2;
const WIDE_M=40;
/** The deepest water and the longest side of a piece of ground that a brook still falls over. */
const FALL_DEPTH_M=5.5,FALL_SIDE_M=24;
/** A river course this far below the drawn ground is checked against the ground. */
/** How far around a point the ground of its channel is asked. */
const REACH_M=96;
/** Beside a river the land rises from the water at most this steeply (metres per metre) over the first metres, and is as it was at BANK_M. */
const BANK_RISE=.7,BANK_FOOT_M=.35,BANK_FULL_M=12,BANK_M=40;
/** A bank as high as a gorge is deep can't come down in that distance: from the first metres on it rises at most this steeply, as far as HIGH_BANK_M. */
const GORGE_RISE=1.4,HIGH_BANK_M=95;
/** Meet the unmodified survey at the outer edge of the high-bank correction.
 * The ordinary near-shore bank is unchanged. A hard cutoff at 95 m used to
 * produce metre-high cliffs between adjacent vertices of dry hillside. */
const GORGE_FADE_M=25;
export function highBankFade(distance:number){
  const t=Math.max(0,Math.min(1,(HIGH_BANK_M-distance)/GORGE_FADE_M));
  return t*t*(3-2*t);
}
/** A railway beside a river runs on a bench so far over the water, a little more for each metre from it: not on top of the coarse land's cliff. Past TRACK_FAR_M it stays with its land. */
const TRACK_UP_M=9,TRACK_RISE=.35,TRACK_NEAR_M=15,TRACK_FAR_M=50;
/** Banks lower than this keep their land and their railway. */
const HIGH_M=20;
/** The highest the land may stand over a river, so far from its shore. */
const gorgeSide=(d:number)=>BANK_FOOT_M+BANK_RISE*Math.min(d,BANK_FULL_M)+GORGE_RISE*Math.max(0,d-BANK_FULL_M);
const trackBench=(d:number)=>{
  const low=TRACK_UP_M+TRACK_RISE*d,t=Math.max(0,Math.min(1,(d-TRACK_NEAR_M)/(TRACK_FAR_M-TRACK_NEAR_M)));
  return low+Math.max(0,gorgeSide(d)-low)*t*t*(3-2*t);
};
/** The steepest side of a gorge, from the road down to the river. */
const STEEPEST=2;
export interface Sheet {
  positions:Float32Array; indices:Uint32Array; flow:Float32Array; shore:Uint8Array; depthM?:Float32Array;
}
interface Wet {y:number;depth:number;vx:number;vz:number;/** On the ground high above the river whose outline it lies in. */ perched?:boolean}

/** The sides of the ground where the next road piece begins: they follow the squares the ground is made of, not a line across the road.
 * Tells how far off the nearest is, up to a limit. */
function jointOf({mesh:{positions:p,indices:f},anchor}:{mesh:SurfaceMesh;anchor:Vec3},near:(x:number,z:number)=>{chainage:number;beyond:number},from:number,to:number){
  const beside=new Uint8Array(p.length/3),n=p.length/3,open=new Map<number,number>(),lines=new Map<number,number[]>();
  for(let i=0;i<n;i++){
    // Far from the road the next piece can begin beside any of its stations, on the inside of a bend. Close to it the ground also ends at the pavement.
    const {chainage:at,beyond}=near(p[3*i]!+anchor.x,p[3*i+2]!+anchor.z);
    beside[i]=beyond>60||Math.min(Math.abs(at-from),Math.abs(at-to))<80?1:0;
  }
  for(let i=0;i<f.length;i+=3){
    const a=f[i]!,b=f[i+1]!,c=f[i+2]!;
    if(beside[a]!+beside[b]!+beside[c]!<2)continue;
    const ux=p[3*b]!-p[3*a]!,uz=p[3*b+2]!-p[3*a+2]!,vx=p[3*c]!-p[3*a]!,vz=p[3*c+2]!-p[3*a+2]!;
    // The hem hangs straight down.
    if(Math.abs(uz*vx-ux*vz)<.01)continue;
    for(const [u,v] of [[a,b],[b,c],[c,a]] as const)if(beside[u]&&beside[v]){
      const key=Math.min(u,v)*n+Math.max(u,v);
      if(!open.delete(key))open.set(key,1);
    }
  }
  for(const key of open.keys()){
    const a=3*Math.floor(key/n),b=3*(key%n),line=[p[a]!+anchor.x,p[a+2]!+anchor.z,p[b]!+anchor.x,p[b+2]!+anchor.z] as const;
    for(let i=Math.floor(Math.min(line[0],line[2])/CELL_M);i<=Math.max(line[0],line[2])/CELL_M;i++)
      for(let j=Math.floor(Math.min(line[1],line[3])/CELL_M);j<=Math.max(line[1],line[3])/CELL_M;j++){
        const k=i*1048576+j,own=lines.get(k);
        if(own)own.push(...line);else lines.set(k,[...line]);
      }
  }
  return (x:number,z:number,limit:number)=>{
    let best=limit;
    for(let i=Math.floor((x-limit)/CELL_M);i<=(x+limit)/CELL_M;i++)for(let j=Math.floor((z-limit)/CELL_M);j<=(z+limit)/CELL_M;j++){
      const own=lines.get(i*1048576+j);
      if(own)for(let k=0;k<own.length;k+=4){
        const dx=own[k+2]!-own[k]!,dz=own[k+3]!-own[k+1]!,t=Math.max(0,Math.min(1,((x-own[k]!)*dx+(z-own[k+1]!)*dz)/(dx*dx+dz*dz||1)));
        best=Math.min(best,Math.hypot(x-own[k]!-t*dx,z-own[k+1]!-t*dz));
      }
    }
    return best;
  };
}
const CELL_M=32;

/** Build only after decimation. Shared terrain edges get the same bed/level intersection in either triangle. */
export function inlandWater(route:WorldRoute, tile:{mesh:SurfaceMesh;anchor:Vec3;uvs?:readonly number[]},use:LandUse,
  buildings:readonly PlacedBuilding[],from:number,to:number,/** Where the road goes on in another section. */ meets:{before?:SectionMeeting;after?:SectionMeeting}={}){
  const {mesh,anchor}=tile;
  const near=besideRoute(route);
  const clear=clearingBeside(route,near),finishGround=closeGround(tile,route,use,from,to,near,(x,z)=>!!clear(x,z,0,.5)&&!nearBuilding(buildings,x,z,2));
  const map=outline(use);
  // The parts of a split triangle keep its ground.
  const joint=jointOf(tile,near,from,to);
  const firstBankVertex=mesh.positions.length/3;
  const checked=!!directionalBridges[route.id]?.length||route.sections.some(section=>!!directionalBridges[section.route.id]?.length);
  bankGrid(tile,map,(x,z)=>near(x,z).beyond,(x,z)=>joint(x,z,.05)<.05,checked?(x,z)=>{
    const at=near(x,z),sides=mappedDeckSides(route,at.chainage);
    return at.beyond<6&&!!sides&&(sides.east||sides.west)&&!map.river(x,z);
  }:undefined);
  const {positions:p}=mesh,wet=new Map<number,Wet>();
  let {indices}=mesh;
  const water=map.hit;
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
  const mainCourse=(x:number,z:number,ground:number)=>{
    const reach=map.river(x,z)?course(x,z,undefined,true):undefined;
    return reach&&reach.grade<=CASCADE&&reach.height<ground+standsOver(reach)&&reach.height>ground-GORGE_M?reach:undefined;
  };
  /** A surveyed bridge datum wins over a valley estimate. Fade the correction into its approaches. */
  const gauged=(x:number,z:number,height:number|undefined)=>{
    for(const plane of crossings){
      const {u,v}=planeCoordinates(plane,x,z),c=plane.crossing,along=u+plane.chainage;
      const distance=Math.max(0,c.waterFromM-along,along-c.waterToM,Math.abs(v)-c.halfWidthM);
      if(distance>180)continue;
      const gauge=c.levelCGVD2013M+c.geoidM;
      return {height:gauge+((height??gauge)-gauge)*distance/180,wake:!distance&&Math.abs(v)<40?1-Math.abs(v)/40:0};
    }
    return {height,wake:0};
  };
  const onTrack=(x:number,z:number)=>{const kind=use.at(x,z);return kind===LAND.rail||kind===LAND.railyard;};
  /** How far a railway close by runs along the river, 1, rather than towards it, 0: to a bridge it comes at the height of its land. */
  const beside=(x:number,z:number)=>{
    const r=24,at:[number,number][]=[];
    for(let k=0;k<24;k++){const X=x+r*Math.cos(k*Math.PI/12),Z=z+r*Math.sin(k*Math.PI/12);if(onTrack(X,Z))at.push([X,Z]);}
    let far=0,turn=1;
    for(const a of at)for(const b of at){
      const l=Math.hypot(a[0]-b[0],a[1]-b[1]);
      if(l<=far)continue;
      far=l;turn=Math.abs((map.river(...a)?0:map.shore(...a,HIGH_BANK_M)??HIGH_BANK_M)-(map.river(...b)?0:map.shore(...b,HIGH_BANK_M)??HIGH_BANK_M))/l;
    }
    // Its line leaves the circle on two sides, or it ends here.
    return far<r?0:Math.max(0,Math.min(1,(.75-turn)/.35));
  };
  /** How far down the land may come beside a railway that keeps its height to a bridge: it stands on a spur with sides like the gorge's own, not on a needle. */
  const spur=(x:number,z:number)=>{
    for(let r=0;r<=HIGH_BANK_M/2;r+=6)for(let k=0;k<(r?Math.min(24,2*r):1);k++){
      const turn=2*Math.PI*k/Math.min(24,2*r||1),X=x+r*Math.cos(turn),Z=z+r*Math.sin(turn);
      if(onTrack(X,Z)){const along=beside(X,Z);return along>=1?Infinity:GORGE_RISE*r/(1-along);}
    }
    return Infinity;
  };
  /** How near the bench of a railway is, 0 to 1, and how far from the shore its middle lies there. */
  const track=(x:number,z:number)=>{
    let near=0,sum=0,count=0;
    for(const [r,share] of [[0,1],[5,1],[10,.5]] as const){
      for(let k=0;k<(r?8:1);k++){
        const X=x+r*Math.cos(k*Math.PI/4),Z=z+r*Math.sin(k*Math.PI/4);
        if(!onTrack(X,Z))continue;
        sum+=map.shore(X,Z,HIGH_BANK_M)??0;count++;near=Math.max(near,share);
      }
    }
    return {near,far:count?sum/count:0};
  };
  /** How freely the land may be shaped at a place: 0 beside a road, a railway or a building, 1 well away from them. */
  const room=(x:number,z:number,tracks=true)=>{
    const {chainage,lateral}=near(x,z);
    if(onStationGround(route,chainage,lateral,SETBACK_M)||nearBuilding(buildings,x,z,12)||!free(x,z,0,SETBACK_M))return 0;
    let part=free(x,z,0,SETBACK_M+10)&&!nearBuilding(buildings,x,z,20)?1:.5;
    for(const [r,left,track] of [[0,0,0],[5,0,0],[10,.35,0],[15,.7,0],[20,1,.35],[25,1,.7]] as const)if(track<part)for(let k=0;k<(r?8:1);k++){
      const kind=use.at(x+r*Math.cos(k*Math.PI/4),z+r*Math.sin(k*Math.PI/4));
      if(kind===LAND.street||kind===LAND.parking)part=Math.min(part,left);
      // A railway lies on a level bench with a wall beside it.
      else if(tracks&&(kind===LAND.rail||kind===LAND.railyard))part=Math.min(part,track);
    }
    return part;
  };
  const bankSurvey=route.id==='hwy1-hope-cache-creek-dev-v1'?(from<54700&&to>54400?fraserTributaryBank(route.frame.origin):from<61800&&to>60600?fraser232Survey(route.frame.origin).excavation:undefined):undefined;
  const schkamSurvey=route.id==='hwy1-hope-cache-creek-dev-v1'&&from<5100&&to>3800?schkamLakeBank(route.frame.origin):undefined;
  // Coarse land ends beside a river as high as it stands there: it comes down to the water over the last metres, as a bank does.
  // A brook that joins it comes down with the land. Only the place itself is asked, so two road pieces agree along their seam.
  for(let i=0;i<p.length;i+=3){
    const x=p[i]!+anchor.x,z=p[i+2]!+anchor.z,d=map.shore(x,z,HIGH_BANK_M);
    if(d===undefined||map.river(x,z))continue;
    const river=course(x,z,undefined,true);
    if(!river||river.kind===2||river.grade>CASCADE)continue;
    const y=p[i+1]!+anchor.y,original=route.frame.toGlobal({x,y,z}).height;
    let level=gauged(x,z,river.height).height!;
    for(const meeting of [meets.before,meets.after])if(meeting)level=meeting.level(x,z,level,original,true)!;
    const high=original-level,over=high-BANK_FOOT_M-d*BANK_RISE;
    if(over<=0||high>GORGE_M)continue;
    const t=Math.max(0,(d-BANK_FULL_M)/(BANK_M-BANK_FULL_M));
    let down=d<BANK_M?over*(1-t*t*(3-2*t))*room(x,z):0;
    // A cliff over a river deep in its gorge gives way whole, with the railway on it.
    const share=Math.min(1,(high-HIGH_M)/10);
    if(share>0){
      const {far,near:close}=track(x,z),side=gorgeSide(d),limit=close?side+(trackBench(far)-side)*close:side;
      down=Math.max(down,(high-limit)*share*room(x,z,false)*highBankFade(d));
      if(down>1)down=Math.min(down,spur(x,z));
    }
    const bounded=bankSurvey?.(x,z,y,down)??down;
    p[i+1]!-=river.kind===0?(schkamSurvey?.(x,z,y,bounded)??bounded):bounded;
  }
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
    const y=p[i+1]!+anchor.y, original=route.frame.toGlobal({x,y,z}).height;
    if(!protect&&land!==LAND.water&&span&&original>span.crossing.levelCGVD2013M+span.crossing.geoidM+.75)continue;
    // Asked with the height of the drawn ground, which two road pieces share along their seam:
    // a brook up on a terrace must not take the level of the river in the valley below it.
    // In the outline of the river itself the river's course counts, however high a coarse cliff stands into it.
    const main=mainCourse(x,z,original),reach=main??course(x,z,original);
    // Each piece knows only its own ground. Towards the next piece the water comes to the ground they share.
    const shared=(h:number)=>original+(h-original)*joint(x,z,REACH_M)/REACH_M;
    let height=reach?.height;
    // A course whose own heights went wrong (a valley side measured instead of the river) says nothing about the level here.
    // A wide river may stand well above the ground drawn under it, which has a coarse bed of its own, or deep in a gorge
    // that the ground is too coarse to show. A brook lies on its ground.
    const wide=!!main||(reach?.width??0)>=WIDE_M&&reach!.grade<=CASCADE,over=(height??original)-original;
    const astray=wide&&(over>(reach?standsOver(reach):25)||over< -(main?GORGE_M:18));
    if(astray)height=undefined;
    let gorge=false;
    const {height:measured,wake}=gauged(x,z,height);
    height=measured;
    // In a deep gorge the middle of the river may lie beyond the DEM strip. A brook on the gorge's wall is not that river, nor is a lake above the road.
    if(scenery&&(reach?.kind!==2||map.river(x,z))&&y<route.sample(chainage).y&&(height===undefined||Math.abs(height-original)>8&&!wide)){
      const canyon=riverLevelAt(scenery,chainage);
      if(canyon&&(!canyon.run.side||Math.sign(lateral)===canyon.run.side)&&
        Math.abs(Math.abs(lateral)-Math.abs(canyon.channelM))<canyon.run.halfWidthM*1.6&&
        // A river doesn't lie a hundred metres below the road at thirty from it: there the profile has lost its channel.
        route.sample(chainage).y-(y+canyon.heightM-original)<Math.abs(canyon.channelM)*STEEPEST){height=canyon.heightM;gorge=true;}
    }
    if(protect&&!span&&!gorge&&(!reach||astray)){
      // Only accept terrain from inside this channel. A neighbouring
      // mountain face across the bank cannot supply a water elevation.
      const samples:number[]=[];
      if(height===undefined||height-original>5||height-original< -18){
        for(const r of [4,12,24,48,REACH_M])for(let k=0;k<8;k++){
          const X=x+r*Math.cos(k*Math.PI/4),Z=z+r*Math.sin(k*Math.PI/4);
          if(use.at(X,Z)!==LAND.water||use.at((x+X)/2,(z+Z)/2)!==LAND.water)continue;
          const h=bed!.sampleHeight(X-anchor.x,Z-anchor.z);
          if(h!==undefined)samples.push(route.frame.toGlobal({x:X,y:h+anchor.y,z:Z}).height);
        }
        const datum=channelDatum(height,samples,original);
        height=datum===undefined?undefined:shared(datum);
      }
    }
    // Two sections know a river by their own readings, metres apart: they agree where they meet.
    for(const meeting of [meets.before,meets.after])if(meeting)height=meeting.level(x,z,height,original,map.river(x,z));
    if(!span&&!gorge){
      height??=original;
      if(!wide||astray)height=Math.max(original-DUG_M,Math.min(original+HANGING_M,height));
    }
    if(height===undefined||!Number.isFinite(height)||!protect&&(height-original>5||height-original< -18))continue;
    let level=y+height-original;
    const sample=route.sample(chainage),sides=mappedDeckSides(route,chainage),deck=sample.structure==='bridge'||!!sides?.west;
    // Separate deck footprints can bound a genuine open channel. The usual
    // combined highway setback incorrectly treats the entire skew median as
    // one solid road. Allow only mapped water safely between real parapets,
    // outside any nearby mapped link, and interpolate the two bed approaches.
    const w=land===LAND.water&&sides?.east&&sides.west&&!map.river(x,z)?westboundProfile(route.id,chainage,sample.width):undefined;
    const eastEdge=w?crossSection(sample.width).vergeLeftM-MEDIAN_BARRIER_WIDTH_M:Infinity;
    const westEdge=w?w.pavedInnerM+MEDIAN_VERGE_M+MEDIAN_BARRIER_WIDTH_M:-Infinity;
    const openMedian=!!w&&lateral>westEdge&&lateral<eastEdge&&!linkPavementAt(route,x,z,chainage,.5).length;
    if(openMedian&&bed){
      // Road normal is a stable cross-median coordinate even where the brook
      // is skewed. Require both endpoint samples to be in the mapped channel.
      const nx=Math.cos(sample.heading),nz=-Math.sin(sample.heading);
      const edgeBed=(d:number)=>{const X=x+(d-lateral)*nx,Z=z+(d-lateral)*nz;return water(X,Z)?bed.sampleHeight(X-anchor.x,Z-anchor.z):undefined;};
      const a=edgeBed(westEdge-.8),b=edgeBed(eastEdge+.8);
      if(a!==undefined&&b!==undefined){const t=(lateral-westEdge+.8)/(eastEdge-westEdge+1.6);level=Math.max(y-DUG_M,Math.min(y+HANGING_M,anchor.y+a+(b-a)*t+.12));}
    }
    // Under a high bridge the land's coarse heights fill a gorge that the river has cut: there it is dug out like anywhere else.
    const cut=deck&&!!main&&y-level>4&&sample.y-y>3;
    const blocked=!openMedian&&!cut&&protect&&(!free(x,z,0,SETBACK_M)||nearBuilding(buildings,x,z,18)||onStationGround(route,chainage,lateral,SETBACK_M));
    const culvert=!deck&&beyond<8&&(reach?.width??4)<20;
    if(culvert)level=Math.min(level,route.sample(chainage).y-1.1);
    if(!culvert&&!openMedian&&!free(x,z,0,protect?SETBACK_M:4,{foot:level,top:level})||onStationGround(route,chainage,lateral,protect?SETBACK_M:6)||nearBuilding(buildings,x,z,protect?18:5))continue;
    if(!culvert&&blocked&&level<=y){
      // The bed under an existing bridge is immutable inside the setback.
      // High over the river it is the bridge's own bank, and no water comes down over that.
      if(!deck||y+.12>route.sample(chainage).y-2||y-level>PERCHED_M)continue;
      level=y+.12;
    }
    let inside=0;
    for(const r of [5,13,28]){
      if(use.at(x+r,z)!==LAND.water||use.at(x-r,z)!==LAND.water||
        use.at(x,z+r)!==LAND.water||use.at(x,z-r)!==LAND.water)break;
      inside++;
    }
    const depth=Math.max(level-y,Math.min(.38+(reach?.width??30)*.17,[.42,1.4,2.9,5.2][inside]!));
    const surge=reach?.kind?Math.min(1.2,.48+Math.sqrt(reach.grade)*3.5):1;
    const flow=Math.min(1.28,surge*(.62+.17*inside+.19*Math.sin(x*.14+z*.21)));
    const vx=(reach?.vx??0)*flow,vz=(reach?.vz??0)*flow;
    const turn=wake*.32*Math.sin(chainage*.29);
    wet.set(i,{y:level-anchor.y,depth,vx:vx-vz*turn,vz:vz+vx*turn,perched:!!reach&&reach.kind!==2&&!gorge&&reach.height<height-PERCHED_M});
    if(!blocked&&!culvert)p[i+1]=level-anchor.y-depth;
    else if(culvert)wet.get(i)!.depth=.35;
    else wet.get(i)!.depth=level-y;
  }
  // closeGround will reconstruct the material lists from the repaired mesh.
  if(finishGround&&!mesh.groundCover){
    indices=mesh.indices=collapseWetBankSlivers(p,indices,(a,b)=>{
      if(a<firstBankVertex||b<firstBankVertex||!mapped[a]||!mapped[b])return false;
      const A=wet.get(3*a),B=wet.get(3*b);
      return !!A&&!!B&&!A.perched&&!B.perched&&Math.abs(A.y-B.y)<.01&&Math.abs(A.depth-B.depth)<.01&&
        Math.hypot(A.vx-B.vx,A.vz-B.vz)<.02&&Math.abs(A.y-A.depth-p[3*a+1]!)<.01&&Math.abs(B.y-B.depth-p[3*b+1]!)<.01;
    });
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
  if(!wet.size){finishGround?.();return;}
  const vertices:number[]=[],faces:number[]=[],flow:number[]=[],shore:number[]=[],depthM:number[]=[],ids=new Map<number,number>();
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
    // The sheet runs on past the mapped outline, and the picture ends it there: a clean shore over coarse ground.
    const shaderEdge=a!==b&&!mapped[b/3];
    let edgeCode=0;
    if(shaderEdge){
      const cut=bankCut(water,anchor.x+p[a],anchor.z+p[a+2],p[b]-p[a],p[b+2]-p[a+2]);
      // Encode a negative distance outside the mapped outline. Use the
      // same depth units as the wet endpoint to interpolate the zero.
      if(cut&&cut<.96){
        const depth=Math.max(1,Math.min(32,Math.round(w.depth*12)));
        const extra=Math.min(8,Math.floor(depth*(1/cut-1)));
        if(extra>0){t=cut*(1+extra/depth);edgeCode=64+extra;}
      }
    }
    const edgeY=a===b?w.y:Math.min(w.y,p[a+1]!+(p[b+1]!-p[a+1]!)*t);
    const id=vertices.length/3;
    ids.set(key,id);
    vertices.push(p[a]!+(p[b]!-p[a]!)*t,edgeY,p[a+2]!+(p[b+2]!-p[a+2]!)*t);
    flow.push(w.vx*(1-t),w.vz*(1-t));
    depthM.push(a===b?Math.max(0,w.depth):0);
    shore.push(a===b?Math.max(1,Math.min(32,Math.round(w.depth*12))):edgeCode);
    return id;
  };
  // The hem that hangs from a tile's edge is ground too, but nothing lies on it: water there would hang as a curtain.
  const upright=(a:number,b:number,c:number)=>{
    const ux=p[b]!-p[a]!,uy=p[b+1]!-p[a+1]!,uz=p[b+2]!-p[a+2]!,vx=p[c]!-p[a]!,vy=p[c+1]!-p[a+1]!,vz=p[c+2]!-p[a+2]!;
    return Math.abs(uz*vx-ux*vz)<.09*Math.hypot(uy*vz-uz*vy,ux*vy-uy*vx);
  };
  // A brook that comes over a cliff falls down its face, as the ground there does. Between levels that don't lie on their ground no water hangs.
  const falling=(...corners:number[])=>{
    let low=Infinity,high=-Infinity,l=0,deep=0;
    corners.forEach((c,k)=>{
      const w=wet.get(c),d=corners[(k+1)%3]!;
      if(w){low=Math.min(low,w.y);high=Math.max(high,w.y);deep=Math.max(deep,w.y-p[c+1]!);}
      l=Math.max(l,Math.hypot(p[c]!-p[d]!,p[c+2]!-p[d+2]!));
    });
    return high-low>Math.max(3,.6*l)?deep>FALL_DEPTH_M||l>FALL_SIDE_M?'none':'fall':undefined;
  };
  // The brink of a gorge lies in the river's outline too where the land is coarse. The river itself is below it, and doesn't come down over it.
  for(let i=0;i<indices.length;i+=3){
    const corners=[0,1,2].map(k=>indices[i+k]!*3),known=corners.map(c=>wet.get(c));
    if(!known.some(w=>w?.perched)||!known.some(w=>w&&!w.perched)||!falling(...corners))continue;
    const low=Math.min(...known.map(w=>w?.y??Infinity));
    corners.forEach((c,k)=>{if(known[k]?.perched&&known[k]!.y>low+3)wet.delete(c);});
  }
  const poly:number[]=[];
  for(let i=0;i<indices.length;i+=3){
    if(!wet.has(indices[i]!*3)&&!wet.has(indices[i+1]!*3)&&!wet.has(indices[i+2]!*3))continue;
    if(upright(indices[i]!*3,indices[i+1]!*3,indices[i+2]!*3))continue;
    if(falling(indices[i]!*3,indices[i+1]!*3,indices[i+2]!*3)==='none')continue;
    poly.length=0;
    for(let k=0;k<3;k++){
      const a=indices[i+k]!*3,b=indices[i+(k+1)%3]!*3,A=wet.get(a),B=wet.get(b);
      if(A){poly.push(vertex(a,a,A));if(!B)poly.push(vertex(a,b,A));}
      else if(B)poly.push(vertex(b,a,B));
    }
    for(let k=2;k<poly.length;k++)faces.push(poly[0]!,poly[k-1]!,poly[k]!);
  }
  downhill(vertices,faces,flow);
  finishGround?.();
  if(faces.length)mesh.inland={positions:Float32Array.from(vertices),indices:Uint32Array.from(faces),flow:Float32Array.from(flow),shore:Uint8Array.from(shore),depthM:Float32Array.from(depthM)};
}

/** Where the sheet falls steeply its water runs down it, whichever way the mapped course goes there: from the first slope on more and more, wholly from the second on. */
const SLOPES=[.15,.45] as const;
/** Water moves so fast on a slope, and so much faster for each metre it drops per metre, up to one, metres per second. */
const FALL_MS=1.5,FALLS_MS=2.5;
export function downhill(p:ArrayLike<number>,faces:ArrayLike<number>,flow:number[]){
  const way=new Map<number,[number,number]>();
  for(let i=0;i<faces.length;i+=3){
    const [a,b,c]=[faces[i]!*3,faces[i+1]!*3,faces[i+2]!*3];
    const ux=p[b]!-p[a]!,uy=p[b+1]!-p[a+1]!,uz=p[b+2]!-p[a+2]!,vx=p[c]!-p[a]!,vy=p[c+1]!-p[a+1]!,vz=p[c+2]!-p[a+2]!;
    // The normal's level part points down the slope once it points up; its length is the slope times the area seen from above.
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    if(ny<0){nx=-nx;ny=-ny;nz=-nz;}
    if(ny<1e-4||Math.hypot(nx,nz)<SLOPES[0]*ny)continue;
    for(let j=0;j<3;j++){const v=faces[i+j]!,sum=way.get(v)??[0,0];sum[0]+=nx;sum[1]+=nz;way.set(v,sum);}
  }
  const area=new Map<number,number>();
  for(let i=0;i<faces.length;i+=3){
    const [a,b,c]=[faces[i]!*3,faces[i+1]!*3,faces[i+2]!*3],seen=Math.abs((p[b]!-p[a]!)*(p[c+2]!-p[a+2]!)-(p[c]!-p[a]!)*(p[b+2]!-p[a+2]!));
    for(let j=0;j<3;j++)area.set(faces[i+j]!,(area.get(faces[i+j]!)??0)+seen);
  }
  for(const [v,[x,z]] of way){
    const l=Math.hypot(x,z),steep=l/area.get(v)!,share=Math.min(1,(steep-SLOPES[0])/(SLOPES[1]-SLOPES[0]));
    if(share<=0)continue;
    const fast=Math.max(FALL_MS+FALLS_MS*Math.min(1,steep),Math.hypot(flow[2*v]!,flow[2*v+1]!));
    flow[2*v]=flow[2*v]!*(1-share)+x/l*fast*share;flow[2*v+1]=flow[2*v+1]!*(1-share)+z/l*fast*share;
  }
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
    const shore:number[]=[],depthOut=water.depthM?[] as number[]:undefined;
    const cut=cutPavement({...water,uvs:Array.from(water.flow)},hosts,.12,{input:water.shore,output:shore,depth:water.depthM,depthOut});
    if(!cut.indices.length)delete tile.mesh.inland;
    else tile.mesh.inland={positions:cut.positions,indices:cut.indices,flow:Float32Array.from(cut.uvs),shore:Uint8Array.from(shore,Math.round),depthM:depthOut?Float32Array.from(depthOut):undefined};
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
