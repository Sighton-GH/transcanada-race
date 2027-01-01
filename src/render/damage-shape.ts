import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { DamageState, WheelId } from '../vehicles';

/**
 * Visible body deformation, derived only from the saved damage state so a restored save looks
 * the same as the car that was saved. applyCollision (vehicles/damage.ts) books 100% of a hit's
 * severity on the wheels of the struck side and 12% on the others, so the corner pattern tells
 * which end or side took the blows. The shapes are stylised, not a crash-structure simulation.
 */
export interface DamageZones { /** Where the car was struck (damage.ts, dentBody). */dents?: number[]; front: number; rear: number; left: number; right: number; body: number }
const SPILL = 0.12;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function damageZones(damage: DamageState): DamageZones {
  const w = damage.flats?{...damage.wheels,...damage.flats}:damage.wheels;
  const zone = (a: number, b: number, c: number, d: number) => clamp01(Math.min(a, b) - SPILL * Math.max(c, d));
  // Bodywork damage scales the zone so wheel wear alone (no crash) never crumples panels.
  const body = clamp01(damage.body);
  const scale = Math.min(1, body * 1.6);
  return {
    front: zone(w.frontLeft, w.frontRight, w.rearLeft, w.rearRight) * scale,
    rear: zone(w.rearLeft, w.rearRight, w.frontLeft, w.frontRight) * scale,
    left: zone(w.frontLeft, w.rearLeft, w.frontRight, w.rearRight) * scale,
    right: zone(w.frontRight, w.rearRight, w.frontLeft, w.rearLeft) * scale,
    body,
    dents: damage.dents,
  };
}

const TUCKED_ACROSS = .38, TUCKED_UP = .3;
/** A hard blow on a side takes its mirror off. */
export const mirrorGone = (zones: Readonly<Pick<DamageZones, 'left' | 'right'>>, x: number): boolean => (x < 0 ? zones.left : zones.right) >= .72;
/** Where the glass of a mirror goes that is gone: inside the door, out of sight. */
export const tucked = (frame: Readonly<BodyFrame>, x: number, z: number): [number, number, number] => [Math.sign(x) * frame.widthM * TUCKED_ACROSS, frame.minY + (frame.maxY - frame.minY) * TUCKED_UP, z];
/** The same as long as nothing changed that can be seen: a car that rubs along a barrier is not bent anew in every frame. */
export const damageKey = (z: Readonly<DamageZones>): string => [z.body, z.front, z.rear, z.left, z.right].map(v => Math.round(v * 400)).join(':') + (z.dents ? ':' + z.dents.map(v => Math.ceil(v * 60)).join(',') : '');
/** Largest crumple of the nose or tail, metres (a heavy frontal hit shortens the car by this). */
export const MAX_CRUMPLE_M = 0.38;
/** Largest inward door/side-panel dent, metres. */
export const MAX_SIDE_DENT_M = 0.12;

export interface BodyFrame { lengthM: number; widthM: number; minY: number; maxY: number; minZ: number; maxZ: number; /** Where the tyres begin, seen from each end: the wings stop there when that end is crushed. */tyres?: { front: number; rear: number } }

/** How far a place `x`, `z` of a crushed end (+1 nose, -1 tail) is pushed in, metres: most at the very end. */
function pushedIn(x: number, z: number, sign: 1 | -1, amount: number, frame: BodyFrame): number {
  const t = Math.max(0, (sign * z / frame.lengthM - 0.22) / 0.28), push = MAX_CRUMPLE_M * amount * t ** 3;
  if (!frame.tyres) return push;
  const room = Math.max(0, sign * z - (sign > 0 ? frame.tyres.front : -frame.tyres.rear)), aside = clamp01((Math.abs(x) / (frame.widthM * 0.5) - 0.46) / 0.22);
  return push + (Math.min(push, room * 0.85) - push) * aside;
}

/**
 * Writes the deformed body into out (same layout as base: x, y, z triples; +z is the nose,
 * -x is the left side). Keeps the original uniform end/side dents for overall body damage and
 * adds directional crumple, bonnet buckling and side dents from the zones.
 */
export function deformBody(base: ArrayLike<number>, out: number[], frame: BodyFrame, zones: DamageZones): number[] {
  const l = frame.lengthM, w = frame.widthM, height = Math.max(1e-3, frame.maxY - frame.minY);
  out.length = base.length;
  const damage = zones.body;
  const outside = w * .5 + .02;
  for (let i = 0; i < base.length; i += 3) {
    let x = base[i]!, y = base[i + 1]!, z = base[i + 2]!;
    const bx = x, bz = z, zr = bz / l, xr = bx / (w * 0.5), up = (y - frame.minY) / height;
    if(zones.dents){
      const dent=dentAt(zones.dents,xr,2*zr);
      x-=xr*.16*dent; z-=zr*.52*dent; y+=dent*.04*Math.sin(x*15+z*8);
    }
    if(zones.dents)y-=zones.dents[45]*.24*up**4;
    // A mirror that was struck off: what stood out beside the door is folded away inside it.
    if (Math.abs(bx) > outside && up > .4 && mirrorGone(zones, bx)) { out[i] = Math.sign(bx) * w * TUCKED_ACROSS; out[i + 1] = frame.minY + height * TUCKED_UP; out[i + 2] = bz; continue; }
    // Original uniform dents (kept so no damage level looks cleaner than before).
    const end = Math.max(0, (Math.abs(bz) / l - 0.34) / 0.16), sideDent = Math.max(0, 1 - Math.abs(zr) / 0.2) * Math.max(0, (Math.abs(xr) - 0.82) / 0.18);
    x -= Math.sign(bx) * damage * sideDent * 0.025; z -= Math.sign(bz) * damage * end * end * 0.065; y -= damage * end * 0.022;
    // Nose and tail crumple: the outer 28% of each end is pushed in, most at the very end.
    for (const [sign, amount] of [[1, zones.front], [-1, zones.rear]] as const) {
      if (amount <= 0) continue;
      const t = Math.max(0, (sign * zr - 0.22) / 0.28);
      if (t <= 0) continue;
      const k = amount * t ** 1.5;
      z -= sign * pushedIn(bx, bz, sign, amount, frame);
      // Folded sheet metal: a few ridges across the panel, bonnet/boot lid buckles upward.
      // Pressed steel folds along edges, so the waves are drawn with corners.
      const crease = (a: number) => Math.asin(Math.sin(a) * 0.98) / (Math.PI / 2), ridge = crease(bx * 13 + bz * 9) * 0.6 + crease(bz * 17 - bx * 5) * 0.6;
      // The lid folds upward along a line across its middle, sharpest halfway between the wings.
      // The lid lies lower in the middle than over the wings.
      const lid = 0.36 + 0.16 * Math.min(1, Math.abs(xr)) ** 2;
      const fold = Math.max(0, 1 - Math.abs(t - 0.40 - 0.09 * xr) / 0.21);
      y += k * (0.035 * ridge + (up > 0.55 ? 0.07 * Math.sin(t * Math.PI) : -0.02)) + (up > lid && sign > 0 ? amount * amount * (0.31 + 0.05 * crease(bx * 8)) * fold * (1 - 0.85 * Math.min(1, Math.abs(xr)) ** 2) * Math.min(1, (up - lid) / 0.08) * (Math.abs(zr) < 0.5 ? 1 : 0) : 0);
      x *= 1 - 0.07 * k;
    }
    // Door and side-panel dents, deepest around the middle of the car at mid height.
    for (const [sign, amount] of [[-1, zones.left], [1, zones.right]] as const) {
      if (amount <= 0) continue;
      const s = Math.max(0, (sign * xr - 0.55) / 0.45);
      if (s <= 0) continue;
      const bell = Math.exp(-(((zr + 0.04) / 0.24) ** 2)) * Math.exp(-(((up - 0.45) / 0.3) ** 2));
      const k = amount * s * bell;
      x -= sign * k * (MAX_SIDE_DENT_M + 0.025 * Math.sin(bz * 13 + up * 7));
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return out;
}

/** Raises parts that lie on the skin (seams, stripes, lamps) off a crushed end by up to 14 mm, so that folded sheet metal does not show through them. */
export function raiseParts(out: number[] | Float32Array, normals: ArrayLike<number>, base: ArrayLike<number>, frame: BodyFrame, zones: DamageZones): void {
  if (zones.front + zones.rear <= 0) return;
  for (let i = 0; i < base.length; i += 3) {
    const z = base[i + 2]! / frame.lengthM, k = 0.014 * (z > 0 ? zones.front : zones.rear) * Math.min(1, Math.max(0, (Math.abs(z) - 0.2) / 0.06));
    if (k > 0) for (let a = 0; a < 3; a++) out[i + a] = out[i + a]! + normals[i + a]! * k;
  }
}

export interface WheelTilt { camberRad: number; toeRad: number }
/** Bent suspension shows as a leaning, toed wheel once a corner is badly hit (over 55%). */
export function wheelTilt(id: WheelId, wheelDamage: number): WheelTilt {
  const k = clamp01((wheelDamage - 0.55) / 0.45);
  if (k <= 0) return { camberRad: 0, toeRad: 0 };
  const left = id.endsWith('Left'), front = id.startsWith('front');
  return { camberRad: (left ? -1 : 1) * 0.16 * k, toeRad: (left ? 1 : -1) * (front ? 0.09 : 0.05) * k };
}

/** How far a torn bumper hangs down at the end that took the hits (0 = attached). */
export function looseBumper(amount: number): number { return clamp01((amount - 0.45) / 0.4); }

/** Hangs a torn bumper from its hinge at the crushed end (+1 nose, -1 tail), or puts it away when that end is sound. */
export function looseBumperPose(pivot: TransformNode, sign: 1 | -1, amount: number, frame: BodyFrame): void {
  const hang = looseBumper(amount); pivot.setEnabled(hang > 0);
  if (hang <= 0) return;
  const tip = sign > 0 ? frame.maxZ : frame.minZ, endZ = tip - sign * pushedIn(frame.widthM * .31, tip, sign, amount, frame) * .92;
  pivot.position.set(frame.widthM * .31, frame.minY + .14 + .02 * (1 - hang), endZ + sign * .015); pivot.rotation.set(sign * .12 * hang, 0, .24 * hang);
}

export function dentAt(grid:readonly number[],x:number,z:number){
 const u=clamp01((x+1)/2)*4,v=clamp01((z+1)/2)*8;
 const i=Math.min(3,Math.floor(u)),j=Math.min(7,Math.floor(v)),n=i+j*5;
 return ((1-u+i)*grid[n]+(u-i)*grid[n+1])*(1-v+j)+
        ((1-u+i)*grid[n+5]+(u-i)*grid[n+6])*(v-j);
}
