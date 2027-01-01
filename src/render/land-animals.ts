/**
 * Draws the animals of the loaded tiles (src/world/wildlife.ts). Each kind has a few poses; an animal
 * grazes, looks up, wanders and, when a car comes close and fast, runs a little way from the road and
 * comes back once it is quiet. All copies of one pose are one draw. Nothing about them is saved.
 */
import '@babylonjs/core/Meshes/thinInstanceMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Vec3 } from '../world/geodesy';
import { ANIMALS, ANIMAL_STRIDE, buildAnimal, FLIGHT_POINTS, POSES, type Animal } from '../world/wildlife';
import type { LandThingsMaterial } from './land-things';

interface Resident { readonly kind: number; readonly seed: number; readonly way: Float64Array; readonly lengthM: number; /** Metres run along its way. */ ran: number; /** Still running until this moment. */ until: number }
interface ResidentTile {readonly herd:readonly Resident[];readonly minX:number;readonly maxX:number;readonly minZ:number;readonly maxZ:number}
const MOST = 96, RUN_MPS: Partial<Record<Animal, number>> = { 'cow-black': 3.2, 'cow-red': 3.2, goose: 2.2, 'black-bear': 7, grizzly: 7.5 };
/** Bears sleep through the winter, and the geese have gone. */
const AWAY_IN_WINTER: ReadonlySet<Animal> = new Set(['black-bear', 'grizzly', 'goose']);

export class LandAnimals {
  private readonly tiles = new Set<ResidentTile>();
  private readonly meshes: (Mesh | null)[] = ANIMALS.flatMap(() => POSES.map(() => null));
  private readonly matrices: (Float32Array | null)[] = this.meshes.map(() => null);
  private readonly counts = new Uint16Array(ANIMALS.length * POSES.length);
  private lastTime: number | null = null;
  private reachM = 420;
  winter = false;
  drawn = 0;
  constructor(private readonly material: LandThingsMaterial, private readonly root: TransformNode) {}
  /** Match the actual instance attributes even if the first tile has no animals. */
  rehearse(): Mesh | undefined {
    if (!this.reachM) return;
    const mesh = this.material.mesh('animal-rehearsal', buildAnimal('goose', 'graze'));
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.thinInstanceSetBuffer('matrix', Float32Array.of(1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-1e6,0,1), 16, false);
    return mesh;
  }
  setDistance(reachM: number): void { this.reachM = reachM; }
  add(spots: Float32Array, anchor: Readonly<Vec3>): () => void {
    const herd: Resident[] = [];
    for (let i = 0; i + ANIMAL_STRIDE <= spots.length; i += ANIMAL_STRIDE) {
      const way = Float64Array.from(spots.subarray(i + 2, i + ANIMAL_STRIDE), (v, k) => v + (k % 3 === 0 ? anchor.x : k % 3 === 1 ? anchor.y : anchor.z));
      let lengthM = 0;
      for (let k = 3; k < way.length; k += 3) lengthM += Math.hypot(way[k]! - way[k - 3]!, way[k + 2]! - way[k - 1]!);
      herd.push({ kind: spots[i]!, seed: spots[i + 1]!, ran: 0, until: 0, way, lengthM });
    }
    if (!herd.length) return () => undefined;
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const animal of herd){const x=animal.way[0]!,z=animal.way[2]!;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);}
    const tile={herd,minX,maxX,minZ,maxZ};
    this.tiles.add(tile); return () => { this.tiles.delete(tile); };
  }
  update(timeS: number, eye: { readonly x: number; readonly z: number }, vehicleSpeedMps = 0, vertical: Readonly<Vec3> = {x:0,y:1,z:0}): void {
    if (!this.reachM) { this.lastTime = null; if (this.drawn) { this.drawn = 0; for (const mesh of this.meshes) mesh?.setEnabled(false); } return; }
    const step = this.lastTime === null ? 0 : Math.min(.1, Math.max(0, timeS - this.lastTime)); this.lastTime = timeS;
    // A render step is capped for animation; it is not a speed measurement. Restores and long frames may move the focus independently of the car.
    const speed = step > 0 && Number.isFinite(vehicleSpeedMps) ? Math.abs(vehicleSpeedMps) : 0;
    const norm=Math.hypot(vertical.x,vertical.y,vertical.z),up=norm>0&&Number.isFinite(norm)?{x:vertical.x/norm,y:vertical.y/norm,z:vertical.z/norm}:{x:0,y:1,z:0};
    this.counts.fill(0); this.drawn = 0; const ox = Math.round(eye.x / 256) * 256, oz = Math.round(eye.z / 256) * 256, reach2 = this.reachM ** 2;
    for (const tile of this.tiles) {
      // Culling still uses the spawn place, as it does for each resident.
      const x=Math.max(0,tile.minX-eye.x,eye.x-tile.maxX),z=Math.max(0,tile.minZ-eye.z,eye.z-tile.maxZ);
      if(x*x+z*z>reach2)continue;
      for (const animal of tile.herd) {
        const dx = animal.way[0]! - eye.x, dz = animal.way[2]! - eye.z, d2 = dx * dx + dz * dz; if (d2 > reach2) continue;
        const name = ANIMALS[animal.kind]!; if (this.winter && AWAY_IN_WINTER.has(name)) continue;
        // The nearer and faster the car, the sooner they run; some are bolder than others.
        const wary = (name.startsWith('cow') || name === 'horse' ? 22 : 55) * (.6 + .8 * animal.seed); if (speed > 8 && d2 < wary * wary) animal.until = timeS + 4 + 5 * animal.seed;
        const run = RUN_MPS[name] ?? 10; let moving = 0;
        if (timeS < animal.until - 60) animal.until = 0;
        const alert = timeS < animal.until;
        if (alert && animal.ran < animal.lengthM) {
          animal.ran = Math.min(animal.lengthM, animal.ran + run * step);
          moving = animal.ran < animal.lengthM ? 1 : 0;
        } else if (timeS > animal.until + 14 && animal.ran > 0) {
          animal.ran = Math.max(0, animal.ran - .9 * step);
          moving = animal.ran > 0 ? -1 : 0;
        }
        const beat = timeS * (moving > 0 ? 3.4 : .9) + animal.seed * 9;
        // A slow round of a few steps while they graze.
        const slow = timeS * .012 + animal.seed * 41, roam = animal.ran > 0 || alert || moving ? 0 : 2.6, wx = Math.sin(slow * 1.7) * roam, wz = Math.cos(slow) * roam, grazing = !alert && Math.sin(timeS * .05 + animal.seed * 50) < .35;
        const pose = moving ? (beat % 1 < .5 ? 2 : 3) : grazing && name !== 'coyote' ? 0 : 1;
        const at = this.along(animal, animal.ran), x = at.x + wx, z = at.z + wz;
        let fx: number, fz: number; if (moving) { fx = at.dx * moving; fz = at.dz * moving; } else { const a = animal.seed * 40 + Math.floor(timeS / 23 + animal.seed * 7) * 1.3; fx = Math.cos(a); fz = Math.sin(a); }
        const lift=-.03+(moving>0?Math.abs(Math.sin(beat*6.28))*.09:0);
        this.put(animal.kind * POSES.length + pose, x - ox + up.x*lift, at.y + up.y*lift, z - oz + up.z*lift, fx, fz, .9 + .2 * ((animal.seed * 13) % 1),up);
      }
    }
    for (let k = 0; k < this.meshes.length; k++) {
      const mesh = this.meshes[k], count = this.counts[k]!; if (!mesh) continue; if (!count) { if (mesh.isEnabled(false)) mesh.setEnabled(false); continue; }
      mesh.position.set(ox, 0, oz); mesh.setEnabled(true); mesh.thinInstanceCount = count; mesh.thinInstanceBufferUpdated('matrix');
    }
  }
  private along(animal: Resident, ran: number) {
    const {way} = animal;
    let left = ran, fx = 1, fz = 0;
    for (let k = 0; k < FLIGHT_POINTS - 1; k++) {
      const p = k * 3, q = p + 3, dx = way[q]! - way[p]!, dz = way[q + 2]! - way[p + 2]!, n = Math.hypot(dx, dz);
      if (!n) continue;
      fx = dx / n; fz = dz / n;
      if (left <= n) {
        const t = left / n;
        return { x: way[p]! + dx * t, y: way[p + 1]! + (way[q + 1]! - way[p + 1]!) * t, z: way[p + 2]! + dz * t, dx: fx, dz: fz };
      }
      left -= n;
    }
    const last = way.length - 3;
    return { x: way[last]!, y: way[last + 1]!, z: way[last + 2]!, dx: fx, dz: fz };
  }
  private put(index: number, x: number, y: number, z: number, fx: number, fz: number, size: number, up: Readonly<Vec3>): void {
    const i = this.counts[index]!; if (i >= MOST) return;
    if (!this.meshes[index]) {
      const kind = ANIMALS[Math.floor(index / POSES.length)]!, pose = POSES[index % POSES.length]!, mesh = this.material.mesh(`animal-${kind}-${pose}`, buildAnimal(kind, pose, true));
      mesh.parent = this.root; mesh.alwaysSelectAsActiveMesh = true; this.matrices[index] = new Float32Array(MOST * 16); mesh.thinInstanceSetBuffer('matrix', this.matrices[index], 16, false); mesh.thinInstanceCount = 0; this.meshes[index] = mesh;
    }
    this.counts[index] = i + 1; this.drawn++;
    const m = this.matrices[index]!, o = i * 16; m.fill(0, o, o + 16);
    // Project the heading onto the tangent plane, so the standing and running poses use local up.
    const dot=fx*up.x+fz*up.z;let ax=fx-dot*up.x,ay=-dot*up.y,az=fz-dot*up.z,span=Math.hypot(ax,ay,az);
    if(span<1e-8){ax=up.y;ay=-up.x;az=0;span=Math.hypot(ax,ay);if(span<1e-8){ax=1;ay=0;span=1;}}
    ax/=span;ay/=span;az/=span;
    m[o]=ax*size;m[o+1]=ay*size;m[o+2]=az*size;
    m[o+4]=up.x*size;m[o+5]=up.y*size;m[o+6]=up.z*size;
    m[o+8]=(ay*up.z-az*up.y)*size;m[o+9]=(az*up.x-ax*up.z)*size;m[o+10]=(ax*up.y-ay*up.x)*size;
    m[o+12]=x;m[o+13]=y;m[o+14]=z;m[o+15]=1;
  }
  dispose(): void { for (const mesh of this.meshes) mesh?.dispose(false, false); this.tiles.clear(); }
}
