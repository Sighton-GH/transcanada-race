import type { Vec3 } from '../vehicles/types';
export interface AudioListenerPose { position: Vec3; velocity: Vec3; heading: number; cockpit: boolean }
export interface SpatialAudioSource {
  model?:string;
  id: string; kind: 'vehicle' | 'helicopter'; position: Vec3; velocity: Vec3;
  rpm: number; load: number; cylinders: number; electric: boolean; turbo: number; tyreSlip: number; gear: number;
  siren: boolean; rotorSpeedRadS: number; occluded: boolean;
}
export interface SpatialAudioScene { timeS: number; listener: AudioListenerPose; sources: readonly SpatialAudioSource[]; cut?: boolean }
export interface SpatialMix { distanceM: number; pan: number; attenuation: number; doppler: number; lowpassHz: number }
export const SPATIAL_VOICE_LIMIT = 8;
export const SOUND_SPEED_MPS = 343;
const clamp=(value:number,minimum:number,maximum:number)=>Math.min(maximum,Math.max(minimum,value));
const finite=(vector:Vec3)=>[vector.x,vector.y,vector.z].every(Number.isFinite);
/** World-frame math is independent of rendering origin and never changes simulation state. */
export function spatialMix(listener:AudioListenerPose,source:Pick<SpatialAudioSource,'position'|'velocity'|'kind'|'siren'|'occluded'>):SpatialMix{
  if(!finite(listener.position)||!finite(listener.velocity)||!Number.isFinite(listener.heading)||!finite(source.position)||!finite(source.velocity))throw new Error('Nonfinite positional audio input');
  const dx=source.position.x-listener.position.x,dy=source.position.y-listener.position.y,dz=source.position.z-listener.position.z;
  const distanceM=Math.hypot(dx,dy,dz),horizontal=Math.hypot(dx,dz),inverse=1/Math.max(.5,distanceM);
  const reference=source.kind==='helicopter'?45:source.siren?48:16;
  const maxDistance=source.kind==='helicopter'?1100:source.siren?700:420;
  const fade=clamp((maxDistance-distanceM)/60,0,1);
  const attenuation=fade/(1+(distanceM/reference)**2)*(source.occluded ? .28 : 1)*(listener.cockpit ? .62 : 1);
  const listenerRadial=(listener.velocity.x*dx+listener.velocity.y*dy+listener.velocity.z*dz)*inverse;
  const sourceRadial=(source.velocity.x*dx+source.velocity.y*dy+source.velocity.z*dz)*inverse;
  const doppler=distanceM<.5?1:clamp((SOUND_SPEED_MPS+clamp(listenerRadial,-85,85))/(SOUND_SPEED_MPS+clamp(sourceRadial,-85,85)),.8,1.25);
  const pan=horizontal<.5?0:clamp((dx*Math.cos(listener.heading)-dz*Math.sin(listener.heading))/horizontal,-1,1);
  return{distanceM,pan,attenuation,doppler,lowpassHz:source.occluded?1700:listener.cockpit?7000:15000};
}
/** Deterministic strongest-audible selection with small retention hysteresis, not unlimited voice spawning. */
export function selectSpatialSources(scene:SpatialAudioScene,previousIds:ReadonlySet<string>,maximum=SPATIAL_VOICE_LIMIT):Array<{source:SpatialAudioSource;mix:SpatialMix}>{
  if(!Number.isInteger(maximum)||maximum<0||maximum>SPATIAL_VOICE_LIMIT||(!Number.isFinite(scene.timeS)||scene.timeS<0)||scene.sources.length>128)throw new Error('Invalid positional audio budget');
  const ids=new Set<string>();
  const candidates: Array<{source:SpatialAudioSource;mix:SpatialMix;score:number}>=[];
  for(const source of scene.sources){
    if(typeof source.id!=='string'||!source.id||source.id.length>128||ids.has(source.id))throw new Error('Duplicate positional audio source');ids.add(source.id);
    if(!['vehicle','helicopter'].includes(source.kind)||![source.rpm,source.load,source.cylinders,source.turbo,source.tyreSlip,source.gear,source.rotorSpeedRadS].every(Number.isFinite)||source.rpm<0||source.rpm>50000||source.load<0||source.load>1||!Number.isInteger(source.cylinders)||source.cylinders<0||source.cylinders>24||!Number.isInteger(source.gear)||source.gear<0||source.gear>20||Math.abs(source.tyreSlip)>10||source.turbo<0||source.turbo>1||source.rotorSpeedRadS<0||source.rotorSpeedRadS>50||typeof source.electric!=='boolean'||typeof source.siren!=='boolean'||typeof source.occluded!=='boolean')throw new Error('Invalid positional source telemetry');
    const mix=spatialMix(scene.listener,source);if(mix.attenuation<.0001)continue;
    const priority=source.siren?1.7:source.kind==='helicopter'?1.3:1;
    candidates.push({source,mix,score:mix.attenuation*priority*(previousIds.has(source.id)?1.15:1)});
  }
  candidates.sort((a,b)=>b.score-a.score||a.source.id.localeCompare(b.source.id));
  // Keep one warning audible even in dense traffic.
  const warning=candidates.findIndex(item=>item.source.siren&&item.mix.distanceM<260);
  if(maximum&&warning>=maximum)candidates[maximum-1]=candidates[warning]!;
  return candidates.slice(0,maximum).map(({source,mix})=>({source,mix}));
}
