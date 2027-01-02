import {emergencyTone} from './response-tones';
import {responseSirenAllowed} from '../ai/incident';
import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../app/physics-world';
import type { WorldActorScene } from '../ai/world-actors';
import type { ReplayAircraft, ReplayFrame, ReplayVehicle, ReplayVehicleSound } from '../race/replay';
import { getVehicleDefinition } from '../vehicles';
import type { Vec3, VehicleState } from '../vehicles';
import { selectSpatialSources } from './spatial';
import type { AudioListenerPose, SpatialAudioScene, SpatialAudioSource } from './spatial';
const clamp=(value:number,low:number,high:number)=>Math.min(high,Math.max(low,value));
/** Reconstructs world velocity from the saved full body pose, including grade and rollover. */
export function vehicleAudioVelocity(state:VehicleState):Vec3 {
  const q=state.rotation??{x:0,y:Math.sin(state.heading/2),z:0,w:Math.cos(state.heading/2)};
  const v={x:state.lateralSpeedMps,y:state.verticalSpeedMps??0,z:state.speedMps};
  const tx=2*(q.y*v.z-q.z*v.y),ty=2*(q.z*v.x-q.x*v.z),tz=2*(q.x*v.y-q.y*v.x);
  return{x:v.x+q.w*tx+q.y*tz-q.z*ty,y:v.y+q.w*ty+q.z*tx-q.x*tz,z:v.z+q.w*tz+q.x*ty-q.y*tx};
}
/** NPC load is a bounded measured acceleration/drag proxy; player load records actual input. */
export function vehicleSound(state:VehicleState,throttle?:number):ReplayVehicleSound {
  const slip=Object.values(state.wheels).reduce((maximum,wheel)=>Math.max(maximum,Math.abs(wheel.slipAngleRad),Math.abs(wheel.slipRatio)*.3),0);
  return{rpm:state.engineRpm,load:clamp(throttle??Math.max(0,state.accelerationMps2)/8+Math.abs(state.speedMps)*.002,0,1),gear:state.gear,slip:clamp(slip,0,10),turbo:state.turboSpool,nitro:state.nitroActive};
}
function source(id:string,carId:string,position:Vec3,velocity:Vec3,sound:ReplayVehicleSound,siren:boolean):SpatialAudioSource {
  const definition=getVehicleDefinition(carId);
  return{id,model:carId,kind:'vehicle',position:{...position},velocity:{...velocity},rpm:sound.rpm,load:sound.load,cylinders:definition.cylinders,electric:definition.propulsion==='electric',turbo:definition.turbocharged?sound.turbo:0,tyreSlip:sound.slip,gear:sound.gear,siren,rotorSpeedRadS:0,occluded:false};
}
function aircraftSource(aircraft:ReplayAircraft):SpatialAudioSource {
  return{id:aircraft.id,kind:'helicopter',position:{...aircraft.position},velocity:{...aircraft.velocity},rpm:0,load:1,cylinders:0,electric:false,turbo:0,tyreSlip:0,gear:0,siren:false,rotorSpeedRadS:aircraft.rotorSpeedRadS,occluded:false};
}
/** Explicit fallback for older v1 replay files, which did not record sound telemetry. */
export function replayVehicleSound(vehicle:ReplayVehicle):ReplayVehicleSound {
  if(vehicle.sound)return{...vehicle.sound};
  const definition=getVehicleDefinition(vehicle.carId),speed=Math.abs(vehicle.speedMps);
  return{rpm:clamp(700+speed*65,definition.propulsion==='electric'?0:700,definition.redlineRpm),load:clamp(speed*.01,0,1),gear:1,slip:0,turbo:0,nitro:false};
}
export function replayVehicleVelocity(vehicle:ReplayVehicle):Vec3 {
  return vehicle.velocity?{...vehicle.velocity}:{x:Math.sin(vehicle.heading)*vehicle.speedMps,y:0,z:Math.cos(vehicle.heading)*vehicle.speedMps};
}
/** Presentation-only scenes; never writes any live or recorded simulation object. */
export class AudioSceneBuilder {
  private occlusion=new Map<string,boolean>();
  private retained=new Set<string>();
  private lastTime:number|null=null;private nextTraceS=0;private mode:'live'|'replay'|null=null;
  constructor(private readonly physics:Pick<PhysicsWorld,'world'|'origin'|'body'|'getAgent'>){}
  live(timeS:number,listener:AudioListenerPose,physical:ReadonlyMap<string,VehicleState>,actors:WorldActorScene):SpatialAudioScene {
    const sources:SpatialAudioSource[]=[];
    for(const [id,state]of physical){
      const actor=actors.ground.get(id),body=this.physics.getAgent(id)?.body;
      sources.push(source(id,state.definitionId,state.position,body?.linvel()??vehicleAudioVelocity(state),vehicleSound(state),emergencyTone(state.definitionId,!!actor?.emergencyLights&&responseSirenAllowed(!!actor.crew,state.speedMps))));
    }
    if(actors.helicopter&&actors.helicopter.rotorSpeedRadS>.1)sources.push(aircraftSource(actors.helicopter));
    return this.build(timeS,listener,sources,'live');
  }
  replay(frame:ReplayFrame,listener:AudioListenerPose):SpatialAudioScene {
    const sources=frame.vehicles.filter(vehicle=>vehicle.id!=='player').map(vehicle=>source(vehicle.id,vehicle.carId,{x:vehicle.x,y:vehicle.y,z:vehicle.z},replayVehicleVelocity(vehicle),replayVehicleSound(vehicle),emergencyTone(vehicle.carId,!!vehicle.emergencyLights&&vehicle.siren!==false)));
    for(const aircraft of frame.aircraft??[])if(aircraft.rotorSpeedRadS>.1)sources.push(aircraftSource(aircraft));
    return this.build(frame.timeS,listener,sources,'replay');
  }
  private build(timeS:number,listener:AudioListenerPose,sources:SpatialAudioSource[],mode:'live'|'replay'):SpatialAudioScene {
    const cut=this.mode!==mode||this.lastTime===null||timeS<this.lastTime||timeS-this.lastTime>1;
    if(cut){this.occlusion.clear();this.retained.clear();this.nextTraceS=0;}this.mode=mode;this.lastTime=timeS;
    const ids=new Set(sources.map(item=>item.id));for(const id of this.occlusion.keys())if(!ids.has(id))this.occlusion.delete(id);
    for(const item of sources)item.occluded=this.occlusion.get(item.id)??false;
    const scene:SpatialAudioScene={timeS,listener,sources,cut};
    // At most eight rays per 120 ms. These do not participate in pursuit detection.
    if(timeS>=this.nextTraceS){
      const selected=selectSpatialSources(scene,this.retained);this.retained=new Set(selected.map(item=>item.source.id));
      for(const item of selected){item.source.occluded=this.trace(listener.position,item.source,mode);this.occlusion.set(item.source.id,item.source.occluded);}
      this.nextTraceS=timeS+.12;
    }
    return scene;
  }
  private trace(listener:Vec3,source:SpatialAudioSource,mode:'live'|'replay'):boolean {
    const dx=source.position.x-listener.x,dy=source.position.y-listener.y,dz=source.position.z-listener.z,distance=Math.hypot(dx,dy,dz);
    if(distance<1)return false;
    const origin=this.physics.origin,ray=new RAPIER.Ray({x:listener.x-origin.x,y:listener.y-origin.y,z:listener.z-origin.z},{x:dx/distance,y:dy/distance,z:dz/distance});
    const flags=RAPIER.QueryFilterFlags.EXCLUDE_SENSORS|(mode==='replay'?RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC:0),sourceBody=mode==='live'?this.physics.getAgent(source.id)?.body.handle:undefined;
    // Replay deliberately ignores frozen live bodies; only recorded sources and static acoustics participate.
    return !!this.physics.world.castRay(ray,Math.max(0,distance-.2),true,flags,undefined,undefined,this.physics.body,collider=>sourceBody===undefined||collider.parent()?.handle!==sourceBody);
  }
  reset():void{this.occlusion.clear();this.retained.clear();this.lastTime=null;this.nextTraceS=0;this.mode=null;}
}
