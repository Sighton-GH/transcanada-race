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
export function segments(def: VehicleDefinition, steer: number): Segment[] {
  if (!isRig(def.id)) return [];
  const lengths = units[def.id],
    half = def.lengthM / 2;
  const limit = Math.min(0.024, 2.8 / (half * half)),
    k = Math.max(-limit, Math.min(limit, Math.tan(steer) / def.wheelbaseM));
  let x = 0,
    z = half,
    at = half;
  const parts: Segment[] = [];
  for (const length of lengths) {
    const angle = (at - length / 2) * k,
      dx = (Math.sin(angle) * length) / 2,
      dz = (Math.cos(angle) * length) / 2;
    parts.push({ x: x - dx, z: z - dz, angle, length });
    x -= 2 * dx;
    z -= 2 * dz;
    at -= length;
  }
  const mid = parts.find((p) => Math.abs(p.z) <= p.length / 2)!;
  const shift = mid.x - mid.z * Math.tan(mid.angle);
  for (const p of parts) p.x -= shift;
  return parts;
}
