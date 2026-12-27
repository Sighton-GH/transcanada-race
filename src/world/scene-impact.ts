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
export interface Displacement { matrix?:number[]; pivot?:number; orientation?:{x:number;y:number;z:number;w:number}; x: number; y: number; z: number; yaw: number; crush: number; tip?: number; lift?:number }
/** Session only. The shared layout supplies item identity across detail levels. */
export const displaced = new WeakMap<SceneItem, Displacement>();
export const debris = new WeakMap<WorldRoute, Map<SceneItem, RouteFollowerObstacle>>();

/** These props yield to a car and must never count as permanent lane closures. */
export const yielding: Partial<Record<SceneModel['kind'],readonly [number,number,number]>> = {
  cone:[.18,.33,.18], drum:[.29,.5,.29], sign:[.48,.8,.12], barricade:[.84,.52,.21], flare:[.08,.19,.08]
};
