/** What stops the outside cameras (src/render/camera-room.ts), read from the solid world around the car. */
import RAPIER, { type Collider } from '@dimforge/rapier3d-compat';
import type { CameraSolids, Point } from '../render/camera-room';
import type { VehicleState } from '../vehicles';
import { getVehicleDefinition } from '../vehicles';
import { itemsAround, THING_STRIDE, type SolidLand } from '../world/solid-land';

/** A box as it is solid: its middle in the route's frame, half its sides, and its turn from x toward z. */
interface Box { x: number; z: number; low: number; top: number; long: number; wide: number; turn: number }
/** The parts of the physics world that the cameras look at. */
export interface SolidWorld {
  readonly origin: Readonly<Point>;
  readonly land: { landTiles(): Iterable<SolidLand> };
  /** Ground, roads, walls and buildings within a distance of a place in the route's frame, but not railings, signs and other low things. */
  wallsNear(at: Readonly<Point>, reachM: number): Iterable<Collider>;
  /** Those of them whose faces look down instead of out. */
  readonly lids: ReadonlySet<Collider>;
  tallVehicles(): Iterable<Readonly<VehicleState>>;
}
/** Smaller things than this across (posts, fences, hedges, cars) and lower ones do not stop a camera. */
const FROM_HALF_M = 1, FROM_HIGH_M = 2;
/** Houses are solid up to their eaves: their roofs rise by up to this share of their width above them, and stand out this far. */
const ROOF_SHARE = .4, ROOF_MOST_M = 5, EAVES_M = .5;
/** Vehicles lower than this stay under the camera. */
export const TALL_VEHICLE_M = 2.2;
/** An eye that stands in a house or a truck has the middle of it within this distance. */
const EYE_M = 40;
/** How a hit on a face from behind is marked. */
const BACK = 1;
const NO_TURN = { x: 0, y: 0, z: 0, w: 1 }, STILL = { x: 0, y: 0, z: 0 };

/** Where a line enters and leaves a box grown by `grow`, in metres along it, or null where it misses. */
function through({ x, z, low, top, long, wide, turn }: Box, from: Point, way: Point, grow: number): [number, number] | null {
  const c = Math.cos(turn), s = Math.sin(turn), dx = from.x - x, dz = from.z - z; let a = -Infinity, b = Infinity;
  for (const [at, go, lo, hi] of [
    [dx * c + dz * s, way.x * c + way.z * s, -long - grow, long + grow],
    [dz * c - dx * s, way.z * c - way.x * s, -wide - grow, wide + grow],
    [from.y, way.y, low - grow, top + grow],
  ] as const) {
    if (Math.abs(go) < 1e-9) { if (at < lo || at > hi) return null; continue; }
    const p = (lo - at) / go, q = (hi - at) / go; a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
  }
  return a < b && b > 0 ? [a, b] : null;
}

export class WorldCameraSolids implements CameraSolids {
  private readonly ball = new RAPIER.Ball(1);
  constructor(private readonly world: SolidWorld) {}

  private *boxes(from: Point, way: Point, farM: number): Generator<Box> {
    const x = from.x + way.x * farM / 2, z = from.z + way.z * farM / 2, reach = farM / 2 + 2, seen = new Set<number>();
    for (const { things, thingCells } of this.world.land.landTiles()) {
      seen.clear(); itemsAround(thingCells, x, z, reach, i => { seen.add(i); });
      for (const i of seen) {
        const at = i * THING_STRIDE, long = things[at + 3]!, wide = things[at + 4]!, up = things[at + 5]!, base = things[at + 1]!; if (Math.min(long || wide, wide) < FROM_HALF_M || up < FROM_HIGH_M) continue;
        const roof = long ? Math.min(ROOF_MOST_M, 2 * wide * ROOF_SHARE) : 1.8;
        yield { x: things[at]!, z: things[at + 2]!, low: base - things[at + 6]!, top: base + up + roof, long: (long || wide) + EAVES_M, wide: wide + EAVES_M, turn: things[at + 7]! };
      }
    }
    for (const { position: p, heading, definitionId } of this.world.tallVehicles()) {
      const def = getVehicleDefinition(definitionId), low = p.y - def.cogHeightM;
      yield { x: p.x, z: p.z, low, top: low + def.heightM, long: def.lengthM / 2, wide: def.widthM / 2, turn: Math.PI / 2 - heading };
    }
  }

  reach(from: Point, way: Point, farM: number, radiusM: number): number {
    let far = farM;
    // What the car itself stands in (a shed that it broke into) lets the camera go through.
    for (const box of this.boxes(from, way, farM)) { const cut = through(box, from, way, radiusM); if (cut && cut[0] > 0) far = Math.min(far, cut[0]); }
    const o = this.world.origin, start = { x: from.x - o.x, y: from.y - o.y, z: from.z - o.z }, middle = { x: from.x + way.x * far / 2, y: from.y + way.y * far / 2, z: from.z + way.z * far / 2 };
    this.ball.radius = radiusM;
    for (const collider of this.world.wallsNear(middle, far / 2 + radiusM)) {
      const hit = collider.castShape(STILL, this.ball, start, NO_TURN, way, 0, far, false);
      if (hit) far = Math.min(far, hit.time_of_impact);
    }
    return Math.max(0, far);
  }

  buried(eye: Point, way: Point, farM: number): number {
    const o = this.world.origin; let moved = 0;
    // Out of one thing it may still be in the next one.
    for (let turn = 0; turn < 8; turn++) {
      const from = { x: eye.x + way.x * moved, y: eye.y + way.y * moved, z: eye.z + way.z * moved }; let out = 0;
      for (const box of this.boxes(from, way, Math.min(EYE_M, farM - moved))) { const cut = through(box, from, way, .3); if (cut && cut[0] <= 0) out = Math.max(out, cut[1]); }
      const ray = new RAPIER.Ray({ x: from.x - o.x, y: from.y - o.y, z: from.z - o.z }, way), left = farM - moved, middle = { x: from.x + way.x * left / 2, y: from.y + way.y * left / 2, z: from.z + way.z * left / 2 };
      // The nearest wall on the way in, seen from its back: the eye is behind it.
      let near = Infinity, back = false;
      for (const collider of this.world.wallsNear(middle, left / 2)) {
        const hit = collider.castRayAndGetNormal(ray, Math.min(left, near), false); if (!hit || hit.timeOfImpact >= near) continue;
near = hit.timeOfImpact; back = (hit.featureId === BACK) !== this.world.lids.has(collider);
      }
      if (back) out = Math.max(out, near + .3);
      if (!out) return moved;
      moved += out + .05; if (moved >= farM) return farM;
    }
    return moved;
  }
}
