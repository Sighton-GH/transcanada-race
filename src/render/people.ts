export function plantedFoot(phase:number){return phase<=.5?.305-1.22*phase:-.305+.61*(.5-.5*Math.cos((phase-.5)*2*Math.PI));}
import '@babylonjs/core/Meshes/thinInstanceMesh';
import {MeshBuilder} from '@babylonjs/core/Meshes/meshBuilder';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {Scene} from '@babylonjs/core/scene';
import type {SceneCar,SceneView} from './road-scenes';
import type {WorldRoute} from '../world/route';
import {roadScenes,roadSpot} from '../world/road-scenes';
import {stationsForRoute,stationSection} from '../world/fuel-stations';
import {FORECOURT_RISE_M} from '../world/station-ground';
import type {Vec3} from '../world/geodesy';

export function approachFoot(current:number,wanted:number,speed:number,dt:number){
 const reach=Math.max(0,dt)*speed;
 return current+Math.min(reach,Math.max(-reach,wanted-current));
}
import type {WorldActorScene} from '../ai/world-actors';
import {getVehicleDefinition} from '../vehicles';
import {crewWalk,doorAt,emptyWalk,excursion,EXIT_M,springPose,threatened} from '../ai/crew-motion';
import {CREW,CrewFigure,type Aim,type CarBox} from './crew-figures';
import type {ReplayVehicle} from '../race/replay';
import {validReplayCrew,type CrewAnchor,type CrewBase,type CrewPerson,type PresentedCrew,type ReplayCrew} from '../race/replay-crew';
const cm=(n:number)=>Math.round(n*100),mr=(n:number)=>Math.round(Math.atan2(Math.sin(n),Math.cos(n))*1000);
function packCrewAnchor(v:CrewBase,f:Aim):CrewAnchor{
 const c=Math.cos(v.heading),s=Math.sin(v.heading),x=f.x-v.position.x,z=f.z-v.position.z;
 return [cm(x*c-z*s),cm(f.y-v.position.y),cm(x*s+z*c),mr(f.heading-v.heading)];
}
function unpackCrewAnchor(v:CrewBase,a:readonly [number,number,number,number,...number[]]):Aim{
 const c=Math.cos(v.heading),s=Math.sin(v.heading),x=a[0]/100,z=a[2]/100;
 return {x:v.position.x+c*x+s*z,y:v.position.y+a[1]/100,z:v.position.z-s*x+c*z,heading:v.heading+a[3]/1000};
}
function packCrewPerson(v:CrewBase,f:CrewFigure,p:Path):CrewPerson{
 const action=p.action??0;
 return [...packCrewAnchor(v,f),Math.floor(p.seed*137),f.walked>0?Math.max(1,cm(f.walked)):0,cm(f.swing),cm(f.crouch),action>.1?Math.max(11,cm(action)):Math.min(10,cm(action)),cm(p.wave??0)];
}
interface Path { /** Still bent from the seat, 0..1. */crouch?:number;/** How far the legs swing, 0 standing; without it they do as soon as somebody walks. */swing?:number; role?:number; action?:number; wave?:number; motion?:{time:number;at:number;forward:boolean;walk:number;pause:number}; a:Vec3; b:Vec3; seed:number; work:boolean; cycle:boolean; crossing?:boolean }
type Actor=WorldActorScene['ground'] extends ReadonlyMap<string,infer A>?A:never;
/** Whoever came with one vehicle: the one who drives, a second medic, and what they carry or put down. */
interface Team {seenS:number;lead:Path;mate:Path;leader:CrewFigure;partner:CrewFigure;/** The stretcher, from the moment it is out of the van. */bed:{x:number;y:number;z:number;heading:number}|null;/** Where flares were laid. */flares:Aim|null}
const turnTo=(x:number,z:number)=>Math.atan2(x,z);
/** Beside the way of a car that is about to run somebody over, on the side where they already are; null with no such car. */
export function dodge(x:number,z:number,cars:readonly CarBox[]):{x:number;z:number}|null{
 for(const car of cars){
  if(Math.abs(car.speedMps)<.6||!threatened(x,z,[car]))continue;
  const s=Math.sin(car.heading),c=Math.cos(car.heading),across=(x-car.x)*c-(z-car.z)*s,by=(across<0?-1:1)*(car.halfWidthM+1.5)-across;
  return {x:x+c*by,z:z-s*by};
 }
 return null;
}
const groups=new WeakMap<Scene,Set<Path[]>>();
function paths(scene:Scene){
 let set=groups.get(scene);if(!set){set=new Set();groups.set(scene,set);}return set;
}
function path(a:Vec3,b:Vec3,work=false,street=false){
 const seed=Math.abs(Math.sin(Math.round(a.x)*13+Math.round(a.z)*37)*451.37)%1;
 return {a,b,seed,work,cycle:street&&seed>.78&&Math.hypot(a.x-b.x,a.z-b.z)>10};
}
export function addWalks(scene:Scene,points:Float32Array,o:Vec3,crossings:readonly number[]=[],cycles:readonly number[]=[]){
 const list:Path[]=[],set=paths(scene);
 const at=(i:number)=>({x:points[i]!+o.x,y:points[i+1]!+o.y,z:points[i+2]!+o.z});
 for(let i=0;i<points.length;i+=6)list.push(path(at(i),at(i+3),false,true));
 for(const index of cycles){if(list[index])list[index]!.cycle=true;}
 for(const index of crossings){
  const p=list[index];if(p){p.crossing=true;p.cycle=false;}
 }
 set.add(list);return ()=>set.delete(list);
}

/** Exclude the swept vehicle footprint, including reversing, with a radial
 * fallback for slides. No person has a collider, damage state or reward. */
export function clearOfCars(x:number,z:number,cars:readonly SceneCar[]){
 for(const c of cars){
  const dx=x-c.x,dz=z-c.z;
  const reach=9+c.halfLengthM+c.halfWidthM+Math.abs(c.speedMps);
  if(Math.abs(dx)>reach||Math.abs(dz)>reach)continue;
  const r=4+Math.hypot(c.halfLengthM,c.halfWidthM)+Math.abs(c.speedMps)*.18;
  if(dx*dx+dz*dz<r*r)return false;
  const along=dx*Math.sin(c.heading)+dz*Math.cos(c.heading);
  if(Math.abs(along-Math.max(Math.min(0,c.speedMps*.65),Math.min(along,Math.max(0,c.speedMps*.65))))<r&&Math.abs(dx*Math.cos(c.heading)-dz*Math.sin(c.heading))<c.halfWidthM+3)return false;
 }
 return true;
}

// Intersect two circles around the hip and foot. Keep the knee forward
// of the straight line at heel strike and release it during swing.
export function kneeOffset(rise:number,reach:number){
 const run=Math.max(.001,Math.hypot(rise,reach));
 return Math.sqrt(Math.max(0,.47*.47-run*run*.25))/run;
}
const MAX=2200;
const coats=[0x942f1e,0x164d60,0xdd8022,0x30244d,0x297353,0x872746];
const skin=[0xd99666,0x713c24,0xb67343,0xf4bb91];
/** A figure's own axes in the drawn scene: `s` and `c` of the way it looks, and how far it is bent down. */
interface Frame {x:number;y:number;z:number;s:number;c:number;scale:number;drop:number}
/** All body parts, packs and bicycles share one instanced draw. */
export class People {
 responders?:WorldActorScene['ground'];
 private readonly walk=emptyWalk();
 private readonly teams=new WeakMap<object,Team>();private readonly close:CarBox[]=[];
 private presentedCrews=new Map<string,PresentedCrew>();
 private warnedCrew=false;
 recordedCrews():ReadonlyMap<string,PresentedCrew>{return this.presentedCrews;}

 /** Height of the ground at a place in the route's frame, near an expected height; the game sets it. */
 floor?:(x:number,z:number,y:number)=>number|undefined;
 private readonly matrix=new Float32Array(MAX*16);
 private readonly colour=new Float32Array(MAX*4);
 private readonly mesh;
 private readonly local:Path[]=[];
 private readonly groups;
 private count=0;
 private lastPlan?:SceneView['plan'];
 private works:Path[]=[];
 constructor(scene:Scene,private readonly route:WorldRoute){
  this.groups=paths(scene);
  const m=this.mesh=MeshBuilder.CreateSphere('walkers',{diameter:1,segments:3},scene);
  const mat=new StandardMaterial('clothing',scene);mat.specularColor=Color3.Black();
  m.material=mat;m.isPickable=false;m.alwaysSelectAsActiveMesh=true;m.setEnabled(false);
  m.thinInstanceSetBuffer('matrix',this.matrix,16,false);m.thinInstanceSetBuffer('color',this.colour,4,false);
  for(const station of stationsForRoute(route.id)){
   const at=station.chainageM,side=stationSection(route.twoWayAt(at))(route.sample(at).width).vergeRightM+13.6;
   const point=(d:number)=>{const p=roadSpot(route,at+d,side);p.y+=FORECOURT_RISE_M;return p;};
   this.local.push(path(point(3),point(15)),path(point(-15),point(-4)));
  }
 }
 prewarm(){return this.mesh.material!.forceCompilationAsync(this.mesh,{useInstances:true});}
 update(view:SceneView,level:number,wet:number,winter:boolean,replay?:readonly ReplayVehicle[]){
  if(this.lastPlan!==view.plan){
   this.lastPlan=view.plan;this.works=[];
   for(const s of roadScenes(this.route,view.plan))if(s.kind==='construction'&&s.side==='right'&&s.outerM-s.lineM>2.5){
    const at=s.closedFromM+8;
    this.works.push(path(roadSpot(this.route,at,s.outerM-1),roadSpot(this.route,at+4,s.outerM-1),true));
   }
  }
  this.count=0;this.presentedCrews=new Map();
  const eyeX=view.origin.x+view.camera.x,eyeZ=view.origin.z+view.camera.z;
  const density=(view.sunHeight<0?.15:1)*(1-wet*.68)*(winter?.7:1);
  let shown=0;
  const visit=(list:Path[])=>{
   for(const p of list){
    if(shown>=(level?12:2)||this.count>MAX-102)return;
    const {a,b,seed,work,cycle}=p;
    if(!work&&(seed>density||cycle&&winter))continue;
    if(Math.abs(a.x-eyeX)>265||Math.abs(a.z-eyeZ)>265)continue;
    const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz);
    if(len<1)continue;
    const speed=view.reducedMotion?0:cycle?3.2:1.14+seed*.24;
    const span=len/speed,elapsed=view.timeS+seed*71;
    let forward=!speed||Math.floor(elapsed/(span+1.8))%2===0;
    const d=speed?Math.min(len,elapsed%(span+1.8)*speed):len*.5;
    let along=forward?d:len-d;
    // Wait on the verge when a car is approaching a minor street crossing.
    // On a normal path back away along the already checked strip only.
    let retreat=0,blocked=false;
    const motion=p.motion,dt=motion?view.timeS-motion.time:0;
    const track=speed&&motion&&dt>=0&&dt<.6;
    if(track&&p.crossing)along=approachFoot(motion!.at,motion!.forward?len:0,speed,dt);
    for(const car of view.cars){
     if(Math.abs(car.speedMps)<3)continue;
     const rx=a.x+dx*along/len-car.x,rz=a.z+dz*along/len-car.z;
     if(rx*rx+rz*rz>(22+Math.abs(car.speedMps)*1.6)**2)continue;
     const ahead=(rx*Math.sin(car.heading)+rz*Math.cos(car.heading))*Math.sign(car.speedMps);
     if(ahead<0||Math.abs(rx*Math.cos(car.heading)-rz*Math.sin(car.heading))>car.halfWidthM+6)continue;
     const closing=Math.max(0,Math.min(1,2-ahead/Math.abs(car.speedMps)));
     if(p.crossing&&closing>0){
       blocked=true;
       along=track?(motion!.at<len*.5?0:len):forward?0:len;
       break;
     }
     if(!cycle&&closing>retreat){
      const side=rx*dx+rz*dz>0?1:-1;
      along=Math.max(0,Math.min(len,along+side*(closing-retreat)*1.35));
      retreat=closing;
     }
    }
    let gait=d===len||!speed||along===0||along===len?0:forward?along:len-along;
    if(speed){
     if(!track)p.motion={time:view.timeS,at:along,forward,walk:gait,pause:0};
     else if(motion){
      const previous=motion.at;
      if(p.crossing){
       if(blocked){
        motion.forward=along===len;
        motion.pause=.55;
       }else if(motion.pause>0){
        motion.pause=Math.max(0,motion.pause-dt);
        along=previous;
        if(!motion.pause)motion.forward=previous<len*.5;
       }else if(previous===(motion.forward?len:0)){
        motion.pause=1.8;
        along=previous;
       }
      }
      along=approachFoot(previous,along,blocked?2.3:speed,dt);
      const travel=along-previous;
      if(Math.abs(travel)>.00001){
       motion.forward=travel>0;
       motion.walk+=Math.abs(travel);
      }
      forward=motion.forward;
      motion.time=view.timeS;motion.at=along;
      gait=motion.walk;
     }
    }
    const t=along/len,x=a.x+dx*t,z=a.z+dz*t,y=a.y+(b.y-a.y)*t;
    const range=(x-eyeX)**2+(z-eyeZ)**2;
    if(range>(level?250:95)**2||!clearOfCars(x,z,view.cars))continue;
    this.figure(x-view.origin.x,y-view.origin.y,z-view.origin.z,(forward?1:-1)*dx/len,(forward?1:-1)*dz/len,p,gait,range>95**2,winter||wet>.25);
    shown++;
   }
  };
  if(replay)this.drawRecordedCrews(replay,view,eyeX,eyeZ);else this.crews(view,eyeX,eyeZ);
  visit(this.works);visit(this.local);
  for(const list of this.groups){if(shown>=(level?12:2))break;visit(list);}
  if(this.mesh.isEnabled()!==!!this.count)this.mesh.setEnabled(!!this.count);
  if(!this.count)return;
  this.mesh.thinInstanceCount=this.count;
  this.mesh.thinInstanceBufferUpdated('matrix');this.mesh.thinInstanceBufferUpdated('color');
 }
 /** The crews of a crash scene, an officer at the window, a driver who waits. */
 private crews(view:SceneView,eyeX:number,eyeZ:number){
  if(!this.responders)return;
  let atWindow=false;
  for(const actor of this.responders.values()){
   const v=actor.vehicle,t=v.crewTime;let team=this.teams.get(actor);
   if(t===undefined&&!team)continue;
   if(Math.abs(v.speedMps)>3||v.carriedBy||v.destroyed||this.count>1500){this.teams.delete(actor);continue;}
   if(Math.hypot(v.position.x-eyeX,v.position.z-eyeZ)>210){this.teams.delete(actor);continue;}
   if(!team){
    const role=actor.crew?.slot??(actor.incident?4:0);
    team={seenS:view.timeS,lead:{...path(v.position,v.position,true),role},mate:{...path({...v.position,x:v.position.x+3},v.position,true),role},leader:new CrewFigure(),partner:new CrewFigure(),bed:null,flares:null};
    this.teams.set(actor,team);
   }
   const dt=Math.max(0,view.timeS-team.seenS);team.seenS=view.timeS;
   const cue:ReplayCrew={role:team.lead.role as ReplayCrew['role']};
   const second=this.pose(actor,team,view,dt,atWindow,cue);atWindow||=second;
   const far=Math.hypot(v.position.x-eyeX,v.position.z-eyeZ)>70;
   for(const [who,look] of [[team.leader,team.lead],[team.partner,team.mate]] as const){
    if(!who.shown||this.close.some(c=>Math.abs(c.speedMps)>2.5&&threatened(who.x,who.z,[{...c,speedMps:0,halfWidthM:c.halfWidthM-.4,halfLengthM:c.halfLengthM-.4}])))continue;
    look.crouch=who.crouch;look.swing=who.swing;
    const count=this.count;
    this.figure(who.x-view.origin.x,who.y-view.origin.y,who.z-view.origin.z,Math.sin(who.heading),Math.cos(who.heading),look,who.walked,far,false);
    if(this.count>count)cue[who===team.leader?'lead':'mate']=packCrewPerson(v,who,look);
   }
   if(cue.lead||cue.mate||cue.bed||cue.flares||cue.hose){
    if(validReplayCrew(cue))this.presentedCrews.set(actor.id,{base:{position:{...v.position},heading:v.heading},cue});
    else if(!this.warnedCrew){this.warnedCrew=true;console.warn('A rendered roadside crew exceeded replay pose bounds');}
   }
   if(t===undefined&&!team.leader.shown&&!team.partner.shown)this.teams.delete(actor);
  }
 }
 /** Moves one vehicle's crew on by a frame. Returns whether its officer is at the player's window. */
 private pose(actor:Actor,team:Team,view:SceneView,dt:number,windowTaken:boolean,cue:ReplayCrew):boolean{
  const v=actor.vehicle,t=v.crewTime,def=getVehicleDefinition(v.definitionId),role=team.lead.role!,s=Math.sin(v.heading),c=Math.cos(v.heading),under=v.position.y-def.cogHeightM,wide=def.widthM/2,tail=-def.lengthM/2;
  const door=def.id.startsWith('aid-')?doorAt(def.lengthM):def.lengthM*.12;
  const at=(x:number,z:number,up=0,look=0):Aim=>({x:v.position.x+c*x+s*z,y:under+up,z:v.position.z-s*x+c*z,heading:v.heading+look});
  const cars=this.close;cars.length=0;
  for(const car of view.cars)if((car.x-v.position.x)**2+(car.z-v.position.z)**2<90**2)cars.push(car);
  const {leader,partner}=team,len=def.lengthM+2,mission=actor.crew?.route,leg=this.walk;
  let aim:Aim|null=null,window=false,work=0,mate:Aim|null=null,load=1,patient=false;
  if(t!==undefined&&mission){
   const end=crewWalk(leg,mission,t,def.widthM,def.lengthM);load=leg.load;patient=leg.patient;
   if(t>1&&t<end-CREW.exitS)aim=at(leg.x,leg.z,leg.height,leg.working?turnTo(2.1,2.7*Math.sign(mission.along||1)):leg.back&&leg.load<1?turnTo(1,.7):0);
   work=Number(leg.working);
   // Three crews at one wreck: the officer stands at its other end and the firefighter behind the medics.
   if(aim&&role!==1&&Math.hypot(leg.x-mission.across,leg.z-mission.along)<3){const near=at(leg.x-(role===2?.9:0),leg.z+Math.sign(mission.along||1)*(role===2?-2.3:3.7),leg.height,role===2?.5:turnTo(2.1,-1));aim=near;}
   if(role===1){
    // The second medic brings the stretcher out of the back, follows to the wreck, and climbs in after it.
    const side=-wide-1.05,out=1.8*(t-2.4),aside=Math.hypot(side,.6),along=door-tail+1.2,far=Math.hypot(mission.across-side,mission.along-door);
    const back=(t-1)*1.22-far-9*1.22,home=Math.hypot(mission.across-side,mission.along-tail+1.75);
    if(back>-1.22){
     const share=Math.min(1,Math.max(0,back+2.4)/Math.max(.01,home));
     mate=share<1?at(mission.across+(side-mission.across)*share,mission.along+(tail-1.75-mission.along)*share,mission.rise*(1-share)):at(.1,tail-2.7);
     if(load>.55)mate=null;
    }else if(t>1.3){
     const d=Math.min(out-aside-along,far-2.4);
     mate=out<aside?at(side*Math.max(0,out)/aside,tail-1.8+.6*Math.max(0,out)/aside):d<0?at(side,Math.min(door,tail-1.2+out-aside)):at(side+(mission.across-side)*d/far,door+(mission.along-door)*d/far,mission.rise*d/far,leg.working?turnTo(1.6,1):0);
    }
   }
  }else if(t!==undefined){
   const walk=excursion(t,len),end=2*len/1.22+19,player=view.cars[0];
   if(t>1&&t<end-CREW.exitS+.4){
    aim=at(-wide-.77,door-walk*len,0,walk===1?role===4?-2.3:Math.PI:0);work=Number(walk===1);
    if(role===0&&!actor.crew&&!actor.post&&!windowTaken&&player&&Math.abs(player.speedMps)<.4&&Math.hypot(player.x-v.position.x,player.z-v.position.z)<14){
     // To the driver's window, a word there, and back in time.
     window=true;work=0;
     const reach=player.halfWidthM+.6,wx=player.x-Math.cos(player.heading)*reach,wz=player.z+Math.sin(player.heading)*reach,from=at(-wide-EXIT_M,door);
     const share=Math.max(0,Math.min(1,(t-1.8)*1.55/Math.max(.1,Math.hypot(wx-from.x,wz-from.z)),(end-t)*1.55/Math.max(.1,Math.hypot(wx-from.x,wz-from.z))));
     aim={x:from.x+(wx-from.x)*share,z:from.z+(wz-from.z)*share,y:from.y,heading:player.heading+Math.PI/2};
    }
   }
  }
  const run=(who:CrewFigure,to:Aim|null)=>{const free=who.out===1?dodge(who.x,who.z,cars):null;return free?{to:{...free,y:who.y,heading:who.heading},hurry:true}:{to,hurry:!to};};
  const first=run(leader,aim);leader.step(dt,at(-wide+.42,door-.12,.22),at(-wide-EXIT_M,door-.42,0,-Math.PI/2),first.to,first.hurry,cars,this.floor);
  if(role===1){const next=run(partner,mate);partner.step(dt,at(0,tail+.35,.5,Math.PI),at(0,tail-1.05,0,Math.PI),next.to,next.hurry,cars,this.floor);}
  const p=team.lead,q=team.mate,arrived=leader.leftM<.6;
  p.action=springPose(p.action??0,work&&arrived?1:0,dt);q.action=springPose(q.action??0,role===1&&work&&partner.leftM<.6?1:0,dt);p.wave=Math.sin(5*(t??0));
  if(role===1)this.stretcher(team,at,view,t,tail,load,patient,dt,v,cue);
  if(role===0&&!window){
   if(p.action>.5&&!team.flares)team.flares={x:leader.x,y:leader.y,z:leader.z,heading:leader.heading};
   if(team.flares&&leader.shown){
    const f=team.flares;this.drawFlares(f,view);cue.flares=packCrewAnchor(v,f);
   }
  }
  if(role===2&&p.action>.1){
   // The hose lies on the ground from the truck to the firefighter, and water comes out at its end.
   const from=at(-wide,door-1.6),away=Math.hypot(leader.x-from.x,leader.z-from.z),way=turnTo(leader.x-from.x,leader.z-from.z);
   this.drawHose(leader,away,way,view);cue.hose=[...packCrewAnchor(v,leader),cm(away),mr(way-v.heading)];
  }
  return window;
 }
 private at(o:Aim,view:SceneView):Frame{return {x:o.x-view.origin.x,y:o.y-view.origin.y,z:o.z-view.origin.z,s:Math.sin(o.heading),c:Math.cos(o.heading),scale:1,drop:0};}
 /** Between the two medics, or in front of the one who pushes it; into the van over its back sill at the end. */
 private stretcher(team:Team,at:(x:number,z:number,up?:number,look?:number)=>Aim,view:SceneView,t:number|undefined,tail:number,load:number,patient:boolean,dt:number,v:CrewBase,cue:ReplayCrew){
  const {leader,partner}=team;
  if(t===undefined||t<1.5||load>=1||!partner.shown&&load<.5){team.bed=null;return;}
  const gap=Math.hypot(leader.x-partner.x,leader.z-partner.z);let want:Aim;
  if(load>0){const k=Math.min(1,load/.45),slide=Math.max(0,(load-.45)/.55);want=at(0,tail-1.35+slide*2.9,.34*k,0);}
  else if(partner.out<1)want=at(0,tail-.4-1.2*partner.out,.34*(1-partner.out));
  else if(gap>1.4&&gap<3.6)want={x:(leader.x+partner.x)/2,y:(leader.y+partner.y)/2,z:(leader.z+partner.z)/2,heading:turnTo(leader.x-partner.x,leader.z-partner.z)};
  else want={x:partner.x+Math.sin(partner.heading)*1.2,y:partner.y,z:partner.z+Math.cos(partner.heading)*1.2,heading:partner.heading};
  const bed=team.bed??=({...want}),k=1-Math.exp(-7*Math.min(.25,dt));
  // It has two ends that look alike: it turns by the shorter way to either.
  let turn=Math.atan2(Math.sin(want.heading-bed.heading),Math.cos(want.heading-bed.heading));if(Math.abs(turn)>Math.PI/2)turn-=Math.sign(turn)*Math.PI;
  bed.x+=(want.x-bed.x)*k;bed.y+=(want.y-bed.y)*k;bed.z+=(want.z-bed.z)*k;bed.heading+=turn*k;
  const folded=Math.max(0,Math.min(1,(load-.4)*6));
  this.drawStretcher(bed,folded,patient,view);cue.bed=[...packCrewAnchor(v,bed),folded<1?Math.min(99,cm(folded)):100,patient?1:0];
 }
 private drawStretcher(bed:Aim,folded:number,patient:boolean,view:SceneView){
  const f=this.at(bed,view);
  this.limb(f,0,.86,-.95,.86,.95,.64,0xffbe44,.13);this.limb(f,0,.96,-.9,.96,.89,.6,0xe4eeee,.15);
  if(patient){
   const face=skin[2]!;
   this.limb(f,0,1.12,-.64,1.11,.74,.52,0x88b4c6,.3);this.limb(f,0,1.12,-.9,1.12,-.63,.21,face,.22);this.limb(f,0,1.21,-.87,1.22,-.73,.11,0xf5f7ed,.05);
  }
  if(folded<1)for(const end of [-.8,.79])for(const side of [-.24,.24])this.limb(f,side,.05+.75*folded,end,.86,end,.05,0x9daebb);
 }
 private drawFlares(f:Aim,view:SceneView){
  const frame=this.at(f,view);
  for(let i=0;i<4;i++){
   this.limb(frame,.58,.02,i*1.8,.09,i*1.8,.21,0xff5a11);this.limb(frame,.58,.05,i*1.8,.38,i*1.8,.07,0xffedce);this.limb(frame,.58,.34,i*1.8,.47,i*1.8,.09,0xff2607);
  }
 }
 private drawHose(leader:Aim,away:number,way:number,view:SceneView){
  this.limb(this.at({x:leader.x,y:leader.y,z:leader.z,heading:way},view),0,.07,-away,.07,-.1,.095,0xc24b19);
  const frame=this.at(leader,view);
  this.limb(frame,.16,.09,-.1,.85,.43,.09,0xbf7637);
  for(let i=0;i<7;i++)this.limb(frame,.12+.12*Math.sin(i),.86-i*.12,.45+i*.21,.78-i*.12,.66+i*.21,.06+i*.035,0xeaf7ff);
 }
 private drawRecordedCrews(vehicles:readonly ReplayVehicle[],view:SceneView,eyeX:number,eyeZ:number){
  for(const v of vehicles){
   const cue=v.crewVisual,range=Math.hypot(v.x-eyeX,v.z-eyeZ);
   if(!cue||range>210||this.count>1500)continue;
   const base:CrewBase={position:{x:v.x,y:v.y,z:v.z},heading:v.heading};
   if(cue.bed)this.drawStretcher(unpackCrewAnchor(base,cue.bed),cue.bed[4]/100,!!cue.bed[5],view);
   if(cue.flares)this.drawFlares(unpackCrewAnchor(base,cue.flares),view);
   if(cue.hose)this.drawHose(unpackCrewAnchor(base,cue.hose),cue.hose[4]/100,base.heading+cue.hose[5]/1000,view);
   for(const f of [cue.lead,cue.mate])if(f){
    const who=unpackCrewAnchor(base,f),look:Path={a:who,b:who,seed:(f[4]+.5)/137,role:cue.role,work:true,cycle:false,swing:f[6]/100,crouch:f[7]/100,action:f[8]/100,wave:f[9]/100};
    this.figure(who.x-view.origin.x,who.y-view.origin.y,who.z-view.origin.z,Math.sin(who.heading),Math.cos(who.heading),look,f[5]/100,range>70,false);
   }
  }
 }
 /** An ellipsoid between two joints. `f` and `F` lie ahead of the frame's middle, `side` to its right. */
 private limb(frame:Frame,side:number,h:number,f:number,H:number,F:number,width:number,colour:number,depth=width){
  if(this.count>=MAX)return;
  const {x,y,z,s,c,scale,drop}=frame;
  if(drop){h-=drop*Math.min(1,h/.8);H-=drop*Math.min(1,H/.8);}
  const i=this.count++,a=i*16,b=i*4,m=this.matrix,r=this.colour;
  const v=H-h,w=F-f,l=Math.hypot(v,w)||1,k=scale*depth/l;
  m[a]=c*width*scale;m[a+2]=-s*width*scale;
  m[a+4]=s*w*scale;m[a+5]=v*scale;m[a+6]=c*w*scale;
  m[a+8]=s*v*k;m[a+9]=-w*k;m[a+10]=c*v*k;
  m[a+12]=x+scale*(side*c+(f+F)*.5*s);m[a+13]=y+scale*(h+H)*.5;m[a+14]=z+scale*(-side*s+(f+F)*.5*c);m[a+15]=1;
  r[b]=(colour>>16)/255;r[b+1]=(colour>>8&255)/255;r[b+2]=(colour&255)/255;r[b+3]=1;
 }
 private figure(x:number,y:number,z:number,s:number,c:number,p:Path,d:number,far:boolean,cold:boolean){
  const {seed,cycle}=p,n=Math.floor(seed*137),staff=p.role!==undefined,/** The driver of a car that was hit has no uniform. */work=p.work&&p.role!==4,hat=p.role===0?0x14202f:p.role===1?0x2c6e5f:p.role===3?0x2a2f35:0xffd034,scale=!work&&!cycle&&!staff&&n%11===0?.74:.89+.17*(n%7)/6;
  const action=p.action??0;
  const coat=p.role===0?0x193c60:p.role===1?0x39a994:p.role===2?0xe7b528:p.role===4?0x627388:work?0xff6814:coats[n%coats.length]!,face=skin[n%4]!,dark=0x142132;
  // Local forward is +z. Medics kneel at their work, and whoever comes out of a seat straightens up.
  const frame:Frame={x,y,z,s,c,scale,drop:(p.role===1?action*.4:0)+(p.crouch??0)*.42};
  const link=(side:number,h:number,f:number,H:number,F:number,width:number,colour:number,depth=width)=>this.limb(frame,side,h,f,H,F,width,colour,depth);
  if(action>.1&&!far){
   if(p.role===3)link(.22,.67,.21,.91,.3,.065,0xb0babc);
   if(p.role===4)link(.21,1.48,.08,1.65,.08,.072,dark);
  }
  const pram=!work&&!staff&&!cycle&&scale>.8&&n%9===4,dog=!work&&!staff&&!cycle&&n%9===2;
  const detail=!far;
  const lean=cycle?.28:!work&&n%5===0?.075:0,/* Lowest with both feet down, highest over a straight leg. */swing=p.swing??1,bob=swing*(detail&&d&&!cycle?-.018*Math.cos(d*4*Math.PI/(1.22*scale)):d&&!cycle?.025*Math.sin(d*10):0);
  if(detail){
   // Hip band, padded lower jacket, raised collar, chin and ears.
   link(0,.845,0,.929+bob,.015,.375,dark,.258);
   link(0,.912,.012,1.16+bob,lean*.52,.407,coat,.287);
   link(0,1.353+bob,lean,1.476+bob,lean-.014,.265,coat,.216);
   link(0,1.54+bob,lean+.058,1.61+bob,lean+.078,.114,face,.112);
   link(0,1.594+bob,lean+.114,1.63+bob,lean+.141,.035,face,.035);
   for(const sign of [-1,1]){
    link(sign*.088,1.59+bob,lean+.012,1.65+bob,lean+.016,.032,face,.039);
    link(sign*.035,1.634+bob,lean+.121,1.647+bob,lean+.121,.024,dark,.014);
    link(sign*.116,1.04+bob,lean*.48+.113,1.07+bob,lean*.48+.12,.114,dark,.019);
   }
   link(0,.78,0,1.01,lean*.4,.36,dark,.26);
   link(0,.86,0,1.39+bob,lean,.39,coat,.26);
   link(0,1.51+bob,lean,1.75+bob,lean+.03,.177,face,.21);
   link(0,.93,.13,1.36+bob,lean+.125,.015,0xabb5c0);
   for(const sign of [-1,1]){
    link(sign*.178,1.25+bob,lean*.85,1.43+bob,lean,.145,coat,.22);
    if(n%3===0)link(sign*.132,1.0,.097,1.41+bob,lean+.075,.041,0x513c29);
   }
   if(cold||cycle||work)link(0,1.66+bob,lean+.045,1.68+bob,lean+.184,.18,work?hat:coat,.036);
  }else{
  link(0,.74,0,1.52+bob,lean,(cold?.52:.44)+(n%3)*.024,coat,.32);
  link(0,1.39+bob,lean,1.76+bob,lean+.04,.235,face,.26);
  }
  if(!far){
   link(0,1.16+bob,lean*.76,1.46+bob,lean,.54,coat,.30);
   link(0,1.38+bob,lean,1.55+bob,lean,.17,face);
   link(0,detail?1.64+bob:1.57+bob,lean,1.79+bob,lean,detail?.20:.26,work?hat:cycle?0xbadc23:cold?coat:n%5?0x36251b:0xaca693,.29);
   if(cold&&!cycle&&!work)link(0,1.35+bob,lean,1.5+bob,lean,.35,coats[(n+2)%coats.length]!, .34);
   if(work)link(0,1.06,0,1.15,0,.55,0xf5ee83,.36);
   else if(n%3===0)link(0,.92,-.22,1.41,lean-.19,.36,0x453021,.19);
  }
  for(const side of [-1,1]){
   const phase=d?((d/((cycle&&detail?3.35:1.22)*scale)+(side>0?.5:0))%1):.25;
   const stride=cycle?.16*Math.cos(phase*6.283):swing*(detail?plantedFoot(phase):.305-1.22*Math.min(phase,1-phase));
   const foot=cycle?.32+.15*Math.sin(phase*6.283):.06+(phase>.5?-.14*swing*Math.sin(phase*6.283):0);
   const knee=cycle?.34:detail?stride*.5+.07+Math.max(0,foot-.06)*.72:stride*.5+.065;
   if(far)link(side*.105,foot,stride,.94,0,.18,dark);
   else{
    if(detail){
     const hip=cycle?.875:.955+bob,back=cycle?-.096:0;
     const reach=stride-back,rise=hip-foot,bend=kneeOffset(rise,reach);
     const joint=(hip+foot)*.5+reach*bend,front=(stride+back)*.5+rise*bend;
     link(side*.101,joint-.045,front,hip+.054,back,.164,dark,.18);
     link(side*.101,foot,stride,joint+.049,front,.115,dark,.131);
     link(side*.101,joint-.049,front,joint+.062,front,.132,dark);
     link(side*.101,foot-.038,stride-.057,foot-.038,stride+.172,.105,0xb7a797,.033);
     if(cycle){
      link(side*.086,.32,0,foot-.04,stride,.022,0xb5c1cc);
      link(side*.099,foot-.052,stride-.06,foot-.052,stride+.07,.119,dark,.021);
     }
    }else{
    link(side*.105,.42,knee,.95,0,.19,dark);
    link(side*.105,foot-.035,stride,.56,knee,.142,dark);
    }
    link(side*.105,foot,stride-.06,foot,stride+.19,.113,0x211919);
    const hand=cycle?.54:pram?.45:dog&&side===1?.2:-stride*.8;
    const height=p.role===0&&side===1?.81+action*(.72+.25*(p.wave??0)):p.role===4&&side===1?.81+action*.77:pram||cycle?.97:.81;
    link(side*.211,1.01,hand*.3-.055,1.42+bob,lean,.154,coat);
    link(side*.211,height-.03,hand,1.13,hand*.3-.055,.124,coat);
    link(side*.211,height-.08,hand,height+.07,hand,.093,face);
    if(pram){
     link(side*.21,.96,.42,.24,.95,.033,dark);
     for(const f of [.61,1.12]){
      link(side*.21,.01,f,.30,f,.074,dark,.29);
      link(side*.21,.14,f,.56,.87,.045,dark);
     }
    }
    if(dog)for(const f of [.51,.86])link(.21+side*.08,.01,f+side*stride*.3,.38,f,.071,0x814524);
   }
   if(cycle){
    const spokes=far?8:14;
    for(let j=0;j<spokes;j++){
     const a=j*2*Math.PI/spokes,b=a+2*Math.PI/spokes;
     link(0,.34+.32*Math.sin(a),side*.52+.32*Math.cos(a),.34+.32*Math.sin(b),side*.52+.32*Math.cos(b),.055,dark);
    }
    link(0,.34,side*.52,.77,0,.065,0xc63212);link(0,.33,side*.52,.32,0,.055,dark);
   }
  }
  if(!far&&pram){
   link(0,.32,.87,.76,.87,.53,0x214858,.87);
   link(0,.43,1.06,.97,1.06,.49,0x206673,.48);
  }
  if(!far&&dog){
   link(.21,.77,.2,.38,.87,.014,dark);
   link(.21,.32,.37,.34,.98,.23,0x814524);
   link(.21,.34,.86,.57,1.02,.24,0x9f6735);
   link(.21,.37,.48,.56,.29,.05,0x814524);
  }
  if(detail&&cycle){
   link(0,.32,0,.81,-.13,.045,coat);link(0,.77,-.14,.76,.50,.041,coat);
   link(0,.31,0,.76,.50,.042,coat);link(0,.81,-.25,.83,.04,.14,dark,.048);
   link(0,.91,.55,.97,.54,.47,dark,.035);
   for(const hub of [-.52,.52])for(let j=0;j<4;j++){
    const a=j*Math.PI/4-d/(.32*scale),v=.31*Math.sin(a),u=.31*Math.cos(a);
    link(0,.34-v,hub-u,.34+v,hub+u,.012,0xb4bfce);
   }
  }
  if(cycle)link(0,.32,.52,.94,.55,.055,dark);
 }
}
