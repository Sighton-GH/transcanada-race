/**
 * Stands cars and outside cameras in pieces of the real route and looks at them as the player does. What the camera may
 * not enter comes from the physics, as in the game; what it sees is asked of the drawn shapes, so that a thing that is
 * drawn and not solid, or solid and drawn from one side only, is found.
 */
import RAPIER, { type Collider } from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '../../src/app/physics-world';
import { WorldCameraSolids } from '../../src/app/camera-solids';
import { solidPart } from '../../src/app/surface-pieces';
import { CameraRoom, cameraFootprintRadius, raised, type Point } from '../../src/render/camera-room';
import { NEAR_M } from '../../src/render/depth';
import { createVehicleState, getVehicleDefinition } from '../../src/vehicles';
import { FACE } from '../../src/world/land-things';
import { SurfaceSampler } from '../../src/world/surface-sampler';
import { drawnTiles, type DrawnTile } from './ground-tiles';

/** As in the game: the camera stands this far behind the car and above it, and looks at a point ahead of it. */
export const VIEW = { backM: 8.2, upM: 3.1, centreM: .9 } as const;
/** A drawn face smaller than this is no wall: posts, lamps, benches, wires. */
const FACE_M2 = 1.2;
const LOW = new Set(['barrier', 'rail', 'sign', 'sign-metal']), WET = /^water/;
/** The kinds that the game draws from the outside only: from behind, a face of theirs is not there. */
const ONE_SIDED = new Set(['road', 'terrain', 'shoulder', 'structure', 'building', 'roof']);
export interface Look { kind: string; m: number; behind: boolean }
export interface Place { readonly x: number; readonly z: number; readonly y: number; readonly heading: number }

export class CameraWalk {
  readonly origin: Point; readonly solids: WorldCameraSolids;
  private readonly drawn = new RAPIER.World({ x: 0, y: 0, z: 0 });
  private readonly kinds = new Map<number, { kind: string; faces: number }>();
  private readonly ground: { anchor: Point; sampler: SurfaceSampler }[] = [];
  private constructor(readonly physics: PhysicsWorld, readonly tiles: readonly DrawnTile[]) {
    this.origin = { ...tiles[tiles.length >> 1]!.anchor }; physics.rebase({ x: this.origin.x - physics.origin.x, y: this.origin.y - physics.origin.y, z: this.origin.z - physics.origin.z });
    for (const tile of tiles) {
      const flat = (at: ArrayLike<number>, i: number) => `${at[i * 3]!.toFixed(2)},${at[i * 3 + 1]!.toFixed(2)},${at[i * 3 + 2]!.toFixed(2)}`, walls = new Set<string>();
      for (const s of tile.surfaces) if (s.kind === 'building') for (let i = 0; i < s.positions.length / 3; i++) walls.add(flat(s.positions, i));
      for (const surface of tile.surfaces) {
        if (!WET.test(surface.kind)) { const solid = solidPart(surface as Parameters<typeof solidPart>[0], surface.uvs ?? []); if (solid) { const c = physics.addSurface(solid, tile.anchor, surface.kind === 'terrain'); if (LOW.has(surface.kind)) physics.low.add(c); if (surface.kind === 'roof') physics.lids.add(c); } }
        // A roof on posts, with no wall at any corner, is drawn with a ceiling of its own (`canopy` in building-shapes.ts), which the solid roof leaves out.
        const open = (i: number) => surface.kind === 'roof' && [0, 1, 2].every(k => !walls.has(flat(surface.positions, surface.indices[i + k]!)));
        this.draw(surface.kind, surface.positions, surface.indices, tile.anchor, undefined, open);
      }
      if (tile.ground) {
        physics.land.addTile(tile.id, tile.ground.forest, tile.ground.solidLand ?? { close: new Float32Array(0), things: new Float32Array(0), treeCells: { keys: new Uint32Array(0), starts: new Uint32Array(1), items: new Uint32Array(0) }, thingCells: { keys: new Uint32Array(0), starts: new Uint32Array(1), items: new Uint32Array(0) } });
        this.ground.push({ anchor: tile.anchor, sampler: new SurfaceSampler([tile.ground], 48) });
        for (const part of tile.ground.things?.parts ?? []) this.draw('things', part.positions, Uint32Array.from(part.indices), tile.anchor, first => part.colours[first * 4 + 3] !== FACE.line);
      }
    }
    this.drawn.step();
    this.solids = new WorldCameraSolids(physics);
  }
  static async at(ranges: ReadonlyArray<readonly [number, number]>): Promise<CameraWalk> {
    const { tiles } = await drawnTiles(ranges), first = tiles[0]!.anchor;
    return new CameraWalk(await PhysicsWorld.create(null, null, createVehicleState('atlas-v16', { ...first })), tiles);
  }
  dispose(): void { this.physics.dispose(); this.drawn.free(); }
  private draw(kind: string, positions: ArrayLike<number>, indices: Uint32Array, anchor: Point, keep: (first: number) => boolean = () => true, ceiling: (i: number) => boolean = () => false): void {
    if (WET.test(kind)) return; const large: number[] = [], both: number[] = [], small = !ONE_SIDED.has(kind) && kind !== 'barrier';
    // Many walls of bridges and the ceilings of canopies are made of each face twice, once for either side: those are there from behind too.
    const corner = (i: number) => `${positions[i * 3]!.toFixed(2)},${positions[i * 3 + 1]!.toFixed(2)},${positions[i * 3 + 2]!.toFixed(2)}`, winding = (i: number) => { const c = [0, 1, 2].map(k => corner(indices[i + k]!)), first = c.indexOf([...c].sort()[0]!); return [c[first]!, c[(first + 1) % 3]!, c[(first + 2) % 3]!]; };
    const made = new Set<string>(); if (kind === 'structure' || kind === 'roof') for (let i = 0; i < indices.length; i += 3) made.add(winding(i).join(' '));
    for (let i = 0; i < indices.length; i += 3) {
      if (!keep(indices[i]!)) continue;
      const [a, b, c] = [0, 1, 2].map(k => { const at = indices[i + k]! * 3; return [positions[at]!, positions[at + 1]!, positions[at + 2]!] as const; }) as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], twice = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (twice < (small ? 2 * FACE_M2 : 1e-4)) continue; const [p, q, r] = made.size ? winding(i) : [];
      (made.has(`${p} ${r} ${q}`) || ceiling(i) ? both : large).push(indices[i]!, indices[i + 1]!, indices[i + 2]!);
    }
    for (const [faces, name] of [[large, kind], [both, `${kind} from both sides`]] as const) {
      if (!faces.length) continue;
      const o = this.origin, c = this.drawn.createCollider(RAPIER.ColliderDesc.trimesh(Float32Array.from(positions), Uint32Array.from(faces)).setTranslation(anchor.x - o.x, anchor.y - o.y, anchor.z - o.z));
      this.kinds.set(c.handle, { kind: name, faces: faces.length / 3 });
    }
  }
  /** Height of the ground, or undefined off the tiles. */
  groundY(x: number, z: number): number | undefined {
    for (const { anchor, sampler } of this.ground) { const y = sampler.sampleHeight(x - anchor.x, z - anchor.z); if (y !== undefined) return y + anchor.y; }
    return undefined;
  }
  /** What a line of sight meets first. */
  see(from: Point, way: Point, farM: number): Look | null {
    const o = this.origin, hit = this.drawn.castRayAndGetNormal(new RAPIER.Ray({ x: from.x - o.x, y: from.y - o.y, z: from.z - o.z }, way), farM, true); if (!hit) return null;
    const { kind } = this.kinds.get((hit.collider as Collider).handle)!; return { kind, m: hit.timeOfImpact, behind: ONE_SIDED.has(kind) && (hit.featureId === 1) !== (kind === 'roof') };
  }
  /** Where the camera wants to stand round a car, and where the game puts it once it has settled. */
  camera(car: Place, yaw: number, pitch = 0, zoom = 1, kept = true): { centre: Point; eye: Point; raise: number } {
    const def = getVehicleDefinition('atlas-v16'), centre = { x: car.x, y: car.y + def.cogHeightM + VIEW.centreM, z: car.z }, back = VIEW.backM * zoom, high = VIEW.upM * zoom - VIEW.centreM;
    const h = car.heading + yaw, up = { x: 0, y: 1, z: 0 }, wanted = raised({ x: -Math.sin(h) * back, y: high, z: -Math.cos(h) * back }, up, pitch), eye = { x: centre.x + wanted.x, y: centre.y + wanted.y, z: centre.z + wanted.z };
    if (!kept) return { centre, eye, raise: 0 };
    const room = new CameraRoom(); let at = eye; for (let i = 0; i < 40; i++) at = room.place(this.solids, centre, eye, up, .1, cameraFootprintRadius(NEAR_M.drive, 65 * Math.PI / 180, 16 / 9));
    return { centre, eye: at, raise: room.raise };
  }
}
/** Lines of sight all round an eye. */
export const ALL_ROUND: readonly Point[] = Array.from({ length: 60 }, (_, i) => { const y = 1 - (i + .5) / 30, r = Math.sqrt(1 - y * y), a = i * 2.399963; return { x: Math.cos(a) * r, y, z: Math.sin(a) * r }; });
