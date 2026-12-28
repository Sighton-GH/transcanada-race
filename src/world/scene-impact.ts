import type { SceneItem, SceneModel } from './road-scene-layout';
import type { WorldRoute } from './route';
import type { RouteFollowerObstacle } from '../ai/physical-agents';

// Approximate operating masses in kg for the fictional models. Strength is
// the onset of visible deformation, expressed as the object's speed change.
const mass: Partial<Record<SceneModel['kind'],number>> = {
  cone: 3, drum: 11, sign: 22, barricade: 35, flare: .6,
  barrier: 160, 'arrow-board': 420, 'message-board': 680, 'light-tower': 750, signal: 120,
  excavator: 24000, paver: 17000, roller: 11000, loader: 18000, 'dump-truck': 32000,
  'crash-truck': 14000, 'work-pickup': 2550, pipes: 2400, 'barrier-stack': 1800,
  police: 1900, ambulance: 5200, 'fire-engine': 17500, 'tow-truck': 8500, 'crashed-truck': 27000,
};
export function sceneMass(model: SceneModel): number {
  if (model.kind === 'car') return { sedan: 1550, suv: 2100, pickup: 2450, van: 2800 }[model.body];
  return mass[model.kind] ?? 0;
}
/** Where a struck thing is now: how far its middle moved, how high that was over its foot, how far it is pressed flat, and its turn since then as a matrix of three rows. */
export interface Displacement { x: number; y: number; z: number; middle: number; crush: number; turn: readonly number[] }
/** The turn from standing at `heading` to `q`. */
export function turnedBy(q: Readonly<{ x: number; y: number; z: number; w: number }>, heading: number): number[] {
  const a = Math.cos(heading / 2), r = -Math.sin(heading / 2), x = q.x * a - q.z * r, y = q.y * a + q.w * r, z = q.z * a + q.x * r, w = q.w * a - q.y * r;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
/** Where a point of the thing is now, from its foot, in `out`: `u`, `h` and `v` are its place there while the thing stood, `h` upward. */
export function displacedPoint(d: Displacement, u: number, h: number, v: number, out: { x: number; y: number; z: number }): void {
  const m = d.turn, t = h * (1 - d.crush) - d.middle;
  out.x = d.x + m[0]! * u + m[1]! * t + m[2]! * v; out.y = d.y + d.middle + m[3]! * u + m[4]! * t + m[5]! * v; out.z = d.z + m[6]! * u + m[7]! * t + m[8]! * v;
}
/** Session only. The shared layout supplies item identity across detail levels. */
export const displaced = new WeakMap<SceneItem, Displacement>();
export const debris = new WeakMap<WorldRoute, Map<SceneItem, RouteFollowerObstacle>>();

/** These props yield to a car and must never count as permanent lane closures. */
export const yielding: Partial<Record<SceneModel['kind'],readonly [number,number,number]>> = {
  cone:[.18,.33,.18], drum:[.29,.5,.29], sign:[.48,.8,.12], barricade:[.84,.52,.21], flare:[.08,.19,.08]
};
