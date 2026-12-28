import {trials as pack} from '../trials/pack-6';
import { yielding, displaced, displacedPoint, type Displacement } from '../world/scene-impact';
const PLACE = { x: 0, y: 0, z: 0 };
/**
 * Draws the roadworks and crash scenes near the player (src/world/road-scenes.ts, src/world/road-scene-layout.ts).
 *
 * A scene is a few draw calls whatever stands in it: its machines, barriers, wrecks and signs are one mesh with one
 * palette material, printed and lit faces one more, cones and drums instances (a car sends them flying), and every lamp an
 * instance of one small disc, one glow and one pool of light on the road. It is modelled a few items a frame as the player
 * comes closer, so nothing waits for it, and removed once it is far behind.
 *
 * After dark the flashing and working lamps of the nearest vehicles light the scene's own cars, machines and cones (from
 * Medium up): two or three real lights that shine on nothing else, and a coloured patch on the road for each big lamp.
 * For the lighting work: `lamps()` lists every lamp near the player with its place in the drawn scene, colour, size and how
 * bright it is now.
 */
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Material } from '@babylonjs/core/Materials/material';
import { Constants } from '@babylonjs/core/Engines/constants';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Scene } from '@babylonjs/core/scene';
import { roadScenes, roadSpot, type RoadScene, type RoadScenePlan } from '../world/road-scenes';
import { itemPose, sceneLayout, solidHalfM, type Pose3, type SceneItem } from '../world/road-scene-layout';
import type { WorldRoute } from '../world/route';
import { createVehicleState, getVehicleDefinition } from '../vehicles';
import { ActorDetail } from './actor-detail';
import { createActorVisual, type ActorVisual } from './actor-visual';
import { drawModel } from './scene-models';
import { drawFaces, faceRect, FACE_COLUMNS } from './scene-sign-faces';
import type { SnowCover } from './snow-cover';
import { wearPixels } from './scene-wear';
import { PALETTE_COLUMNS, PALETTE_ROWS, Shapes, SWATCHES, SWATCH_NAMES, type Lamp, type LampPattern } from './scene-shapes';

/** Built within this far of its signs, removed beyond the second; small things and lamps are drawn within the third. */
const BUILD_M = 1500, DROP_M = 1900, SMALL_M = 750, STRETCH_M = 64, SHADOW_M = 75;
/** Time a frame may spend modelling a scene, ms. */
const BUILD_MS = 1.6;
const LOOSE = ['cone', 'drum'] as const;
type LooseKind = typeof LOOSE[number];
/** Paint on the road follows the road's own shape, vertex by vertex. */
const LAID = new Set(['fresh-asphalt', 'milled', 'skid']);
const FLAT = new Set([...LAID, 'spill']);
/** Stains the road shows through. */
const STAINS = new Set(['skid', 'spill']);

export interface SceneCar { x: number; y: number; z: number; heading: number; speedMps: number; halfLengthM: number; halfWidthM: number }
export interface SceneView {
  plan: RoadScenePlan | undefined; progressM: number;
  /** The renderer's floating origin and where the camera is in the drawn scene. */
  origin: { x: number; y: number; z: number }; camera: { x: number; y: number; z: number };
  timeS: number; dt: number;
  /** Height of the sun as a sine: lamps glow more as it gets dark. */
  sunHeight: number; reducedMotion: boolean; cars: readonly SceneCar[];
  /** What a portable signal shows (src/ai/lane-closures.ts). */
  signals?: (scene: RoadScene) => { ours: boolean; theirs: boolean };
}
export interface DrawnLamp { x: number; y: number; z: number; color: readonly [number, number, number]; radiusM: number; level: number; poolM: number }

/** How bright a lamp is at a time, 0 to 1. Flashes stay under three a second; with reduced motion nothing flashes. */
export function lampLevel(pattern: LampPattern, phase: number, timeS: number, night: number, reducedMotion: boolean, go: { ours: boolean; theirs: boolean } = { ours: true, theirs: false }): number {
  switch (pattern) {
    case 'steady': return 1;
    case 'work': return night > .25 ? night : 0;
    case 'signal-ours-go': return go.ours ? 1 : 0; case 'signal-ours-stop': return go.ours ? 0 : 1; case 'signal-theirs-go': return go.theirs ? 1 : 0; case 'signal-theirs-stop': return go.theirs ? 0 : 1;
    case 'flare': return reducedMotion ? .85 : .74 + .16 * Math.sin(timeS * 23 + phase * 40) + .1 * Math.sin(timeS * 41 + phase * 17);
    default: break;
  }
  if (reducedMotion) return pattern === 'police-b' ? .5 : .75;
  if (pattern === 'arrow') { const t = (timeS / 1.8) % 1; return t > .18 + phase * .55 && t < .92 ? 1 : .03; }
  if (pattern === 'hazard') return ((timeS / 1.1 + phase) % 1) < .5 ? 1 : .02;
  if (pattern === 'beacon') { const t = (timeS / .95 + phase) % 1; return Math.exp(-(((t - .5) / .13) ** 2)); }
  const t = (timeS / .8 + (pattern === 'police-b' ? .5 : 0)) % 1; return t < .36 ? 1 - .5 * Math.max(0, t - .22) / .14 : .02;
}

/** The two palette textures' pixels: colours as painted, and roughness and metalness in green and blue. */
export function palettePixels(cell = 4): { width: number; height: number; albedo: Uint8Array; surface: Uint8Array; glow: Uint8Array } {
  const width = PALETTE_COLUMNS * cell, height = PALETTE_ROWS * cell, albedo = new Uint8Array(width * height * 4).fill(255), surface = new Uint8Array(width * height * 4).fill(255), glow = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const name = SWATCH_NAMES[Math.floor(y / cell) * PALETTE_COLUMNS + Math.floor(x / cell)], s: { albedo: string; roughness: number; metal?: number; glow?: number } = name ? SWATCHES[name] : { albedo: '#ff00ff', roughness: 1 }, i = (y * width + x) * 4;
    for (let k = 0; k < 3; k++) { const value = parseInt(s.albedo.slice(1 + k * 2, 3 + k * 2), 16); albedo[i + k] = value; glow[i + k] = Math.round(value * (s.glow ?? 0)); }
    surface[i] = 0; surface[i + 1] = Math.round(s.roughness * 255); surface[i + 2] = Math.round((s.metal ?? 0) * 255);
  }
  return { width, height, albedo, surface, glow };
}

class Materials {
  readonly solid: PBRMaterial; readonly coarse: PBRMaterial; readonly flat: PBRMaterial; readonly faces: StandardMaterial; readonly boards: StandardMaterial; readonly core: StandardMaterial; readonly glow: StandardMaterial; readonly pool: StandardMaterial;
  private readonly textures: Texture[] = []; readonly faceTexture: DynamicTexture;
  constructor(readonly scene: Scene, readonly worn: boolean, snow?: SnowCover) {
    const facePx = worn ? 512 : 256;
    const p = palettePixels(), raw = (data: Uint8Array) => { const t = RawTexture.CreateRGBATexture(data, p.width, p.height, scene, false, false, Texture.NEAREST_SAMPLINGMODE); t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; this.textures.push(t); return t; }, albedo = raw(p.albedo), surface = raw(p.surface), glow = raw(p.glow);
    const palette = (name: string) => { const m = new PBRMaterial(name, scene); m.albedoTexture = albedo; m.metallicTexture = surface; m.useRoughnessFromMetallicTextureGreen = true; m.useRoughnessFromMetallicTextureAlpha = false; m.useMetallnessFromMetallicTextureBlue = true; m.metallic = 1; m.roughness = 1; m.emissiveTexture = glow; m.emissiveColor = new Color3(1, 1, 1); return m; };
    this.solid = palette('road-scene-solid'); this.coarse = worn ? palette('road-scene-coarse') : this.solid; this.flat = palette('road-scene-laid');
    if (worn) { const wear = (size: number, holes: boolean) => { const t = RawTexture.CreateRGBATexture(wearPixels(size, holes), size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE); t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE; t.coordinatesIndex = 1; t.anisotropicFilteringLevel = 4; this.textures.push(t); return t; }, plain = wear(256, false), pitted = wear(512, true); for (const [m, t, color, rough, bump] of [[this.solid, plain, .24, .45, .1], [this.coarse, pitted, .62, .35, .9], [this.flat, plain, .9, .4, .9]] as const) { const d = m.detailMap; d.texture = t; d.diffuseBlendLevel = color; d.roughnessBlendLevel = rough; d.bumpLevel = bump; d.isEnabled = true; } } this.flat.zOffset = -2; this.flat.zOffsetUnits = -4;
    for (const m of [this.solid, this.coarse]) m.maxSimultaneousLights = 7; // The sun, the sky, a searchlight, headlights and the scene's own.
    snow?.on('object', this.solid, ...(worn ? [this.coarse] : []));
    this.faceTexture = new DynamicTexture('road-scene-faces', { width: facePx * FACE_COLUMNS, height: facePx * FACE_COLUMNS }, scene, true); this.faceTexture.hasAlpha = true; this.faceTexture.anisotropicFilteringLevel = 8; this.textures.push(this.faceTexture);
    drawFaces(this.faceTexture.getContext() as unknown as CanvasRenderingContext2D, facePx); this.faceTexture.update(true);
    const faces = (name: string, light: number) => { const m = new StandardMaterial(name, scene); m.diffuseTexture = this.faceTexture; m.useAlphaFromDiffuseTexture = true; m.emissiveTexture = this.faceTexture; m.emissiveColor = new Color3(light, light, light); m.specularColor = new Color3(.05, .05, .05); m.transparencyMode = Material.MATERIAL_ALPHATEST; m.alphaCutOff = .5; return m; };
    this.faces = faces('road-scene-signs', .16); this.boards = faces('road-scene-boards', 1);
    const size = 64, dot = new Uint8Array(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const r = Math.min(1, Math.hypot(x + .5 - size / 2, y + .5 - size / 2) / (size / 2 - 1)), v = Math.max(0, (1 - r) ** 2.2); dot.set([255, 255, 255, Math.round(v * 255)], (y * size + x) * 4); }
    const soft = RawTexture.CreateRGBATexture(dot, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE); soft.hasAlpha = true; soft.wrapU = soft.wrapV = Texture.CLAMP_ADDRESSMODE; this.textures.push(soft);
    const light = (name: string, additive: boolean) => { const m = new StandardMaterial(name, scene); m.disableLighting = true; m.emissiveColor = new Color3(1, 1, 1); m.specularColor = Color3.Black(); m.backFaceCulling = false; if (additive) { m.opacityTexture = soft; m.alphaMode = Constants.ALPHA_ADD; m.disableDepthWrite = true; m.fogEnabled = false; } return m; };
    this.core = light('road-scene-lamp', false); { const bulb = new Uint8Array(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const r = Math.min(1, Math.hypot(x + .5 - size / 2, y + .5 - size / 2) / (size / 2)), v = Math.round(255 * (.3 + .7 * Math.max(0, 1 - r) ** 1.3)); bulb.set([v, v, v, 255], (y * size + x) * 4); } const lit = RawTexture.CreateRGBATexture(bulb, size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE); this.textures.push(lit); this.core.emissiveColor = Color3.Black(); this.core.emissiveTexture = lit; } this.glow = light('road-scene-glow', true); this.pool = light('road-scene-pool', true); this.pool.zOffset = -3; this.pool.zOffsetUnits = -6;
  }
  get all(): Material[] { return [this.solid, ...(this.worn ? [this.coarse] : []), this.flat, this.faces, this.boards, this.core, this.glow, this.pool]; }
  dispose(): void { for (const m of this.all) m.dispose(); for (const t of this.textures) t.dispose(); }
}

/** Geometry of many shapes put together in the scene's own frame. */
interface Pivot { item: SceneItem; x: number; y: number; z: number }
class Pile {
  private meshRef?: Mesh;
  // Retain the joined upload buffers. Each range keeps separate original
  // geometry for absolute transforms, even during a chain of impacts.
  private positions?: Float32Array;
  private normals?: Float32Array;
  private ranges: { pivot: Pivot; offset: number; positions: Float32Array; normals: Float32Array; last?: Displacement }[] = [];

  /** Keep batches intact. Only upload a changed batch, always from its
   * original vertices so repeated rotation cannot accumulate drift. */
  move(): void {
    const mesh=this.meshRef; if(!mesh)return;
    let points: Float32Array | undefined, normals: Float32Array | undefined;
    for(const r of this.ranges){
      const {item,x,y,z}=r.pivot,d=displaced.get(item);
      if(r.last===d)continue;
      r.last=d;
      points??=this.positions!;
      normals??=this.normals!;
      for(let i=0;i<r.positions.length;i+=3){
        const j=r.offset+i,n=r.normals;
        if(!d){for(let k=0;k<3;k++){points[j+k]=r.positions[i+k]!;normals[j+k]=n[i+k]!;}continue;}
        displacedPoint(d,r.positions[i]!-x,r.positions[i+1]!-y,r.positions[i+2]!-z,PLACE);
        points[j]=x+PLACE.x;points[j+1]=y+PLACE.y;points[j+2]=z+PLACE.z;
        for(let k=0;k<3;k++)normals[j+k]=d.turn[k*3]!*n[i]!+d.turn[k*3+1]!*n[i+1]!+d.turn[k*3+2]!*n[i+2]!;
      }
    }
    if(points&&normals){mesh.updateVerticesData('position',points,true);mesh.updateVerticesData('normal',normals);}
  }
  private readonly parts: { positions: Float32Array; normals: Float32Array; uvs: Float32Array; wear: Float32Array; colors: Float32Array; indices: Uint32Array }[] = []; private vertices = 0; private corners = 0;
  get empty(): boolean { return this.vertices === 0; }
  /** Adds the triangles and the vertices they use. */
  add(positions: ArrayLike<number>, normals: ArrayLike<number>, uvs: ArrayLike<number>, wear: ArrayLike<number>, colors: ArrayLike<number>, indices: ArrayLike<number>, pivot?: Pivot): void {
    if (!indices.length) return; const own = new Uint32Array(indices.length), place = new Int32Array(positions.length / 3).fill(-1), used: number[] = [];
    for (let i = 0; i < own.length; i++) { const from = indices[i]!; if (place[from]! < 0) { place[from] = used.length; used.push(from); } own[i] = place[from]! + this.vertices; }
    const pick = (from: ArrayLike<number>, size: number) => { const out = new Float32Array(used.length * size); used.forEach((v, i) => { for (let k = 0; k < size; k++) out[i * size + k] = from[v * size + k] ?? 0; }); return out; };
    this.parts.push({ positions: pick(positions, 3), normals: pick(normals, 3), uvs: pick(uvs, 2), wear: pick(wear, 2), colors: pick(colors, 4), indices: own }); if(pivot){const {positions,normals}=this.parts.at(-1)!;this.ranges.push({pivot,offset:3*this.vertices,positions,normals});}
    this.vertices += used.length; this.corners += own.length;
  }
  mesh(name: string, scene: Scene, material: Material, parent: TransformNode, worn = false): Mesh {
    const data = new VertexData(), join = (key: 'positions' | 'normals' | 'uvs' | 'wear' | 'colors', size: number) => { const out = new Float32Array(this.vertices * size); let at = 0; for (const p of this.parts) { out.set(p[key], at); at += p[key].length; } return out; }, indices = new Uint32Array(this.corners); let at = 0; for (const p of this.parts) { indices.set(p.indices, at); at += p.indices.length; }
    data.positions = this.positions = join('positions', 3); data.normals = this.normals = join('normals', 3); data.uvs = join('uvs', 2); if (worn) data.uvs2 = join('wear', 2); data.colors = join('colors', 4); data.indices = indices;
    this.parts.length = 0;
    const mesh = new Mesh(name, scene); data.applyToMesh(mesh,this.ranges.length>0);this.meshRef=mesh; mesh.hasVertexAlpha = false; mesh.material = material; mesh.parent = parent; mesh.receiveShadows = true; mesh.isPickable = false; return mesh;
  }
}
interface Loose { item:SceneItem; kind: LooseKind; stretch: number; index: number; radiusM: number; heightM: number; rest: Pose3; x: number; y: number; z: number; vx: number; vy: number; vz: number; axis: [number, number, number]; angle: number; spin: number; moving: boolean; moved: boolean }
interface Lit { item: SceneItem; lamp: Lamp; pose: Pose3; x: number; y: number; z: number; /** The vehicle or machine it is on, if its lamps light what is around it. */ source?: LightSource }
/** All the lamps of one vehicle or light tower as one light over it, in the scene's frame and in the drawn scene. */
interface LightSource { x: number; y: number; z: number; work: boolean; count: number; /** Candela. */ strength: number; color: [number, number, number]; awayM: number; at: [number, number, number] }
/** Real lights at each detail, how far away they are still worth it, and their strength over a vehicle and on a light tower. */
const LIGHTS = [0, 2, 3] as const, LIGHT_M = 170, FLASH_CD = 130, WORK_CD = 520;

/** Turns a point of an item into the scene's frame (route axes, from the scene's anchor). */
const place = (p: Pose3, ax: number, ay: number, az: number, v: readonly [number, number, number]): [number, number, number] => [p.x - ax + p.right[0] * v[0] + p.up[0] * v[1] + p.forward[0] * v[2], p.y - ay + p.right[1] * v[0] + p.up[1] * v[1] + p.forward[1] * v[2], p.z - az + p.right[2] * v[0] + p.up[2] * v[1] + p.forward[2] * v[2]];
const aim = (p: Pose3, v: readonly [number, number, number]): [number, number, number] => [p.right[0] * v[0] + p.up[0] * v[1] + p.forward[0] * v[2], p.right[1] * v[0] + p.up[1] * v[1] + p.forward[1] * v[2], p.right[2] * v[0] + p.up[2] * v[1] + p.forward[2] * v[2]];

/** The patrol car at a scene is the one that drives in the game, lettering and all. */
class ParkedPatrol {
  private rotation: Quaternion; private readonly foot: Vector3; private readonly standM: number;
  readonly visual: ActorVisual; private readonly detail: ActorDetail; private readonly at: Vector3; private beam = -1;
  constructor(private item: SceneItem, scene: Scene, parent: TransformNode, pose: Pose3, anchor: { x: number; y: number; z: number }, level: number) {
    const def = getVehicleDefinition('police-sedan'), up = this.standM = def.cogHeightM; this.foot = new Vector3(pose.x - anchor.x, pose.y - anchor.y, pose.z - anchor.z); this.visual = createActorVisual(scene, def, [1, 3, 5][level]!); const { root, meshes, skin } = this.visual; root.parent = parent;
    this.at = new Vector3(pose.x - anchor.x + pose.up[0] * up, pose.y - anchor.y + pose.up[1] * up, pose.z - anchor.z + pose.up[2] * up); root.position.copyFrom(this.at);
    this.rotation = root.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(new Vector3(...pose.right), new Vector3(...pose.up), new Vector3(...pose.forward)); this.visual.update(createVehicleState(def, { x: 0, y: 0, z: 0 }));
    this.detail = new ActorDetail(meshes, null, skin, level === 1 ? .5 : 1);
  }
  /** `lamps`: whether the blue and the red ones are lit now, as the glows round them. */
  update(camera: Vector3, night: number, lamps: { blue: boolean; red: boolean }, shadow: ShadowCasters | null): void {
    const d=displaced.get(this.item),root=this.visual.root;
    root.position.copyFrom(this.at);root.rotationQuaternion=this.rotation;root.scaling.y=1;
    if(d){displacedPoint(d,0,this.standM,0,PLACE);root.position.copyFrom(this.foot).addInPlaceFromFloats(PLACE.x,PLACE.y,PLACE.z);root.rotationQuaternion=Quaternion.FromRotationMatrix(Matrix.FromValues(d.turn[0]!,d.turn[3]!,d.turn[6]!,0,d.turn[1]!,d.turn[4]!,d.turn[7]!,0,d.turn[2]!,d.turn[5]!,d.turn[8]!,0,0,0,0,1)).multiply(this.rotation);root.scaling.y=1-d.crush;}
    const away = Vector3.Distance(camera, this.at), beam = night > .1 ? 1 : 0; this.visual.setEmergency?.(lamps.blue || lamps.red, lamps.blue ? .1 : .3, lamps.blue && lamps.red);
    if (beam !== this.beam) { this.beam = beam; this.visual.setLights?.({ beam, left: false, right: false }); } this.detail.update(away, away, shadow);
  }
  resetShadows(): void { this.detail.resetShadows(); }
  dispose(shadow: ShadowCasters | null | undefined): void { this.detail.stopCasting(shadow ?? null); this.visual.dispose(); }
}
class SceneVisual {
  readonly root: TransformNode; readonly meshes: Mesh[] = []; readonly casters: { mesh: Mesh; x: number; z: number }[] = []; ready = false; triangles = 0;
  readonly lit: Lit[] = [];
  private readonly loose: Loose[] = []; private readonly looseMeshes = new Map<string, { mesh: Mesh; matrices: Float32Array }>();
  private core: Mesh | null = null; private glow: Mesh | null = null; private pool: Mesh | null = null; private pools: Lit[] = [];
  private coreMatrices = new Float32Array(0); private coreColors = new Float32Array(0); private glowMatrices = new Float32Array(0); private glowColors = new Float32Array(0); private poolColors = new Float32Array(0); private poolMatrices = new Float32Array(0);
  readonly patrols: ParkedPatrol[] = [];
  private readonly solids = new Map<string, Pile>(); private readonly laid = new Pile(); private readonly stains = new Pile(); private readonly printed = new Pile(); private readonly boards = new Pile();
  readonly sources: LightSource[] = [];
  private readonly items: readonly SceneItem[]; private next = 0;
  readonly anchor: { x: number; y: number; z: number };
  constructor(readonly scene: RoadScene, private readonly route: WorldRoute, private readonly materials: Materials, private readonly detail: number) {
    const p = roadSpot(route, scene.closedFromM, scene.lineM); this.anchor = { x: p.x, y: p.y, z: p.z }; this.root = new TransformNode(`road-scene-${scene.id}`, materials.scene); this.root.setEnabled(false);
    this.items = sceneLayout(route, scene).items;
  }
  /** Models items until the time is up; true once the scene is drawn. */
  build(untilMs: number): boolean {
    while (this.next < this.items.length) { this.addItem(this.items[this.next++]!); if (performance.now() >= untilMs) return false; }
    if (!this.ready) this.finish(); return true;
  }
  /** The scene is drawn in stretches along the road: what is out of sight costs nothing, and only what is near casts a shadow. The signs on the way to it (-1) are one piece without shadows. */
  private stretch(item: SceneItem): number { const { taperFromM: from, endM: to } = this.scene; return item.s < from - 60 || item.s > to + 20 ? -1 : this.detail > 0 ? Math.floor((item.s - from + 60) / STRETCH_M) : 0; }
  private pile(kind: 'solid' | 'coarse', stretch: number): Pile { const key = `${kind}-${stretch}`; let pile = this.solids.get(key); if (!pile) this.solids.set(key, pile = new Pile()); return pile; }
  private addItem(item: SceneItem): void {
    const kind = item.model.kind, pose = itemPose(this.route, item), { x: ax, y: ay, z: az } = this.anchor;
    if (kind === 'debris' && this.detail === 0) return;
    if (kind === 'cone' || kind === 'drum') { this.loose.push({ item,kind, stretch: this.stretch(item), index: 0, radiusM: kind === 'cone' ? .2 : .32, heightM: kind === 'cone' ? .7 : 1, rest: pose, x: pose.x - ax, y: pose.y - ay, z: pose.z - az, vx: 0, vy: 0, vz: 0, axis: [1, 0, 0], angle: 0, spin: 0, moving: false, moved: false }); return; }
    const pivot=solidHalfM(item.model)||yielding[kind]?{item,x:pose.x-ax,y:pose.y-ay,z:pose.z-az}:undefined;
    if (kind === 'police') this.patrols.push(new ParkedPatrol(item,this.materials.scene, this.root, pose, this.anchor, this.detail));
    const s = new Shapes(this.detail); s.shift = [item.seed % 17 * .37, item.seed % 11 * .53]; drawModel(s, item.model, item.seed);
    const n = s.positions.length / 3, positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), laid = LAID.has(kind);
    for (let i = 0; i < n; i++) {
      const v = [s.positions[i * 3]!, s.positions[i * 3 + 1]!, s.positions[i * 3 + 2]!] as const, m = [s.normals[i * 3]!, s.normals[i * 3 + 1]!, s.normals[i * 3 + 2]!] as const;
      // Laid on the road: along the road and across it, not along a straight line.
      const at = laid ? itemPose(this.route, { s: item.s + v[2] * Math.cos(item.turnRad), lateralM: item.lateralM + v[0] + v[2] * Math.sin(item.turnRad), turnRad: 0 }) : pose, q = laid ? place(at, ax, ay, az, [0, v[1], 0]) : place(pose, ax, ay, az, v);
      positions.set(q, i * 3); normals.set(aim(at, m), i * 3);
    }
    if (FLAT.has(kind)) (STAINS.has(kind) ? this.stains : this.laid).add(positions, normals, s.uvs, s.wear, s.colors, s.indices); else { const at = this.stretch(item); this.pile('solid', at).add(positions, normals, s.uvs, s.wear, s.colors, this.materials.worn ? s.indices : [...s.indices, ...s.coarse],pivot); if (this.materials.worn) this.pile('coarse', at).add(positions, normals, s.uvs, s.wear, s.colors, s.coarse,pivot); } this.triangles += s.triangles;
    for (const lamp of s.lamps) { const q = place(pose, ax, ay, az, lamp.at); const lit: Lit = { item, lamp, pose, x: q[0], y: q[1], z: q[2] }; this.lit.push(lit); if (lamp.poolM && this.detail > 0) this.pools.push(lit); }
    for (const panel of s.panels) {
      const r = faceRect(panel.face), out = aim(pose, panel.out), corners = panel.corners.map(c => place(pose, ax, ay, az, c)).flat(), pile = panel.face.startsWith('board:') ? this.boards : this.printed;
      pile.add(corners, [...out, ...out, ...out, ...out], [r.u0, r.v0, r.u1, r.v0, r.u1, r.v1, r.u0, r.v1], [], new Array(16).fill(1), [0, 1, 2, 0, 2, 3],pivot); this.triangles += 2;
    }
  }
  private finish(): void {
    const m = this.materials, scene = m.scene, name = `road-scene-${this.scene.id}`;
    for (const [key, pile] of this.solids) if (!pile.empty) this.cast(pile.mesh(`${name}-${key}`, scene, key.startsWith('coarse') ? m.coarse : m.solid, this.root, m.worn));
    if (!this.laid.empty) this.meshes.push(this.laid.mesh(`${name}-laid`, scene, m.flat, this.root, m.worn));
    if (!this.stains.empty) { const mesh = this.stains.mesh(`${name}-stains`, scene, m.flat, this.root, m.worn); mesh.hasVertexAlpha = true; this.meshes.push(mesh); }
    if (!this.printed.empty) this.meshes.push(this.printed.mesh(`${name}-signs`, scene, m.faces, this.root));
    if (!this.boards.empty) this.meshes.push(this.boards.mesh(`${name}-boards`, scene, m.boards, this.root));
    for (const kind of LOOSE) for (const stretch of new Set(this.loose.filter(l => l.kind === kind).map(l => l.stretch))) {
      const own = this.loose.filter(l => l.kind === kind && l.stretch === stretch), s = new Shapes(this.detail), key = `${kind}s-${stretch}`; drawModel(s, { kind }, 1);
      const mesh = shapeMesh(`${name}-${key}`, s, scene, m.solid, this.root, m.worn), matrices = new Float32Array(own.length * 16); own.forEach((l, i) => { l.index = i; this.write(l, matrices); }); mesh.thinInstanceSetBuffer('matrix', matrices, 16, false); mesh.thinInstanceRefreshBoundingInfo(true); this.looseMeshes.set(key, { mesh, matrices }); this.cast(mesh); this.triangles += s.triangles * own.length;
    }
    if (this.detail > 0) for (const pose of new Set(this.pools.map(l => l.pose))) {
      const own = this.lit.filter(l => l.pose === pose && !l.lamp.pattern.startsWith('signal')); if (!own.length) continue;
      const mean = (key: 'x' | 'y' | 'z') => own.reduce((sum, l) => sum + l[key], 0) / own.length, work = own[0]!.lamp.pattern === 'work', source: LightSource = { x: mean('x'), y: mean('y') + (work ? -.4 : 1), z: mean('z'), work, count: own.length, strength: work ? WORK_CD : FLASH_CD * Math.min(1, Math.max(...own.map(l => l.lamp.poolM ?? 0)) / 8) ** 2.5, color: [0, 0, 0], awayM: Infinity, at: [0, 0, 0] };
      this.sources.push(source); for (const l of own) l.source = source;
    }
    const count = this.lit.length; if (count) {
      const disc = quadMesh(`${name}-lamps`, scene, m.core, this.root, 10), halo = quadMesh(`${name}-glows`, scene, m.glow, this.root), matrices = new Float32Array(count * 16);
      this.lit.forEach(({ lamp, x, y, z }, i) => matrices.set([lamp.radiusM, 0, 0, 0, 0, lamp.radiusM, 0, 0, 0, 0, lamp.radiusM, 0, x, y, z, 1], i * 16)); this.coreColors = new Float32Array(count * 4); this.glowMatrices = matrices.slice(); this.glowColors = new Float32Array(count * 4); this.coreMatrices = matrices;
      disc.thinInstanceSetBuffer('matrix', matrices, 16, false); disc.thinInstanceSetBuffer('color', this.coreColors, 4, false); disc.thinInstanceRefreshBoundingInfo(true); halo.thinInstanceSetBuffer('matrix', this.glowMatrices, 16, false); halo.thinInstanceSetBuffer('color', this.glowColors, 4, false); halo.thinInstanceRefreshBoundingInfo(true);
      this.core = disc; this.glow = halo; this.meshes.push(disc, halo);
    }
    if (this.pools.length) {
      const mesh = quadMesh(`${name}-pools`, scene, m.pool, this.root), matrices = this.poolMatrices = new Float32Array(this.pools.length * 16); this.poolColors = new Float32Array(this.pools.length * 4);
      this.pools.forEach(({ lamp, pose, x, y, z }, i) => { const r = lamp.poolM!, drop = lamp.at[1] - .035, u = pose.up; matrices.set([pose.right[0] * r, pose.right[1] * r, pose.right[2] * r, 0, pose.forward[0] * r, pose.forward[1] * r, pose.forward[2] * r, 0, u[0], u[1], u[2], 0, x - u[0] * drop, y - u[1] * drop, z - u[2] * drop, 1], i * 16); });
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, true); mesh.thinInstanceSetBuffer('color', this.poolColors, 4, false); mesh.thinInstanceRefreshBoundingInfo(true); this.pool = mesh; this.meshes.push(mesh);
    }
    this.ready = true;
  }
  private cast(mesh: Mesh): void { if (mesh.name.endsWith('--1')) { this.meshes.push(mesh); return; } const c = mesh.getBoundingInfo().boundingSphere.center; this.meshes.push(mesh); this.casters.push({ mesh, x: c.x, z: c.z }); }
  private write(l: Loose, matrices: Float32Array): void {
    const { rest, axis: [a, b, c], angle } = l, cos = Math.cos(angle), sin = Math.sin(angle), rot = (v: readonly number[]): [number, number, number] => { const d = (a * v[0]! + b * v[1]! + c * v[2]!) * (1 - cos); return [v[0]! * cos + (b * v[2]! - c * v[1]!) * sin + a * d, v[1]! * cos + (c * v[0]! - a * v[2]!) * sin + b * d, v[2]! * cos + (a * v[1]! - b * v[0]!) * sin + c * d]; };
    // It turns about its middle.
    const r = rot(rest.right), u = rot(rest.up), f = rot(rest.forward), h = l.heightM * .4; matrices.set([r[0], r[1], r[2], 0, u[0], u[1], u[2], 0, f[0], f[1], f[2], 0, l.x + rest.up[0] * h - u[0] * h, l.y + rest.up[1] * h - u[1] * h, l.z + rest.up[2] * h - u[2] * h, 1], l.index * 16);
  }
  /** A cone or drum that has a body of its own (app/scene-body.ts) is drawn as that lies. */
  private place(l: Loose, d: Displacement, matrices: Float32Array): void {
    const { rest } = l, x = rest.x - this.anchor.x, y = rest.y - this.anchor.y, z = rest.z - this.anchor.z, m = d.turn, o = l.index * 16;
    [rest.right, rest.up, rest.forward].forEach((a, i) => { for (let k = 0; k < 3; k++) matrices[o + i * 4 + k] = m[k * 3]! * a[0] + m[k * 3 + 1]! * a[1] + m[k * 3 + 2]! * a[2]; matrices[o + i * 4 + 3] = 0; });
    displacedPoint(d, 0, 0, 0, PLACE); l.x = x + PLACE.x; l.y = y + PLACE.y; l.z = z + PLACE.z; matrices[o + 12] = l.x; matrices[o + 13] = l.y; matrices[o + 14] = l.z; matrices[o + 15] = 1;
  }
  /** Cones and drums that a car runs into tumble away and stay where they stop. Only for the eye: they never slow a car. */
  private knock(cars: readonly SceneCar[], dt: number): void {
    if (!this.loose.length || dt <= 0) return; const touched = new Set<string>(), { x: ax, z: az } = this.anchor;
    for (const car of cars) {
      if (Math.abs(car.speedMps) < 1) continue; const cx = car.x - ax, cz = car.z - az, fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      for (const l of this.loose) {
        if(displaced.has(l.item))continue;
        const dx = l.x - cx, dz = l.z - cz; if (Math.abs(dx) + Math.abs(dz) > 8) continue; const along = dx * fx + dz * fz, across = dx * fz - dz * fx, step = Math.abs(car.speedMps) * dt;
        if (Math.abs(across) > car.halfWidthM + l.radiusM || along > car.halfLengthM + l.radiusM || along < -car.halfLengthM - l.radiusM - step) continue;
        const v = car.speedMps, side = Math.sign(across) || 1, push = Math.min(1, Math.abs(across) / car.halfWidthM); if (l.moving && Math.hypot(l.vx, l.vz) > Math.abs(v) * .8) continue;
        l.vx = fx * v * .85 + fz * side * (1.5 + push * Math.abs(v) * .16); l.vz = fz * v * .85 - fx * side * (1.5 + push * Math.abs(v) * .16); l.vy = 1.2 + Math.min(6, Math.abs(v) * .11); l.axis = [fz, 0, -fx]; l.spin = Math.min(22, 4 + Math.abs(v) * .5) * Math.sign(v); l.moving = l.moved = true;
      }
    }
    for (const l of this.loose) {
      const d=displaced.get(l.item);
      if(d){
        l.moved=true;l.moving=false;
        this.place(l,d,this.looseMeshes.get(`${l.kind}s-${l.stretch}`)!.matrices);
        touched.add(`${l.kind}s-${l.stretch}`);continue;
      }
      if (!l.moving) continue; touched.add(`${l.kind}s-${l.stretch}`); const t = Math.min(dt, .05), floor = l.rest.y - this.anchor.y + this.fall(l), lying = Math.abs(Math.sin(l.angle)) * l.radiusM * .55;
      l.vy -= 9.81 * t; l.x += l.vx * t; l.y += l.vy * t; l.z += l.vz * t; l.angle += l.spin * t;
      if (l.y < floor - l.heightM * .2 * Math.abs(Math.sin(l.angle)) + lying && l.vy < 0) { l.y = floor - l.heightM * .2 * Math.abs(Math.sin(l.angle)) + lying; l.vy = l.vy < -1 ? -l.vy * .32 : 0; const keep = Math.exp(-3.2 * t - .1); l.vx *= keep; l.vz *= keep; l.spin *= keep; }
      if (Math.hypot(l.vx, l.vz) < .25 && Math.abs(l.vy) < .3) { const lie = Math.round(l.angle / Math.PI - .5) + .5; l.angle = lie * Math.PI; l.y = floor - l.heightM * .4 + l.radiusM * .8; l.moving = false; }
      this.write(l, this.looseMeshes.get(`${l.kind}s-${l.stretch}`)!.matrices);
    }
    for (const kind of touched) this.looseMeshes.get(kind)!.mesh.thinInstanceBufferUpdated('matrix');
  }
  /** Height of the road under a moved cone over its first place, from the slope there. */
  private fall(l: Loose): number { const u = l.rest.up, dx = l.x - (l.rest.x - this.anchor.x), dz = l.z - (l.rest.z - this.anchor.z); return -(u[0] * dx + u[2] * dz) / u[1]; }
  standUp(): void { for (const l of this.loose) if (l.moved) { Object.assign(l, { x: l.rest.x - this.anchor.x, y: l.rest.y - this.anchor.y, z: l.rest.z - this.anchor.z, angle: 0, moving: false, moved: false }); const own = this.looseMeshes.get(`${l.kind}s-${l.stretch}`); if (own) { this.write(l, own.matrices); own.mesh.thinInstanceBufferUpdated('matrix'); } } }

  update(view: SceneView, night: number, drawn: DrawnLamp[]): void {
    for(const pile of this.solids.values())pile.move();this.printed.move();this.boards.move();
    const { origin, camera } = view, px = this.anchor.x - origin.x, py = this.anchor.y - origin.y, pz = this.anchor.z - origin.z; this.root.setEnabled(true); this.root.position.set(px, py, pz);
    const cx = camera.x - px, cy = camera.y - py, cz = camera.z - pz, small = this.detail > 0 ? SMALL_M : SMALL_M * .4, near = view.progressM > this.scene.taperFromM - small && view.progressM < this.scene.endM + small;
    for (const { mesh } of this.looseMeshes.values()) mesh.setEnabled(near); if (near) this.knock(view.cars, view.dt);
    if (!this.core || !this.glow) return;
    const go = view.signals?.(this.scene) ?? { ours: true, theirs: false }, day = 1 - night;
    for (const s of this.sources) { s.color = [0, 0, 0]; s.at = [s.x + px, s.y + py, s.z + pz]; s.awayM = Math.hypot(cx - s.x, cz - s.z); }
    this.lit.forEach((lit, i) => {
      const d=displaced.get(lit.item);
      const ox=lit.pose.x-this.anchor.x,oy=lit.pose.y-this.anchor.y,oz=lit.pose.z-this.anchor.z;
      if(d)displacedPoint(d,lit.x-ox,lit.y-oy,lit.z-oz,PLACE);
      const x=d?ox+PLACE.x:lit.x,y=d?oy+PLACE.y:lit.y,z=d?oz+PLACE.z:lit.z;
      if(lit.source&&d)lit.source.at=[x+px,y+py,z+pz];
      const {lamp}=lit,level = lampLevel(lamp.pattern, lamp.phase, view.timeS, night, view.reducedMotion, go), dx = cx - x, dy = cy - y, dz = cz - z, away = Math.hypot(dx, dy, dz) || 1;
      if (lit.source) for (let k = 0; k < 3; k++) lit.source.color[k as 0 | 1 | 2] += lamp.color[k as 0 | 1 | 2] * level / lit.source.count;
      const c = lamp.color, hot = level * (lamp.pattern === 'work' ? 3.4 : 2.6), dim = .16 * day; for (let k = 0; k < 3; k++) this.coreColors[i * 4 + k] = c[k]! * (hot + dim); this.coreColors[i * 4 + 3] = 1;
      // Faces the camera: right and up across the line of sight. The glow grows a little with distance, as a lamp's does to the eye.
      const nx = dx / away, ny = dy / away, nz = dz / away, h = Math.hypot(nx, nz) || 1, rx = nz / h, rz = -nx / h, ux = -nx * ny / h, uy = h, uz = -nz * ny / h, size = lamp.radiusM * (3.2 + night * 3.8) * Math.sqrt(1 + away / 45), lift = Math.min(.3, away * .1), M = this.glowMatrices, C = this.coreMatrices, r = lamp.radiusM * (.55 + .3 * night) * (1 + away / 300), near2 = Math.min(.05, away * .1), o = i * 16;
      M[o] = rx * size; M[o + 1] = 0; M[o + 2] = rz * size; M[o + 4] = ux * size; M[o + 5] = uy * size; M[o + 6] = uz * size; M[o + 8] = nx; M[o + 9] = ny; M[o + 10] = nz; M[o + 12] = x + nx * lift; M[o + 13] = y + ny * lift; M[o + 14] = z + nz * lift;
      C[o] = rx * r; C[o + 1] = 0; C[o + 2] = rz * r; C[o + 4] = ux * r; C[o + 5] = uy * r; C[o + 6] = uz * r; C[o + 8] = nx; C[o + 9] = ny; C[o + 10] = nz; C[o + 12] = x + nx * near2; C[o + 13] = y + ny * near2; C[o + 14] = z + nz * near2;
      const g = level * (.22 + night * .6); this.glowColors[i * 4] = c[0]; this.glowColors[i * 4 + 1] = c[1]; this.glowColors[i * 4 + 2] = c[2]; this.glowColors[i * 4 + 3] = g;
      if (level > .02) drawn.push({ x: x + px, y: y + py, z: z + pz, color: c, radiusM: lamp.radiusM, level, poolM: lamp.poolM ?? 0 });
    });
    this.core.thinInstanceBufferUpdated('matrix'); this.core.thinInstanceBufferUpdated('color'); this.glow.thinInstanceBufferUpdated('matrix'); this.glow.thinInstanceBufferUpdated('color');
    if (this.pool) { this.pool.setEnabled(night > .05); if (night > .05) { this.pools.forEach(({ lamp }, i) => { const level = lampLevel(lamp.pattern, lamp.phase, view.timeS, night, view.reducedMotion, go); this.poolColors.set([lamp.color[0], lamp.color[1], lamp.color[2], level * night * (lamp.pattern === 'work' ? .55 : .34)], i * 4); }); this.pool.thinInstanceBufferUpdated('color'); } }
  }
  /** What a lamp shines on: the vehicles, machines, barriers, cones and drums. */
  get lightable(): Mesh[] { return [...this.casters.map(c => c.mesh), ...this.patrols.flatMap(p => p.visual.meshes)]; }
  private readonly eye = new Vector3();
  updatePatrols(view: SceneView, night: number, shadow: ShadowCasters | null): void {
    const { x, y, z } = this.root.position, on = (pattern: LampPattern) => lampLevel(pattern, 0, view.timeS, night, view.reducedMotion, { ours: true, theirs: false }) > .3; this.eye.set(view.camera.x - x, view.camera.y - y, view.camera.z - z);
    for (const patrol of this.patrols) patrol.update(this.eye, night, { blue: on('police-a'), red: on('police-b') }, shadow);
  }
  dispose(shadow?: ShadowCasters | null): void { for (const p of this.patrols) p.dispose(shadow); for (const m of this.meshes) m.dispose(); this.root.dispose(); }
}
function shapeMesh(name: string, s: Shapes, scene: Scene, material: Material, parent: TransformNode | null, worn = false): Mesh {
  const data = new VertexData(); data.positions = s.positions; data.normals = s.normals; data.uvs = s.uvs; if (worn) data.uvs2 = s.wear; data.colors = s.colors; data.indices = [...s.indices, ...s.coarse]; const mesh = new Mesh(name, scene); data.applyToMesh(mesh); mesh.hasVertexAlpha = false; mesh.material = material; if (parent) mesh.parent = parent; mesh.receiveShadows = true; mesh.isPickable = false; return mesh;
}
/** A unit square across x and y (or a disc of that many sides). */
function quadMesh(name: string, scene: Scene, material: Material, parent: TransformNode | null, sides = 4): Mesh {
  const data = new VertexData(), positions: number[] = [], uvs: number[] = [], normals: number[] = [], indices: number[] = [], turn = sides === 4 ? Math.PI / 4 : 0, r = sides === 4 ? Math.SQRT2 : 1;
  for (let i = 0; i < sides; i++) { const a = i / sides * Math.PI * 2 + turn, x = Math.cos(a) * r, y = Math.sin(a) * r; positions.push(x, y, 0); normals.push(0, 0, 1); uvs.push(x / 2 + .5, y / 2 + .5); if (i > 1) indices.push(0, i - 1, i); }
  data.positions = positions; data.normals = normals; data.uvs = uvs; data.indices = indices; const mesh = new Mesh(name, scene); data.applyToMesh(mesh); mesh.material = material; if (parent) mesh.parent = parent; mesh.isPickable = false; return mesh;
}

interface ShadowCasters { addShadowCaster(mesh: Mesh, includeDescendants?: boolean): unknown; removeShadowCaster(mesh: Mesh, includeDescendants?: boolean): unknown }
export class RoadScenesVisual {
  private standby: Materials|null=null;
  private readonly shown = new Map<string, SceneVisual>(); private materials: Materials | null = null; private planKey = ''; private level = 1; private lit: DrawnLamp[] = []; private readonly casting = new Set<Mesh>();
  constructor(private readonly scene: Scene, private readonly route: WorldRoute, private readonly snow?: SnowCover) {}
  /** Shapes for the picture quality: 0 on Minimum and Low, 1 on Medium and High, 2 above. A change rebuilds what is near. */
  setDetail(detail: 0 | 1 | 2): void { if (detail === this.level) return; const plain = this.level === 0; this.level = detail; this.clearObservers(); this.clear(); this.noLights(); if (plain !== (detail === 0)) {
    if(pack.prepare==='b'){
      const old=this.materials;this.materials=this.standby;this.standby=old
    }else {this.materials?.dispose();this.materials=null}
  } }
  private get kit(): Materials { return this.materials ??= new Materials(this.scene, this.level > 0, this.snow); }
  // Use the existing prewarmed solid palette and vertex layout. All the
  // equipment and clothing share one draw, independent of the car rig.
  private readonly observers = new Map<string, Mesh>();
  speedObserver(id:string, parent:TransformNode, seconds:number, carId:string):void {
    let mesh=this.observers.get(id);
    if(!seconds){if(mesh){mesh.dispose();this.observers.delete(id);}return;}
    if(!mesh||mesh.isDisposed()){
      const s=new Shapes(1);
      for(const side of [-1,1]){
        const x=side*.12;
        s.use('paint1').beam([x,.92,0],[x*1.25,.12,side*.08],.155,.16);
        s.use('rubber').box(.17,.16,.29,x*1.25,.08,side*.08-.045);
        s.use('policeBlue').beam([x*1.85,1.4,0],[x*2.1,1.16,-.19],.135,.14)
          .beam([x*2.1,1.16,-.19],[x*.55,1.42,-.37],.12,.12);
        s.use('rubber').box(.11,.13,.14,x*.55,1.43,-.38);
      }
      s.use('policeBlue').box(.44,.59,.26,0,1.16,0,.055);
      s.use('orange').box(.46,.45,.28,0,1.2,0,.05);
      s.use('sheetingWhite').box(.47,.065,.29,0,1.16,0);
      s.use('rubber').box(.45,.08,.29,0,.93,0);
      s.use('paint1').cylinder('y',.29,.115,0,1.59,-.025).box(.21,.09,.1,0,1.63,-.12);
      s.use('policeBlue').cylinder('y',.10,.14,0,1.75,-.025).box(.23,.026,.18,0,1.705,-.14);
      s.use('blackPlastic').box(.14,.14,.29,0,1.54,-.4).cylinder('z',.09,.056,0,1.54,-.57);
      s.use('glass').cylinder('z',.012,.044,0,1.54,-.62);
      mesh=shapeMesh('speed-observer',s,this.scene,this.kit.solid,parent,this.kit.worn);
      this.observers.set(id,mesh);
    }
    const def=getVehicleDefinition(carId),t=Math.min(1,seconds/1.8);
    mesh.parent=parent;
    mesh.position.set((def.widthM/2+.4)*Math.min(1,t*4),-def.cogHeightM-.5*(1-Math.min(1,t*4)),.4-t*1.25);
    mesh.rotation.y=.45+1.1*(1-t);
  }
  private clearObservers(){for(const mesh of this.observers.values())mesh.dispose();this.observers.clear();}
  /** Lamps near the player that are lit now, in the drawn scene's coordinates. */
  lamps(): readonly DrawnLamp[] { return this.lit; }
  get stats() { return [...this.shown.values()].map(v => ({ id: v.scene.id, ready: v.ready, triangles: v.triangles, meshes: v.meshes.length })); }
  update(view: SceneView, shadow: ShadowCasters | null, buildNow = false): void {
    for(const [id,mesh] of this.observers)if(mesh.isDisposed())this.observers.delete(id);
    const key = view.plan ? `${view.plan.seed}:${view.plan.fromM}` : ''; if (key !== this.planKey) { this.clear(shadow); this.planKey = key; }
    this.lit = []; if (!view.plan) return;
    const scenes = roadScenes(this.route, view.plan), at = view.progressM, night = Math.max(0, Math.min(1, (.12 - view.sunHeight) / .2));
    for (const [id, visual] of this.shown) if (at < visual.scene.signsFromM - DROP_M || at > visual.scene.endM + DROP_M) this.remove(id, visual, shadow);
    let until = performance.now() + (buildNow ? 1e6 : BUILD_MS);
    for (const s of scenes) {
      if (s.signsFromM > at + BUILD_M) break; if (s.endM < at - BUILD_M) continue;
      let visual = this.shown.get(s.id); if (!visual) this.shown.set(s.id, visual = new SceneVisual(s, this.route, this.kit, this.level));
      // Already in sight (a drive that starts or is restored here): all of it now.
      if (!visual.ready && at > s.signsFromM - 250 && at < s.endM + 250) until = performance.now() + 1e6;
      if (!visual.ready && !visual.build(until)) continue;
      visual.update(view, night, this.lit); visual.updatePatrols(view, night, shadow); this.shadows(visual, shadow, view);
    }
    this.shine(night);
  }
  private readonly lights: PointLight[] = []; private lightsOver = '';
  /** The lamps of the nearest vehicles as real lights on the scene's own meshes, after dark. */
  private shine(night: number): void {
    const near = night < .03 ? [] : [...this.shown.values()].filter(v => v.ready).flatMap(v => v.sources).filter(s => s.awayM < LIGHT_M).sort((a, b) => a.awayM - b.awayM).slice(0, LIGHTS[this.level as 0 | 1 | 2]);
    if (!near.length) { for (const light of this.lights) light.setEnabled(false); return; }
    while (this.lights.length < LIGHTS[this.level as 0 | 1 | 2]) { const light = new PointLight(`road-scene-light-${this.lights.length}`, Vector3.Zero(), this.scene); light.range = 60; light.specular = new Color3(.4, .4, .4); this.lights.push(light); this.lightsOver = ''; }
    const ready = [...this.shown.values()].filter(v => v.ready), over = ready.map(v => v.scene.id).join();
    if (over !== this.lightsOver) { this.lightsOver = over; for (const light of this.lights) light.includedOnlyMeshes = ready.flatMap(v => v.lightable); }
    this.lights.forEach((light, i) => {
      const s = near[i]; light.setEnabled(true); if (!s) { light.intensity = 0; return; }
      light.position.set(...s.at); light.diffuse.set(...s.color); light.intensity = night * s.strength * Math.min(1, (LIGHT_M - s.awayM) / 40);
    });
  }
  private noLights(): void { for (const light of this.lights) light.dispose(); this.lights.length = 0; this.lightsOver = ''; }
  /** Only what stands near the camera: the shadow picture is spread over all that casts one, and gets coarse if that is a whole work zone. */
  private shadows(visual: SceneVisual, shadow: ShadowCasters | null, view: SceneView): void {
    const cx = view.camera.x + view.origin.x - visual.anchor.x, cz = view.camera.z + view.origin.z - visual.anchor.z;
    for (const { mesh, x, z } of visual.casters) { const near = Math.hypot(x - cx, z - cz) < SHADOW_M; if (near && shadow && !this.casting.has(mesh)) { shadow.addShadowCaster(mesh, false); this.casting.add(mesh); } else if (!near && this.casting.has(mesh)) { shadow?.removeShadowCaster(mesh, false); this.casting.delete(mesh); } }
  }
  /** The shadow generator was replaced: what casts is told to the new one. */
  resetShadows(): void { this.casting.clear(); for (const visual of this.shown.values()) for (const p of visual.patrols) p.resetShadows(); }
  /** Cones back up, before a replay or a restored drive passes them again. */
  standUp(): void { for (const visual of this.shown.values()) visual.standUp(); }
  private remove(id: string, visual: SceneVisual, shadow?: ShadowCasters | null): void { for (const mesh of visual.meshes) if (this.casting.delete(mesh)) shadow?.removeShadowCaster(mesh, false); visual.dispose(shadow); this.shown.delete(id); }
  clear(shadow?: ShadowCasters | null): void { for (const [id, visual] of this.shown) this.remove(id, visual, shadow); this.lit = []; this.noLights(); }
  idleProbes(): Mesh[] {
    const lower=this.level===0?this.kit:(this.standby??=new Materials(this.scene,false,this.snow))
    return this.probes(lower)
  }
  private probes(kit=this.kit): Mesh[] {
    const s = new Shapes(0); s.use('orange').box(1, 1, 1, 0, 0, 0); const probe = (name: string, material: Material, instanced: boolean, colored: boolean) => {
      const mesh = material === kit.solid || material === kit.coarse || material === kit.flat ? shapeMesh(name, s, this.scene, material, null, kit.worn) : quadMesh(name, this.scene, material, null); if (material === kit.faces || material === kit.boards) {
        mesh.setVerticesData('color', new Float32Array(16).fill(1));
        mesh.hasVertexAlpha = false;
        mesh.receiveShadows = true;
      }
      // Piled roadwork parts use 32-bit indices even on a short stretch.
      if (!instanced) mesh.setIndices(new Uint32Array(mesh.getIndices()!));
      if (instanced) { mesh.thinInstanceSetBuffer('matrix', new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), 16, true); if (colored) mesh.thinInstanceSetBuffer('color', new Float32Array([1, 1, 1, 1]), 4, true); } mesh.setEnabled(false); return mesh;
    };
    const stains = probe('warm-stains', kit.flat, false, false); stains.hasVertexAlpha = true;
    const meshes = [probe('warm-solid', kit.solid, false, false), probe('warm-loose', kit.solid, true, false), ...(kit.worn ? [probe('warm-coarse', kit.coarse, false, false)] : []), probe('warm-flat', kit.flat, false, false), stains, probe('warm-faces', kit.faces, false, false), probe('warm-boards', kit.boards, false, false), probe('warm-core', kit.core, true, true), probe('warm-glow', kit.glow, true, true), probe('warm-pool', kit.pool, true, true)];
    return meshes;
  }
  /** Force compilation alone does not create WebGPU target pipelines.
   * Keep the same layouts alive through the discarded main and mirror passes. */
  rehearse(): () => void {
    const meshes = this.probes();
    for (const mesh of meshes) {
      mesh.position.y = -1e6;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.setEnabled(true);
    }
    return () => { for (const mesh of meshes) mesh.dispose(); };
  }
  async prewarm(): Promise<void> {
    const meshes = this.probes();
    try { for (const mesh of meshes) await mesh.material!.forceCompilationAsync(mesh, { useInstances: mesh.hasThinInstances }); } finally { for (const mesh of meshes) mesh.dispose(); }
  }
  dispose(): void { this.clearObservers(); this.clear(); this.standby?.dispose();this.standby=null;this.materials?.dispose(); this.materials = null; }
}
