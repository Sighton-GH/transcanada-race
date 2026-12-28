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
import {excursion,springPose,threatened,stretcherSlide} from '../ai/crew-motion';
import {movement} from '../trials/pack-5';
import {rescue} from '../trials/pack-5';
import {crewWalk,emptyWalk} from '../ai/crew-motion';
interface Path { patient?:boolean;partner?:boolean; role?:number; load?:number; hose?:number; action?:number; wave?:number; motion?:{time:number;at:number;forward:boolean;walk:number;pause:number}; a:Vec3; b:Vec3; seed:number; work:boolean; cycle:boolean; crossing?:boolean }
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
/** All body parts, packs and bicycles share one instanced draw. */
export class People {
 responders?:WorldActorScene['ground'];
 private readonly walk=emptyWalk();
 private readonly team=new WeakMap<object,Path & {since:number;avoid:number}>();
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
 update(view:SceneView,level:number,wet:number,winter:boolean){
  if(this.lastPlan!==view.plan){
   this.lastPlan=view.plan;this.works=[];
   for(const s of roadScenes(this.route,view.plan))if(s.kind==='construction'&&s.side==='right'&&s.outerM-s.lineM>2.5){
    const at=s.closedFromM+8;
    this.works.push(path(roadSpot(this.route,at,s.outerM-1),roadSpot(this.route,at+4,s.outerM-1),true));
   }
  }
  this.count=0;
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
  let atWindow=false;
  if(movement!=='now'&&this.responders)for(const actor of this.responders.values()){
   const v=actor.vehicle,role=actor.crew?.slot??(actor.incident?4:0);
   if(v.crewTime===undefined)continue;
   if(Math.abs(v.speedMps)>.35||v.carriedBy||actor.incident?.clear){this.team.delete(actor);continue}
   if(this.count>900)break;
   const range=Math.hypot(v.position.x-eyeX,v.position.z-eyeZ);
   if(range>210)continue;
   let p=this.team.get(actor);
   if(!p){
    p={...path(v.position,v.position,true),role,since:view.timeS,avoid:0};
    this.team.set(actor,p);
   }
   const def=getVehicleDefinition(v.definitionId),s=Math.sin(v.heading),c=Math.cos(v.heading);
   const t=v.crewTime,len=def.lengthM+2,walk=excursion(t,len);
   const mission=rescue!=='now'&&actor.crew?.route;
   if(mission){
    const leg=this.walk;
    const end=crewWalk(leg,mission,t,def.widthM,def.lengthM);
    if(t<=1||t>=end)continue;
    const y=v.position.y-def.cogHeightM+leg.height-view.origin.y;
    let x=v.position.x+c*leg.x+s*leg.z,z=v.position.z-s*leg.x+c*leg.z;
    const danger=threatened(x,z,view.cars);
    p.avoid=approachFoot(p.avoid,danger?3.2:0,danger?8:1.5,view.dt);
    x-=c*p.avoid;z+=s*p.avoid;
    if(threatened(x,z,view.cars))continue;
    p.load=leg.load;p.patient=leg.patient;p.hose=leg.distance||mission.length-def.lengthM-2;
    p.action=movement==='b'?Number(leg.working):springPose(p.action??0,Number(leg.working),view.dt);
    p.wave=Math.sin(5*t);p.partner=false;
    const sign=leg.back&&leg.load<1?-1:1;
    this.figure(x-view.origin.x,y,z-view.origin.z,s*sign,c*sign,p,leg.distance,range>70,false);
    if(rescue==='b'&&role===1&&leg.load<1){
     const px=x-c*1.32*sign,pz=z+s*1.32*sign;
     if(!threatened(px,pz,view.cars)){
      p.partner=true;this.figure(px-view.origin.x,y,pz-view.origin.z,s*sign,c*sign,p,leg.distance,range>70,false);
     }
    }
    continue;
   }
   if(walk<=0)continue;
   const along=def.lengthM*.33-walk*len,side=-1;
   p.load=stretcherSlide(t,len);p.hose=walk*len;
   const x0=v.position.x+s*along,z0=v.position.z+c*along;
   let lateral=side*(def.widthM/2+.77);
   const danger=threatened(x0+c*lateral,z0-s*lateral,view.cars);
   p.avoid=approachFoot(p.avoid,danger?2.6:0,danger?7:1,view.dt);
   lateral+=side*p.avoid;
   let x=x0+c*lateral,z=z0-s*lateral;
   const player=view.cars[0];
   if(role===0&&!actor.crew&&!actor.post&&!atWindow&&player&&Math.abs(player.speedMps)<.4&&
      Math.hypot(player.x-v.position.x,player.z-v.position.z)<14){
    atWindow=true;
    const windowX=player.x-Math.cos(player.heading)*(player.halfWidthM+.77);
    const windowZ=player.z+Math.sin(player.heading)*(player.halfWidthM+.77);
    const fromX=v.position.x+def.lengthM*.33*s+c*lateral,fromZ=v.position.z+def.lengthM*.33*c-s*lateral;
    const distance=Math.hypot(windowX-fromX,windowZ-fromZ);
    const progress=Math.min(1,(t-1)*1.55/Math.max(.1,distance));
    x=fromX+(windowX-fromX)*progress;z=fromZ+(windowZ-fromZ)*progress;
   }
   if(threatened(x,z,view.cars))continue;
   p.wave=Math.sin(5*t);
   const target=walk===1?(role===1?Math.min(1,(1-p.load)*3):role===4?Math.min(1,p.load*2):1):0;
   p.action=movement==='b'?target:springPose(p.action??0,target,view.dt);
   const face=t>len/1.22+19?1:-1;
   this.figure(x-view.origin.x,v.position.y-def.cogHeightM-view.origin.y,z-view.origin.z,s*face,c*face,p,
    walk===1?0:walk*len,range>70,false);
  }
  visit(this.works);visit(this.local);
  for(const list of this.groups){if(shown>=(level?12:2))break;visit(list);}
  if(this.mesh.isEnabled()!==!!this.count)this.mesh.setEnabled(!!this.count);
  if(!this.count)return;
  this.mesh.thinInstanceCount=this.count;
  this.mesh.thinInstanceBufferUpdated('matrix');this.mesh.thinInstanceBufferUpdated('color');
 }
 private figure(x:number,y:number,z:number,s:number,c:number,p:Path,d:number,far:boolean,cold:boolean){
  const {seed,work,cycle}=p,n=Math.floor(seed*137),scale=!work&&!cycle&&n%11===0?.74:.89+.17*(n%7)/6;
  const action=p.action??0;
  const coat=p.role===0?0x193c60:p.role===1?0x39a994:p.role===2?0xe7b528:p.role===4?0x627388:work?0xff6814:coats[n%coats.length]!,face=skin[n%4]!,dark=0x142132;
  // Local forward is +z. A link is an ellipsoid between two joints in the sagittal plane.
  const link=(side:number,h:number,f:number,H:number,F:number,width:number,colour:number,depth=width)=>{
   if(this.count>=MAX)return;
   if(p.role===1||p.role===4){
    const drop=action*.4;
    h-=drop*Math.min(1,h/.8);H-=drop*Math.min(1,H/.8);
   }
   const i=this.count++,a=i*16,b=i*4,m=this.matrix,r=this.colour;
   const v=H-h,w=F-f,l=Math.hypot(v,w)||1,k=scale*depth/l;
   m[a]=c*width*scale;m[a+2]=-s*width*scale;
   m[a+4]=s*w*scale;m[a+5]=v*scale;m[a+6]=c*w*scale;
   m[a+8]=s*v*k;m[a+9]=-w*k;m[a+10]=c*v*k;
   m[a+12]=x+scale*(side*c+(f+F)*.5*s);m[a+13]=y+scale*(h+H)*.5;m[a+14]=z+scale*(-side*s+(f+F)*.5*c);m[a+15]=1;
   r[b]=(colour>>16)/255;r[b+1]=(colour>>8&255)/255;r[b+2]=(colour&255)/255;r[b+3]=1;
  };
  if(action>.1&&!far){
   if(p.role===0)for(let i=0;i<4;i++){
    link(.58,0,i*1.8,.46,i*1.8,.21,0xff5a11);
    link(.58,.31,i*1.8,.38,i*1.8,.16,0xffedce);
    link(.85,.02,i*1.8,.18,i*1.8,.07,0xff2607);
   }
   if(p.role===2){
    link(.16,.09,-(p.hose??d),.09,.5,.095,0xc24b19);
    link(.16,.09,.5,.85,.43,.09,0xbf7637);
    for(let i=0;i<7;i++)link(.12+.12*Math.sin(i),.86-i*.12,.45+i*.21,.78-i*.12,.66+i*.21,.06+i*.035,0xeaf7ff);
   }
   if(p.role===3)link(.22,.67,.21,.91,.3,.065,0xb0babc);
   if(p.role===4)link(.21,1.48,.08,1.65,.08,.072,dark);
  }
  if(p.role===1&&!p.partner&&!far&&(p.load??0)<1){
   const slide=p.load??0,rail=-.68-slide*1.45,base=.86+slide*.3,draw=slide*3;
   link(rail,base,-.85-draw,base,1.05-draw,.64,0xffbe44,.13);
   link(rail,base+.1,-.8-draw,base+.1,.99-draw,.6,0xe4eeee,.15);
   if(p.patient){
    link(rail,base+.26,-.54-draw,base+.25,.84-draw,.52,0x88b4c6,.3);
    link(rail,base+.26,-.8-draw,base+.26,-.53-draw,.21,face,.22);
    link(rail,base+.35,-.77-draw,base+.36,-.63-draw,.11,0xf5f7ed,.05);
   }
   for(const end of [-.7,.89])link(rail,.06+slide,end-draw,base,end-draw,.068,0x9daebb);
  }
  const pram=!work&&!cycle&&scale>.8&&n%9===4,dog=!work&&!cycle&&n%9===2;
  const detail=!far;
  const lean=cycle?.28:!work&&n%5===0?.075:0,/* Lowest with both feet down, highest over a straight leg. */bob=detail&&d&&!cycle?-.018*Math.cos(d*4*Math.PI/(1.22*scale)):d&&!cycle?.025*Math.sin(d*10):0;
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
   if(cold||cycle||work)link(0,1.66+bob,lean+.045,1.68+bob,lean+.184,.18,work?0xffd034:coat,.036);
  }else{
  link(0,.74,0,1.52+bob,lean,(cold?.52:.44)+(n%3)*.024,coat,.32);
  link(0,1.39+bob,lean,1.76+bob,lean+.04,.235,face,.26);
  }
  if(!far){
   link(0,1.16+bob,lean*.76,1.46+bob,lean,.54,coat,.30);
   link(0,1.38+bob,lean,1.55+bob,lean,.17,face);
   link(0,detail?1.64+bob:1.57+bob,lean,1.79+bob,lean,detail?.20:.26,work?0xffd034:cycle?0xbadc23:cold?coat:n%5?0x36251b:0xaca693,.29);
   if(cold&&!cycle&&!work)link(0,1.35+bob,lean,1.5+bob,lean,.35,coats[(n+2)%coats.length]!, .34);
   if(work)link(0,1.06,0,1.15,0,.55,0xf5ee83,.36);
   else if(n%3===0)link(0,.92,-.22,1.41,lean-.19,.36,0x453021,.19);
  }
  for(const side of [-1,1]){
   const phase=d?((d/((cycle&&detail?3.35:1.22)*scale)+(side>0?.5:0))%1):.25;
   const stride=cycle?.16*Math.cos(phase*6.283):detail?p.role!==undefined&&movement==='a'?.26*Math.cos(phase*6.283):plantedFoot(phase):.305-1.22*Math.min(phase,1-phase);
   const foot=cycle?.32+.15*Math.sin(phase*6.283):.06+(phase>.5?-.14*Math.sin(phase*6.283):0);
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
