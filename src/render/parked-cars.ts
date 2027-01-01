/**
 * Draws the cars on the parking lots (src/world/parked-cars.ts): the traffic's own models, many copies to a draw. Near the
 * camera a car has its real shapes, farther off a hull of about a hundred triangles, and one that was hit (struckCars) is
 * a whole traffic car with its dents, where it was pushed to.
 */
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { createVehicleState, getVehicleDefinition, type VehicleState } from '../vehicles';
import { PARKED_KINDS, PARKED_PAINTS, parkedCars, struckAt, struckCars, type CarPose, type ParkedCar } from '../world/parked-cars';
import { COPY_GLOSS, COPY_MATT, COPY_PAINT, createActorVisual, standingShape, type ActorVisual } from './actor-visual';
import { along } from './car-design';
import { roadModels } from './road-models';

/** Real shapes up to this far, for at most so many cars, and every part of the nearest few, by graphics level. */
const NEAR_M = [0, 40, 65, 95, 120, 150], MOST_NEAR = [0, 10, 18, 30, 40, 56], WHOLE_M = [0, 0, 0, 16, 22, 30], MOST_WHOLE = 5;
/** What stops a car shows at least so far, whatever the level. */
const LEAST_SEEN_M = 170;
/** The lists are made anew when the camera has gone this far. */
const REFRESH_M = 3, STRUCK_DRAWN_M = 120, MOST_STRUCK = 10;
/** The alarm of a car that was hit goes for this long. */
const ALARM_S = 22;
/** Kinds that share a hull far off. */
const HULL_OF = [0, 1, 0, 5, 4, 5, 6, 7, 8, -1, -1, -1, -1, -1, -1];

interface Shape { positions: Float32Array; normals: Float32Array; tones: Uint8Array; indices: Uint32Array }
/** One model at one step of detail with room for its copies. */
interface Batch { mesh: Mesh; matrices: Float32Array; paints: Float32Array; room: number; count: number }

class ParkedPlugin extends MaterialPluginBase {
  constructor(material: PBRMaterial) { super(material, 'ParkedCars', 150, undefined, true, true); }
  override getClassName(): string { return 'ParkedPlugin'; }
  override isCompatible(language: number): boolean { return language === 0 || language === 1; }
  override getAttributes(attributes: string[]): void { attributes.push('parkedTone', 'parkedPaint'); }
  override getCustomCode(type: string, language = 0): { [point: string]: string } | null {
    const wgsl = language === 1, varying = wgsl ? 'varying vParkedTone: vec4f;varying vParkedPaint: vec4f;\n' : 'varying vec4 vParkedTone;varying vec4 vParkedPaint;\n';
    const inn = wgsl ? 'vertexInputs.' : '', out = wgsl ? 'vertexOutputs.' : '', at = wgsl ? 'fragmentInputs.' : '', f = wgsl ? 'let ' : 'float ';
    if (type === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: (wgsl ? 'attribute parkedTone: vec4f;attribute parkedPaint: vec4f;\n' : 'attribute vec4 parkedTone;attribute vec4 parkedPaint;\n') + varying, CUSTOM_VERTEX_MAIN_END: `\n${out}vParkedTone=${inn}parkedTone;${out}vParkedPaint=${inn}parkedPaint;\n` };
    // Finish: 0 matt, a third metal, two thirds gloss, one paint. Dust lies on the low parts and on what looks up.
    return type === 'fragment' ? {
      CUSTOM_FRAGMENT_DEFINITIONS: varying,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `\n{${f}parkedIsPaint=step(.84,${at}vParkedTone.a);surfaceAlbedo=mix(${at}vParkedTone.rgb*${at}vParkedTone.rgb,${at}vParkedPaint.rgb,parkedIsPaint);${f}parkedDust=${at}vParkedPaint.a*(.35+.65*clamp(${at}vNormalW.y,0.,1.));surfaceAlbedo=mix(surfaceAlbedo,${wgsl ? 'vec3f' : 'vec3'}(.17,.15,.12),parkedDust*(.25+.75*parkedIsPaint));}\n`,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `\n{${f}parkedFinish=${at}vParkedTone.a*3.;metallicRoughness.r=step(.5,parkedFinish)*(1.-step(1.5,parkedFinish))*.6+step(2.5,parkedFinish)*.25;metallicRoughness.g=mix(mix(.85,.52,step(.5,parkedFinish)),.16,step(1.5,parkedFinish))+step(2.5,parkedFinish)*(.14+.5*${at}vParkedPaint.a);}\n`,
    } : null;
  }
}

/** A closed hull along a model's own lines, on eight-sided wheels, with its shade on the ground; the origin is the car's middle at the height of the rig's. */
export function hullShape(kind: number): Shape {
  const { def: id, model: number, longM, wideM, highM, cogM } = PARKED_KINDS[kind]!, model = roadModels(getVehicleDefinition(id))[number]!; if (model.kind !== 'car') throw new Error('No hull for ' + model.id);
  const { design: d } = model, c = d.canopy, half = wideM / 2, p: number[] = [], n: number[] = [], t: number[] = [], ix: number[] = [], at = (s: number, y: number, w: number): [number, number, number] => [w, y - cogM, s];
  const face = (corners: [number, number, number][], tone: readonly [number, number, number, number], out?: [number, number, number]) => {
    const [a, b, e] = corners as [[number, number, number], [number, number, number], [number, number, number]]; let x = (b[1] - a[1]) * (e[2] - a[2]) - (b[2] - a[2]) * (e[1] - a[1]), y = (b[2] - a[2]) * (e[0] - a[0]) - (b[0] - a[0]) * (e[2] - a[2]), z = (b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0]);
    const mid = corners.reduce((m, q) => [m[0] + q[0] / corners.length, m[1] + q[1] / corners.length, m[2] + q[2] / corners.length], [0, 0, 0]), way = out ?? [mid[0]!, mid[1]! - .1, mid[2]!], turned = x * way[0]! + y * way[1]! + z * way[2]! < 0, length = Math.hypot(x, y, z) || 1; if (turned) { x = -x; y = -y; z = -z; }
    const first = p.length / 3; for (const q of corners) { p.push(...q); n.push(x / length, y / length, z / length); t.push(...tone); }
    // Babylon shows the side of a triangle that its corners run clockwise around.
    for (let k = 2; k < corners.length; k++) ix.push(first, first + (turned ? k - 1 : k), first + (turned ? k : k - 1));
  };
  const paint = [255, 255, 255, COPY_PAINT] as const, glass = [40, 46, 50, COPY_GLOSS] as const, dark = [62, 62, 64, COPY_MATT] as const;
  const rings = (list: [number, number, number][][], tone: (ring: number, side: number) => readonly [number, number, number, number]) => {
    // Outward is up along the top, by the way the sides look; a steep end looks ahead or back.
    for (let r = 1; r < list.length; r++) for (let k = 0; k < 3; k++) { const a = list[r - 1]!, b = list[r]!, end = Math.sign(a[1]![1] - b[1]![1]); face([a[k]!, b[k]!, b[k + 1]!, a[k + 1]!], tone(r - 1, k), k === 1 ? [0, 1, end * .01] : [k - 1, 0, 0]); }
  };
  const body = [-.5, -.44, -.2, .22, .42, .5].map(u => { const w = half * along(d.plan, u), s = u * longM, top = along(d.deck, u); return [at(s, .27, -w * .94), at(s, top, -w * .97), at(s, top, w * .97), at(s, .27, w * .94)]; });
  rings(body, () => paint); face([...body[0]!], paint, [0, 0, -1]); face([...body.at(-1)!], paint, [0, 0, 1]);
  const cabin = [c.end, c.rearHeader, c.header, c.front].map(u => { const w = half * Math.min(.95, along(c.belt, u)), r = half * Math.min(along(c.belt, u), along(c.rail, u)), low = along(d.deck, u) - .04, top = Math.max(low + .06, along(c.roof, u) * highM); return [at(u * longM, low, -w), at(u * longM, top, -r), at(u * longM, top, r), at(u * longM, low, w)]; });
  rings(cabin, (ring, side) => ring === 1 && side === 1 ? paint : glass);
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    const r = highM > 1.7 ? .36 : .32, s = end * longM * .3, disc = (radius: number, off: number) => Array.from({ length: 8 }, (_, i) => at(s + Math.cos(i * Math.PI / 4) * radius, r + Math.sin(i * Math.PI / 4) * radius, side * off));
    face(disc(r, half * 1.005), dark, [side, 0, 0]); face(disc(r * .6, half * 1.01), [150, 152, 154, COPY_GLOSS], [side, 0, 0]);
    const e = end * (longM / 2 + .01), v = along(d.deck, end * .5) - .15; face([at(e, v, .42 * side * half), at(e, v + .12, .42 * side * half), at(e, v + .12, .8 * side * half), at(e, v, .8 * side * half)], end > 0 ? [215, 216, 210, COPY_GLOSS] : [110, 34, 30, COPY_GLOSS], [0, 0, end]);
  }
  shade(face, at, longM, half);
  return { positions: Float32Array.from(p), normals: Float32Array.from(n), tones: Uint8Array.from(t), indices: Uint32Array.from(ix) };
}
/** The dark ground under a car: without it a car seems to float. */
function shade(face: (corners: [number, number, number][], tone: readonly [number, number, number, number], out?: [number, number, number]) => void, at: (s: number, y: number, w: number) => [number, number, number], longM: number, half: number): void {
  const l = longM * .47, w = half * .93; face([at(-l, .035, -w * .8), at(-l * .96, .035, -w), at(l * .94, .035, -w), at(l, .035, -w * .7), at(l, .035, w * .7), at(l * .94, .035, w), at(-l * .96, .035, w), at(-l, .035, w * .8)], [48, 48, 50, COPY_MATT], [0, 1, 0]);
}
export function withShade(shape: Shape, kind: number): Shape {
  const { longM, wideM, cogM } = PARKED_KINDS[kind]!, p = [...shape.positions], n = [...shape.normals], t = [...shape.tones], ix = [...shape.indices];
  shade((corners, tone) => { const first = p.length / 3; for (const q of corners) { p.push(...q); n.push(0, 1, 0); t.push(...tone); } for (let k = 2; k < corners.length; k++) ix.push(first, first + k, first + k - 1); }, (s, y, w) => [w, y - cogM, s], longM, wideM / 2);
  return { positions: Float32Array.from(p), normals: Float32Array.from(n), tones: Uint8Array.from(t), indices: Uint32Array.from(ix) };
}

/** A car that was hit: a whole one, made when it is first needed. */
interface Struck { visual: ActorVisual; state: VehicleState; hits: number; flash: boolean | null }
interface ParkedTile {readonly cars:readonly ParkedCar[];readonly minX:number;readonly maxX:number;readonly minZ:number;readonly maxZ:number}

export class ParkedCars {
  readonly material: PBRMaterial;
  private readonly tiles = new Map<string, ParkedTile>();
  private readonly batches = new Map<string, Batch>();
  private readonly struck = new Map<string, Struck>();
  private seenM = 650;
  private level = 3;
  private stale = true;
  private readonly made = { x: NaN, y: 0, z: NaN };
  private struckKey = '';
  private wholeStruck = new Set<string>();
  /** Struck cars that were within the last gathered view, including distant hulls. */
  private readonly gatheredStruck = new Set<string>();
  private readonly hue = PARKED_PAINTS.map(hex => { const c = Color3.FromHexString(hex).toLinearSpace(); return [c.r, c.g, c.b] as const; });
  drawn = 0;
  constructor(private readonly scene: Scene, private readonly root: TransformNode) {
    const m = this.material = new PBRMaterial('parked-cars', scene); m.albedoColor = Color3.White(); m.metallic = 0; m.roughness = .5; new ParkedPlugin(m);
  }
  setDetail(level: number, seenM: number): void {
    if (level !== this.level) {
      for (const [key, batch] of this.batches) if (!key.startsWith('hull')) { batch.mesh.dispose(false, false); this.batches.delete(key); }
      // These are graphics objects, not the saved strike records. Rebuild
      // them at the selected level on the next update, preserving the damage.
      for (const {visual} of this.struck.values()) visual.dispose();
      this.struck.clear();
    }
    this.level = level; this.seenM = Math.max(LEAST_SEEN_M, seenM); this.stale = true;
  }
  add(id: string, parked: ArrayLike<number>, things: Float32Array, up?: ParkedCar['up']): () => void {
    const cars = parkedCars(id, parked, things, up); if (!cars.length) return () => undefined;
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const car of cars){minX=Math.min(minX,car.x);maxX=Math.max(maxX,car.x);minZ=Math.min(minZ,car.z);maxZ=Math.max(maxZ,car.z);}
    const tile={cars,minX,maxX,minZ,maxZ};
    this.tiles.set(id, tile); this.stale = true; return () => { if (this.tiles.get(id) === tile) { this.tiles.delete(id); this.stale = true; } };
  }
  /** A copy far away, so that the shaders are ready before the first car comes near. */
  rehearse(): Mesh {
    const batch = this.batch('hull-0', () => hullShape(0)); this.room(batch, 1); batch.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1e6, 0, 1]); batch.count = 1; this.send(batch); this.stale = true; return batch.mesh;
  }
  /** `eye` in the route's frame, `origin` of the drawn world; `nowS` of the drive, or of the replay that is shown. */
  update(eye: Readonly<{ x: number; y: number; z: number }>, nowS: number, reducedMotion: boolean): void {
    let key = '', moving = false; const places = new Map<string, CarPose>();
    const seen2=this.seenM**2;
    for (const [id, entry] of struckCars) {
      const pose = struckAt(entry, nowS); if (!pose) continue; places.set(id, pose); key += id + entry.hits;
      const visible=(pose.x-eye.x)**2+(pose.z-eye.z)**2<=seen2, gathered=this.gatheredStruck.has(id);
      // A remote crash or replay pose must not trigger an upload of every
      // parked car around this camera. A visibility change still needs one
      // rebuild, even if the replay jumped straight past the moving frames.
      if(visible!==gathered)this.stale=true;
      if(visible&&(Math.abs(pose.x-entry.pose.x)+Math.abs(pose.z-entry.pose.z)>.001||nowS-(entry.track.at(-1)?.timeS??-9)<.5))moving=true;
    }
    if (key !== this.struckKey) { this.struckKey = key; this.stale = true; }
    // Spend the limited damage-model budget on the closest cars, not on the
    // most recently inserted strikes anywhere in the drive.
    const nearby: { id:string; d2:number }[]=[];
    for(const [id,pose] of places){
      const d2=(pose.x-eye.x)**2+(pose.z-eye.z)**2;
      if(d2<STRUCK_DRAWN_M**2)nearby.push({id,d2});
    }
    nearby.sort((a,b)=>a.d2-b.d2);
    const whole=new Set(nearby.slice(0,MOST_STRUCK).map(({id})=>id));
    if(whole.size!==this.wholeStruck.size||[...whole].some(id=>!this.wholeStruck.has(id)))this.stale=true;
    this.wholeStruck=whole;
    if (this.stale || moving || Math.hypot(eye.x - this.made.x, eye.z - this.made.z) > REFRESH_M) this.gather(eye, places);
    if (places.size || this.struck.size) this.drawStruck(places, nowS, reducedMotion);
  }
  private gather(eye: Readonly<{ x: number; y: number; z: number }>, places: ReadonlyMap<string, CarPose>): void {
    this.stale = false; this.gatheredStruck.clear(); Object.assign(this.made, eye); for (const batch of this.batches.values()) batch.count = 0;
    const near: { car: ParkedCar; d: number }[] = [], far: ParkedCar[] = [], reach = NEAR_M[this.level]!, seen2 = this.seenM ** 2;
    const displaced=new Set(places.keys());
    const consider=(car:ParkedCar)=>{
      const pose = places.get(car.id), d2 = ((pose ?? car).x - eye.x) ** 2 + ((pose ?? car).z - eye.z) ** 2, large = HULL_OF[car.kind]! < 0;
      if (d2 > seen2) return;
      if (pose) this.gatheredStruck.add(car.id);
      if (pose && this.wholeStruck.has(car.id)) return;
      if (d2 < reach * reach || large) near.push({ car, d: large ? Math.sqrt(d2) - reach : Math.sqrt(d2) }); else far.push(car);
    };
    for(const tile of this.tiles.values()){
      // The static bay positions are bounded once at insertion. Struck
      // cars from a skipped tile remain in displaced and are considered
      // at their replay/current pose below.
      const dx=Math.max(0,tile.minX-eye.x,eye.x-tile.maxX),dz=Math.max(0,tile.minZ-eye.z,eye.z-tile.maxZ);
      if(dx*dx+dz*dz>seen2)continue;
      for(const car of tile.cars){displaced.delete(car.id);consider(car);}
    }
    // Struck cars belong to their current position, not the streamed tile in
    // which they originally stood. Preserve a distant hull as well as the full
    // damaged model when the original tile is absent.
    for(const id of displaced)consider(struckCars.get(id)!.car);
    near.sort((a, b) => a.d - b.d);
    near.forEach(({ car, d }, i) => { const large = HULL_OF[car.kind]! < 0; if (i >= MOST_NEAR[this.level]! && !large) far.push(car); else this.put(`${!large && i < MOST_WHOLE && d < WHOLE_M[this.level]! ? 'whole' : 'plain'}-${car.kind}`, car, places.get(car.id)); });
    for (const car of far) this.put(`hull-${HULL_OF[car.kind]}`, car, places.get(car.id));
    this.drawn = 0;
    for (const batch of this.batches.values()) { this.drawn += batch.count; this.send(batch); }
  }
  private batch(key: string, shape: () => Shape): Batch {
    let batch = this.batches.get(key); if (batch) return batch;
    const { positions, normals, tones, indices } = shape(), mesh = new Mesh('parked-' + key, this.scene), engine = this.scene.getEngine();
    mesh.setVerticesData(VertexBuffer.PositionKind, positions, false); mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
    mesh.setVerticesBuffer(new VertexBuffer(engine, tones, 'parkedTone', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true })); mesh.setIndices(indices, positions.length / 3);
    mesh.material = this.material; mesh.parent = this.root; mesh.isPickable = false; mesh.receiveShadows = true; mesh.alwaysSelectAsActiveMesh = true; mesh.setEnabled(false);
    this.batches.set(key, batch = { mesh, matrices: new Float32Array(0), paints: new Float32Array(0), room: 0, count: 0 }); return batch;
  }
  private room(batch: Batch, count: number): void {
    if (count <= batch.room) return; const room = Math.max(16, count, batch.room * 2), matrices = new Float32Array(room * 16), paints = new Float32Array(room * 4); matrices.set(batch.matrices); paints.set(batch.paints); Object.assign(batch, { room, matrices, paints });
    batch.mesh.thinInstanceSetBuffer('matrix', matrices, 16, false); batch.mesh.thinInstanceSetBuffer('parkedPaint', paints, 4, false);
  }
  private put(key: string, car: ParkedCar, pose?: CarPose): void {
    const kind = PARKED_KINDS[car.kind]!, batch = this.batch(key, () => key.startsWith('hull') ? hullShape(Number(key.slice(5))) : withShade(standingShape(this.scene, getVehicleDefinition(kind.def), this.level, kind.model, key.startsWith('whole')), car.kind));
    this.room(batch, batch.count + 1); const m = batch.matrices, o = batch.count * 16, ox = this.made.x, oy = this.made.y, oz = this.made.z;
    if (pose) {
      const { x, y, z, w } = pose.turn, middle = PARKED_KINDS[car.kind]!.highM / 2;
      m[o] = 1 - 2 * (y * y + z * z); m[o + 1] = 2 * (x * y + z * w); m[o + 2] = 2 * (x * z - y * w); m[o + 4] = 2 * (x * y - z * w); m[o + 5] = 1 - 2 * (x * x + z * z); m[o + 6] = 2 * (y * z + x * w); m[o + 8] = 2 * (x * z + y * w); m[o + 9] = 2 * (y * z - x * w); m[o + 10] = 1 - 2 * (x * x + y * y);
      const drop = kind.cogM - middle; m[o + 12] = pose.x - ox + m[o + 4]! * drop; m[o + 13] = pose.y - oy + m[o + 5]! * drop; m[o + 14] = pose.z - oz + m[o + 6]! * drop;
    } else {
      const s = Math.sin(car.heading), c = Math.cos(car.heading), ux = car.up?.x ?? 0, uy = car.up?.y ?? 1, uz = car.up?.z ?? 0, fy = -(s * ux + c * uz) / uy, n = Math.hypot(1, fy), fx = s / n, fw = fy / n, fz = c / n;
      m[o] = uy * fz - uz * fw; m[o + 1] = uz * fx - ux * fz; m[o + 2] = ux * fw - uy * fx; m[o + 4] = ux; m[o + 5] = uy; m[o + 6] = uz; m[o + 8] = fx; m[o + 9] = fw; m[o + 10] = fz;
      m[o + 12] = car.x - ox + ux * kind.cogM; m[o + 13] = car.y - oy + uy * kind.cogM; m[o + 14] = car.z - oz + uz * kind.cogM;
    }
    m[o + 3] = m[o + 7] = m[o + 11] = 0; m[o + 15] = 1;
    const [r, g, b] = this.hue[car.paint % this.hue.length]!, p = batch.count * 4, dust = (Math.abs(Math.sin(car.solid * 12.9898) * 43758.5453) % 1) ** 3 * .55; batch.paints[p] = r; batch.paints[p + 1] = g; batch.paints[p + 2] = b; batch.paints[p + 3] = dust; batch.count++;
  }
  private send(batch: Batch): void {
    const { mesh, count } = batch; if (!count) { if (mesh.isEnabled(false)) mesh.setEnabled(false); return; }
    mesh.position.set(this.made.x || 0, this.made.y || 0, this.made.z || 0); mesh.setEnabled(true); mesh.thinInstanceCount = count; mesh.thinInstanceBufferUpdated('matrix'); mesh.thinInstanceBufferUpdated('parkedPaint');
  }
  private drawStruck(places: ReadonlyMap<string, CarPose>, nowS: number, reducedMotion: boolean): void {
    const live = this.wholeStruck;
    for (const id of live) {
      const pose=places.get(id)!;
      const entry = struckCars.get(id)!, { car } = entry;
      let one = this.struck.get(id); const kind = PARKED_KINDS[car.kind]!;
      if (!one) {
        const def = getVehicleDefinition(kind.def), state = createVehicleState(def, { x: 0, y: 0, z: 0 }), visual = createActorVisual(this.scene, def, this.level, kind.model, id); state.cosmetics.paint = PARKED_PAINTS[car.paint % PARKED_PAINTS.length]!; visual.skin.crew(false);
        visual.root.parent = this.root; this.struck.set(id, one = { visual, state, hits: -1, flash: null });
      }
      const { root } = one.visual, { x, y, z, w } = pose.turn, turn = root.rotationQuaternion ??= new Quaternion(), drop = kind.cogM - entry.middleM; turn.set(x, y, z, w);
      root.position.set(pose.x + 2 * (x * y - z * w) * drop, pose.y + (1 - 2 * (x * x + z * z)) * drop, pose.z + 2 * (y * z + x * w) * drop);
      if (one.hits !== entry.hits) { one.hits = entry.hits; one.state.damage = entry.damage; one.visual.update(one.state, false, reducedMotion); }
      const since = nowS - (entry.track[0]?.timeS ?? nowS), flash = since < ALARM_S && since % .8 < .4; if (flash !== one.flash) { one.flash = flash; one.visual.setLights?.({ beam: 0, left: flash, right: flash }); }
    }
    for (const [id, { visual }] of this.struck) if (!live.has(id)) { visual.dispose(); this.struck.delete(id); this.stale = true; }
  }
  dispose(): void { for (const { visual } of this.struck.values()) visual.dispose(); this.struck.clear(); for (const { mesh } of this.batches.values()) mesh.dispose(false, false); this.batches.clear(); this.tiles.clear(); this.material.dispose(); }
}
