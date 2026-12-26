import {Engine,Scene,FreeCamera,Vector3,HemisphericLight,DirectionalLight,Color3,Color4} from '@babylonjs/core';
import {getVehicleDefinition,createVehicleState,VEHICLES} from '../src/vehicles';
import {NPC_VEHICLES} from '../src/vehicles/npc-definitions';
import {createCarVisual} from '../src/render/car';
import {createActorVisual} from '../src/render/actor-visual';
import {roadModels} from '../src/render/road-models';
import {createCampaign} from '../src/race/campaign';
import {SupportTruckVisual} from '../src/render/support-truck';
import {buildHelicopter} from '../src/render/helicopter';

const canvas=document.querySelector('canvas')!,engine=new Engine(canvas,true,{preserveDrawingBuffer:true});
const fleet:Record<string,(level:number)=>Promise<Record<string,string>>>={};
Object.assign(window,{fleet});
function register(name:string,id:string,model=0,rival=''){
 fleet[name]=async level=>{
 const scene=new Scene(engine),cam=new FreeCamera('audit',Vector3.Zero(),scene);
 cam.minZ=.015;cam.fov=.52;scene.clearColor=new Color4(.64,.75,.86,1);
 const sky=new HemisphericLight('sky',Vector3.Up(),scene);sky.intensity=1.5;sky.groundColor=new Color3(.42,.44,.46);
 new DirectionalLight('key',new Vector3(.4,-1,-.6),scene).intensity=2;
 const def=getVehicleDefinition(id),state=createVehicleState(def),air=name==='helicopter',support=name==='support';
 const player=VEHICLES.includes(def)&&!rival&&!air&&!support;
 const rig=air?buildHelicopter(scene):support?new SupportTruckVisual(scene):player?createCarVisual(scene,def,true,level):createActorVisual(scene,def,level,model,rival);
 rig.root.setEnabled(true);
 if(!air&&!support)rig.root.position.y=def.cogHeightM;
 if('skin' in rig)rig.skin.detail(2);
 if(id==='atlas-v16')state.cosmetics.paint='#1266da';
 if('update' in rig&&!(rig instanceof SupportTruckVisual))rig.update(state);
 const vec=(x:number,y:number,z:number)=>new Vector3(x,y,z);
 const length=air?11:support?8:def.lengthM,h=air?0:support?1.4:def.heightM*.5;
 const mid=vec(0,h,0),r=length*1.28;
 const w=canvas.width,b=canvas.height;
 const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d')!;
 const results:Record<string,string>={};
 let n=0;
 function begin(cols:number,rows:number){sheet.width=cols*w;sheet.height=rows*b;n=0;}
 function shot(p:Vector3,t=mid){
  cam.position.copyFrom(p);cam.setTarget(t);scene.render();
  ctx.drawImage(canvas,n*w%sheet.width,Math.floor(n*w/sheet.width)*b);n++;
 }
 function end(key:string){results[key]=sheet.toDataURL();}
 begin(4,4);shot(vec(-r,1.2,0));await scene.whenReadyAsync();n=0;
 for(let i=0;i<12;i++){const a=i*Math.PI/6;shot(vec(-r*Math.cos(a),1.2,r*Math.sin(a)));}
 shot(vec(-r,.26,.6));shot(vec(-.12,h+r,0));shot(vec(-.12,h-r,0));shot(vec(-r*.58,h+.7,r*.4));end('orbit');
 if('update' in rig&&!(rig instanceof SupportTruckVisual)){
  const x=def.widthM*.46,z=def.wheelbaseM*(1-def.frontWeightFraction);
  const head=rig.root.getChildTransformNodes().find(m=>m.name==='head-restraint');
  const eye=head?.getAbsolutePosition().clone()??vec(-.32,h*1.55,0);
  begin(4,4);
  for(const side of [-1,1]){
   for(const axle of [z,z-def.wheelbaseM]){
    const hub=vec(side*x,def.wheelRadiusM,axle);shot(hub.add(vec(side*def.wheelRadiusM*5,0,.26)),hub);
   }
   for(const end of [-1,1]){
    const light=vec(side*x*.8,h*.95,end*length*.475);shot(light.add(vec(side*.9,.1,end*1.35)),light);
   }
   for(const target of [vec(x*side,h,eye.z),vec(x*side,h*1.48,eye.z),vec(x*side,h*1.45,eye.z+.68)]){
    shot(target.add(vec(side*1.95,.1,.32)),target);
   }
   shot(eye.add(vec(side*1.75,.1,.55)),eye);
  }
  end('detail');
  begin(5,2);
  if('setInside' in rig)rig.setInside?.(true);
  if('skin' in rig)rig.skin.crew(false);
  const seat='cockpitEye' in rig?rig.cockpitEye.add(rig.root.position):eye.add(vec(0,.1,.14));
  for(const d of [vec(0,0,1),vec(-1,0,0),vec(1,0,0),vec(0,1,.01),vec(0,0,-1)])shot(seat,seat.add(d));
  if('setInside' in rig)rig.setInside?.(false);
  if('skin' in rig)rig.skin.crew(true);
  for(const side of [-1,1]){
   state.steeringAngleRad=side*.46;state.accelerationMps2=-8;
   state.cosmetics.paint=side===1?'#eeeeee':'#152234';
   rig.update(state,true);rig.setLights?.({beam:1,tail:1});
   shot(vec(side*r*.65,1.2,r*.7));
  }
  if('skin' in rig)rig.skin.detail(1);
  shot(vec(-r,1.2,0));
  if('skin' in rig)rig.skin.detail(0);
  shot(vec(-r,1.2,0));
  if('skin' in rig)rig.skin.detail(2);
  state.damage.body=.85;state.damage.wheels.frontLeft=state.damage.wheels.frontRight=.9;rig.update(state);
  shot(vec(-r*.57,1.2,r*.6));end('states');
 }
 scene.dispose();return results;
 };
}
for(const car of VEHICLES)register(car.id,car.id);
for(const car of NPC_VEHICLES){
 if(car.bodyStyle==='motorcycle')register(car.id,car.id);
 else roadModels(car).forEach((model,i)=>register(car.id+'-'+model.id,car.id,i));
}
const grid=createCampaign({carId:'atlas-v16',vehicleIds:VEHICLES.map(v=>v.id),mode:'campaign',seed:0xaca2026,season:'summer',startUtcMs:Date.UTC(2026,6,15,18),initialWeather:'clear'});
for(const a of grid.rivals)register(a.id,a.vehicle.definitionId,0,a.id);
register('support','traffic-truck');register('helicopter','police-sedan');
