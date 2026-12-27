import { NPC_VEHICLES } from './npc-definitions';
import type { VehicleDefinition } from './types';

/** Estimated loaded dimensions. Lengths run from the leading bumper to the first
 * coupling, then between successive couplings and finally to the rear bumper. */
export const units = {
  'traffic-semi': [6, 14],
  'traffic-logs': [6, 13],
  'traffic-btrain': [6, 9.5, 9.5],
  'traffic-boat': [5.6, 6.6],
  'traffic-trailer': [5.6, 7.4],
  'traffic-plough': [9],
} as const;
export type RigId = keyof typeof units;
export const isRig = (id: string): id is RigId => Object.hasOwn(units, id);
export const models = {
  bike: 'traffic-bike',
  semi: 'traffic-semi',
  logs: 'traffic-logs',
  btrain: 'traffic-btrain',
  boat: 'traffic-boat',
  trailer: 'traffic-trailer',
  plough: 'traffic-plough',
} as const;
export type Variant = keyof typeof models;
const base = (id: string) => NPC_VEHICLES.find((d) => d.id === id)!;
function touring(): VehicleDefinition {
  const d = { ...base('police-motorcycle') };
  delete d.emergencyRole;
  return {
    ...d,
    id: 'traffic-bike',
    name: 'Touring twin',
    description: 'Civilian touring motorcycle with rider and luggage.',
    massKg: 325,
    peakPowerW: 79000,
    peakTorqueNm: 99,
    stockTopSpeedMps: 49,
    boostedEnvelopeMps: 49,
    baseColor: '#9c422f',
  };
}
function combination(id: RigId, name: string, massKg: number, heightM: number, peakPowerW: number): VehicleDefinition {
  const pickup = id === 'traffic-boat' || id === 'traffic-trailer',
    d = base(pickup ? 'traffic-van' : 'traffic-truck');
  const scale = massKg / d.massKg;
  const lengthM = units[id].reduce<number>((a, b) => a + b, 0);
  const speed = (id === 'traffic-plough' ? 62 : 100) / 3.6;
  return {
    ...d,
    id,
    name,
    description: name + ' in civilian traffic.',
    lengthM,
    heightM,
    widthM: pickup ? 2.32 : 2.55,
    massKg,
    wheelbaseM: lengthM * 0.61,
    frontWeightFraction: 0.48,
    peakPowerW,
    peakTorqueNm: (d.peakTorqueNm * peakPowerW) / d.peakPowerW,
    springRateNPerM: d.springRateNPerM * scale,
    dampingNsPerM: d.dampingNsPerM * scale,
    corneringStiffnessNPerRad: d.corneringStiffnessNPerRad * scale,
    maxBrakeForceN: d.maxBrakeForceN * scale,
    stockTopSpeedMps: speed,
    boostedEnvelopeMps: speed,
    baseColor: id === 'traffic-plough' ? '#e99b32' : d.baseColor,
  };
}
// Variants share the eight original archetypes. Old vehicle IDs remain valid.
export const CIVILIAN_VARIANTS: readonly VehicleDefinition[] = [
  touring(),
  combination('traffic-semi', 'Highway tractor and box', 32000, 4.05, 373000),
  combination('traffic-logs', 'Timber hauler', 36000, 3.9, 410000),
  combination('traffic-btrain', 'Double freight', 52000, 4.05, 455000),
  combination('traffic-boat', 'Pickup with fishing boat', 3700, 2.36, 195000),
  combination('traffic-trailer', 'Pickup with travel trailer', 4700, 3.03, 215000),
  combination('traffic-plough', 'Winter maintenance truck', 14800, 3.26, 246000),
];
export interface Segment {
  x: number;
  z: number;
  angle: number;
  length: number;
}
/** Constant-curvature chord approximation about the sprung chassis. Each
 * unit starts exactly at the tail of the one ahead. The pivot nearest the
 * centre is offset to keep the combination centred over the lane. No separate
 * mass or reverse/jackknife dynamics. Steering is available in old replays. */
export function segments(def: VehicleDefinition, steer: number,joints?:readonly number[],parts:Segment[]=[],poses?:readonly number[]): Segment[] {
  if (!isRig(def.id)) return [];
  const lengths = units[def.id],
    half = def.lengthM / 2;
  const limit = Math.min(0.024, 2.8 / (half * half)),
    k = Math.max(-limit, Math.min(limit, Math.tan(steer) / def.wheelbaseM));
  let x = 0,
    z = half,
    at = half;
  let index=0;
  for (const length of lengths) {
    const angle = joints?.[index*2]??((at - length / 2) * k),
      dx = (Math.sin(angle) * length) / 2,
      dz = (Math.cos(angle) * length) / 2;
    const part=parts[index++]??(parts[index-1]={x:0,z:0,angle:0,length});
    part.x=x-dx;part.z=z-dz;part.angle=angle;part.length=length;
    x -= 2 * dx;
    z -= 2 * dz;
    at -= length;
  }
  parts.length=index;
  if(poses?.length===(index-1)*17){
    for(let i=1;i<index;i++){
      const k=(i-1)*17;
      parts[i].x=poses[k];parts[i].z=poses[k+2];
    }
    return parts;
  }
  let mid=parts[0];
  for(const p of parts)if(Math.abs(p.z)<=p.length/2){mid=p;break;}
  const shift = mid.x - mid.z * Math.tan(mid.angle);
  for (const p of parts) p.x -= shift;
  return parts;
}

import type {VehicleState} from './types';
import {trials} from '../trials/pack-2';
/** Articulated single-track model. Each trailing axle sees the velocity
 * at the preceding drawbar. Tyre force and yaw inertia bound its response. */
export function advanceHitches(def:VehicleDefinition,state:VehicleState,dt:number){
 if(trials.haul==='now'||!isRig(def.id))return;
 const sizes=units[def.id];
 if(sizes.length<2)return;
 const joints=state.hitches??=new Array(sizes.length*2).fill(0);
 const speed=state.speedMps;
 let prior=0,rate=state.yawRate;
 joints[0]=0;joints[1]=rate;
 for(let i=1;i<sizes.length;i++){
  const k=i*2,reach=.78*sizes[i],mass=def.massKg*sizes[i]/def.lengthM;
  const inertia=mass*reach*reach/3;
  const delta=prior-joints[k];
  const slip=speed*Math.sin(delta)-joints[k+1]*reach;
  const force=Math.max(-mass*5,Math.min(mass*5,slip*mass*2));
  const omega=joints[k+1]+dt*force*reach/inertia;
  const limit=Math.min(.62,3.1/sizes[i]);
  const angle=joints[k]+dt*(omega-state.yawRate);
  joints[k]=Math.max(prior-limit,Math.min(prior+limit,angle));
  joints[k+1]=angle===joints[k]?omega:rate;
  prior=joints[k];rate=joints[k+1];
 }
}
export function validHitches(value:unknown){
 return value===undefined||Array.isArray(value)&&(value.length===4||value.length===6)&&value.every(n=>Number.isFinite(n)&&Math.abs(n)<100);
}

export function validTrailerPoses(value:unknown,id:string){
 if(value===undefined)return true;
 if(!isRig(id)||!Array.isArray(value)||value.length!==(units[id].length-1)*17)return false;
 for(let k=0;k<value.length;k+=17){
  for(let i=0;i<17;i++)if(!Number.isFinite(value[k+i])||Math.abs(value[k+i])>(i<3?45:i<13?400:1))return false;
  if(Math.abs(Math.hypot(value[k+3],value[k+4],value[k+5],value[k+6])-1)>.005)return false;
 }
 return true;
}
/** Relative up vector projected onto the tractor's up vector. */
export function trailerLean(poses?:readonly number[]){
 let lean=0;
 if(poses)for(let k=0;k<poses.length;k+=17)lean=Math.max(lean,2*(poses[k+3]**2+poses[k+5]**2));
 return lean;
}
