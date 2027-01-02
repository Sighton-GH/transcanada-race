// Rival race pace, shared by far-field rivals (stepRivals) and near physical rivals
// (physical-agents.ts), so a rival drives the same whether or not the player can see it.
// 06-RACER-AI and D39: same car abilities as the player, no catch-up, ranked by real progress.
// Engineering estimates, not measured racing data.
import type { TrafficAgent } from './traffic';
import type { RivalTraits } from '../race/types';
import type { VehicleDefinition } from '../vehicles';

const GRAVITY = 9.80665;
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x));
const angle = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/** Most g a car's tyres are asked for in a bend by all but the best drivers, as a share of what they hold. */
const TYRE_SHARE = .72;
/** The figures below run from a careful driver (0) to a quick one (1); `rivalStyle` goes on beyond both for beginners and aces. */
const share = (value: number, low: number, high: number) => clamp((value - low) / (high - low), 0, 1);
const between = (low: number, high: number, t: number) => low + (high - low) * t;
/** How one rival drives: every figure is well inside what the car and its tyres can do, and comes only from the driver's traits. */
export interface RivalStyle {
  /** Share of the car's stock top speed held on an open straight. */
  cruiseShare: number;
  /** Lateral g planned in slow bends, and in fast ones (eased between CORNER_TAPER's speeds). */
  slowCornerG: number; fastCornerG: number;
  /** Braking g planned before a bend, per unit road grip. */
  brakeG: number;
  /** Seconds behind a car ahead, and the braking (m/s²) counted on while closing on it. */
  headwayS: number; closingMps2: number;
  /** Most of the pedal, and how far below the planned speed the car must be before nitro is worth it (m/s). */
  throttle: number; nitroRoomMps: number;
  /** Largest share of the pace lost on a less steady driver's off moments. */
  wander: number;
  /** Most g the tyres are asked for in a bend, as a share of what they hold. */
  tyreShare: number;
}
/** Speeds (m/s) between which slowCornerG eases to fastCornerG: at speed a car runs wider of its lane for the same g. */
export const CORNER_TAPER = { fromMps: 40, toMps: 65 } as const;
/**
 * Pace at which the two ends of the field begin. Every driver was between them until January 2027, and drives exactly as
 * before there, so a race saved earlier goes on with the field it had (a save keeps each rival's traits).
 */
const CAREFUL_PACE = .79, QUICK_PACE = .95;
/** The slowest driver there is, at pace BEGINNER_PACE, and the best, at pace 1: still inside the car's own top speed and the grip of its tyres. */
const BEGINNER_PACE = .6;
const BEGINNER: RivalStyle = { cruiseShare: .6, slowCornerG: .5, fastCornerG: .37, brakeG: .34, headwayS: .75, closingMps2: 4, throttle: .9, nitroRoomMps: 22, wander: .07, tyreShare: .72 };
const ACE: RivalStyle = { cruiseShare: .995, slowCornerG: 1.14, fastCornerG: .9, brakeG: .86, headwayS: .5, closingMps2: 5.2, throttle: 1, nitroRoomMps: 4, wander: .004, tyreShare: .82 };
function toward(from: RivalStyle, to: RivalStyle, t: number): RivalStyle {
  const mixed = { ...from }; for (const key of Object.keys(from) as (keyof RivalStyle)[]) mixed[key] = between(from[key], to[key], t); return mixed;
}
export function rivalStyle(traits: Pick<RivalTraits, 'pace'> & Partial<RivalTraits>): RivalStyle {
  const quick = share(traits.pace, CAREFUL_PACE, QUICK_PACE), bold = share(1 - (traits.caution ?? .9), .02, .27), steady = share(traits.consistency ?? .95, .82, .99), daring = quick * .7 + bold * .3;
  const style: RivalStyle = { cruiseShare: between(.8, .97, quick), slowCornerG: between(.76, .98, daring), fastCornerG: between(.56, .76, daring), brakeG: between(.5, .7, daring),
    headwayS: between(.7, .35, daring), closingMps2: between(4.5, 6.5, daring), throttle: between(.92, 1, quick), nitroRoomMps: between(12, 6, daring), wander: between(.05, .01, steady), tyreShare: TYRE_SHARE };
  if (traits.pace > QUICK_PACE) return toward(style, ACE, share(traits.pace, QUICK_PACE, 1));
  return traits.pace < CAREFUL_PACE ? toward(style, BEGINNER, share(CAREFUL_PACE - traits.pace, 0, CAREFUL_PACE - BEGINNER_PACE)) : style;
}
const styles = new WeakMap<object, RivalStyle>();
function cachedStyle(traits: Pick<RivalTraits, 'pace'> & Partial<RivalTraits>): RivalStyle {
  let style = styles.get(traits); if (!style) styles.set(traits, style = rivalStyle(traits)); return style;
}
export function styleOf(rival: { traits: RivalTraits }): RivalStyle { return cachedStyle(rival.traits); }

/**
 * Speed a rival holds on a straight, dry, empty road: 60 to 99.5% of the car's stock top speed by driver, whatever the
 * posted limit. Wet roads and engine damage slow it. Bends, crests and traffic come on top.
 */
export function rivalCruiseSpeedMps(def: Pick<VehicleDefinition, 'stockTopSpeedMps'>, traits: Pick<RivalTraits, 'pace'> & Partial<RivalTraits>, grip: number, powertrainDamage: number): number {
  return def.stockTopSpeedMps * cachedStyle(traits).cruiseShare * Math.sqrt(clamp(grip, .15, 1)) * (1 - clamp(powertrainDamage, 0, 1) * .5);
}
/** A less steady driver has slower stretches. It depends on the place only, so it repeats exactly. */
export function rivalForm(id: string, style: Pick<RivalStyle, 'wander'>, progressM: number): number {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6283;
  return 1 - style.wander * (.5 + .5 * Math.sin(progressM / 1700 + h / 1000) * Math.cos(progressM / 6100 + h / 500));
}

/** Fastest speed for a bend. Over a crest (`crest`, 1/m) the tyres carry less the faster it goes, so they hold less too. */
function cornerMps(curvature: number, style: RivalStyle, tyreGrip: number, grip: number, crest = 0): number {
  if (curvature < 1e-5) return Infinity;
  const g = clamp(grip, .15, 1.2), slow = Math.min(style.slowCornerG, tyreGrip * style.tyreShare), fast = Math.min(style.fastCornerG, tyreGrip * style.tyreShare);
  curvature += crest * g * slow;
  const plain = Math.sqrt(GRAVITY * g * slow / curvature); if (plain <= CORNER_TAPER.fromMps) return plain;
  // k v^2 = G g (slow - slope (v - from)) between the two speeds, `fast` above them.
  const slope = (slow - fast) / (CORNER_TAPER.toMps - CORNER_TAPER.fromMps), b = GRAVITY * g * slope, c = GRAVITY * g * (slow + slope * CORNER_TAPER.fromMps);
  const inside = (-b + Math.sqrt(b * b + 4 * curvature * c)) / (2 * curvature);
  return inside <= CORNER_TAPER.toMps ? inside : Math.max(CORNER_TAPER.toMps, Math.sqrt(GRAVITY * g * fast / curvature));
}
/**
 * Moving across the road costs grip as well as the bend does: the share (.25 to 1) of its usual sideways pace a car
 * keeps in a bend, or it runs wide of its lane near the limit.
 */
export function moveSpare(speedMps: number, curvature: number, limitG = .62): number { return clamp(1.35 - speedMps * speedMps * curvature / (GRAVITY * limitG), .25, 1); }
/** Vertical g through a dip and over a crest: beyond them the springs run out, or the wheels hold too little to steer with. */
const DIP_G = 1, CREST_G = .55;

/**
 * The road ahead as a rival reads it: bends (1/m) and, where known, dips (positive) and crests by chainage, the slope, and
 * the racing line through the bends (signed curvature and offset from the road's centre, src/ai/rival-road.ts).
 */
export type RoadShape = ((progressM: number) => number) & { verticalAt?: (progressM: number) => number; gradeAt?: (progressM: number) => number; lineCurvatureAt?: (progressM: number) => number; lineOffsetAt?: (progressM: number) => number };
const ROUNDS_OFF_MPS = 45, STEP_M = 10, CHUNK = 128, AHEAD = 170;
interface Profile { shape: RoadShape; grip: number; endM: number; carId: string; chunks: Map<number, Float32Array> }
/** By driver: on the racing line, and held to a lane. */
const profiles = [new WeakMap<object, Profile>(), new WeakMap<object, Profile>()] as const;
/**
 * Fastest speed at a chainage from which the rival can still slow for everything after it. Worked out once per
 * 1.3 km of road and then only looked up, so a rival costs the same however far it plans. `inLane`: held to a lane by
 * cars around it, so it cannot use the racing line.
 */
export function rivalRoadLimitMps(rival: { traits: RivalTraits; carId: string }, def: Pick<VehicleDefinition, 'tyreGrip'>, shape: RoadShape, progressM: number, endM: number, grip: number, inLane = false): number {
  const line = inLane ? undefined : shape.lineCurvatureAt, known = profiles[line ? 0 : 1];
  const wet = Math.round(clamp(grip, .15, 1.2) * 40) / 40; let profile = known.get(rival.traits);
  if (!profile || profile.shape !== shape || profile.grip !== wet || profile.endM !== endM || profile.carId !== rival.carId) known.set(rival.traits, profile = { shape, grip: wet, endM, carId: rival.carId, chunks: new Map() });
  const at = Math.max(0, progressM) / STEP_M, i = Math.floor(at), t = at - i, read = (index: number) => {
    const c = Math.floor(index / CHUNK); let chunk = profile.chunks.get(c);
    if (!chunk) {
      const style = styleOf(rival), slowing = 2 * STEP_M * GRAVITY * style.brakeG * wet, base = c * CHUNK; chunk = new Float32Array(CHUNK); let next = Infinity;
      for (let k = CHUNK + AHEAD; k >= 0; k--) {
        const s = (base + k) * STEP_M; let v = Infinity;
        if (s <= endM) {
          const vertical = shape.verticalAt?.(s) ?? 0, crest = Math.max(0, -vertical);
          if (line) v = cornerMps(Math.abs(line(s)), style, def.tyreGrip, wet, crest);
          else {
            // The mapped centre line bends at its points; a car rounds those off inside its lane, over more road the faster it goes.
            const near = (shape(s - STEP_M) + shape(s) + shape(s + STEP_M)) / 3; v = cornerMps(near, style, def.tyreGrip, wet, crest);
            if (v > ROUNDS_OFF_MPS) v = Math.max(ROUNDS_OFF_MPS, cornerMps((near * 3 + shape(s - 2 * STEP_M) + shape(s + 2 * STEP_M)) / 5, style, def.tyreGrip, wet, crest));
          }
          if (Math.abs(vertical) > 1e-5) v = Math.min(v, Math.sqrt(GRAVITY * (vertical > 0 ? DIP_G : CREST_G) / Math.abs(vertical)));
        }
        next = Math.min(v, Math.sqrt(next * next + slowing)); if (k < CHUNK) chunk[k] = next;
      }
      profile.chunks.set(c, chunk); for (const key of profile.chunks.keys()) if (Math.abs(key - c) > 1) profile.chunks.delete(key);
    }
    return chunk[index - c * CHUNK]!;
  };
  const a = read(i), b = read(i + 1); return Number.isFinite(a) && Number.isFinite(b) ? a * (1 - t) + b * t : Math.min(a, b);
}

/**
 * Share of its cruising speed a rival can afford on the fuel or charge left to the next station (or the finish): it
 * eases off, as a player watching the gauge would, rather than run dry on a long stretch. Air resistance sets most of
 * the use, so a little speed saves a lot.
 */
export function rivalFuelPace(energy: number, energyPerM: number, distanceM: number): number {
  const need = energyPerM * distanceM * 1.15 + .04; return need <= energy ? 1 : clamp(Math.sqrt(energy / need), .5, 1);
}

/**
 * Civilian traffic slows a rival that has to thread through it: each same-direction car within
 * 200 m ahead costs about 10% of pace, to at most 40%. A rival still passes, so it is never held
 * to the traffic's own speed. The near-field rivals do real gap and lane checks instead.
 */
export function rivalTrafficFactor(traffic: readonly Pick<TrafficAgent, 'progressM' | 'direction'>[] | undefined, progressM: number): number {
  if (!traffic?.length) return 1;
  let ahead = 0;
  for (const agent of traffic) if (agent.direction === 1 && agent.progressM > progressM && agent.progressM - progressM <= 200) ahead++;
  return Math.max(.6, 1 / (1 + .1 * ahead));
}

/**
 * Centreline curvature (1/m) by chainage, from headings 5 m either side of each point, the same estimate the near route
 * follower uses, with the vertical curvature (`verticalAt`) and the slope (`gradeAt`) beside it. Precomputed every spacingM metres; looked up nearest.
 */
export function routeCurvatureSampler(sample: (chainage: number) => { heading: number; grade?: number }, lengthM: number, spacingM = 10): RoadShape {
  const count = Math.max(1, Math.ceil(lengthM / spacingM) + 1);
  const table = new Float32Array(count), vertical = new Float32Array(count), slope = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = Math.min(lengthM, i * spacingM);
    const a = sample(Math.max(0, s - 5)), b = sample(Math.min(lengthM, s + 5));
    const span = Math.min(lengthM, s + 5) - Math.max(0, s - 5);
    table[i] = span > .1 ? Math.abs(angle(b.heading - a.heading)) / span : 0;
    slope[i] = ((a.grade ?? 0) + (b.grade ?? 0)) / 2;
    vertical[i] = span > .1 ? ((b.grade ?? 0) - (a.grade ?? 0)) / span : 0;
  }
  const look = (values: Float32Array) => (progressM: number) => Number.isFinite(progressM) ? values[clamp(Math.round(progressM / spacingM), 0, count - 1)]! : 0;
  return Object.assign(look(table), { verticalAt: look(vertical), gradeAt: look(slope) });
}
