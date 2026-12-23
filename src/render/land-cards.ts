/**
 * Draws what grows on the land (src/world/land-scatter.ts): one mesh a part of a tile, one material
 * for all of it, whose pictures are layers of one texture array. The cards turn to the camera in the
 * vertex shader and fold away where detailed trees stand, so nothing is worked out on the page per frame.
 * The pictures are made at the start from the game's own painted trees.
 */
import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { CARD, type LandCardPart } from '../world/land-scatter';
import type { SceneryLook } from './scenery-look';

export const CARD_ATTRIBUTES = ['cardShape', 'cardKind'] as const;
/** A layer is twice as wide as it is high. */
export const CARD_LAYER_PX = 256, CARD_LAYER_PX_SMALL = 128;

interface CardState { near: number; far: number; rows: number; crop: number; autumn: number; winter: number; time: number; /** 1 by day to 0 after dark. */ day: number }
const vertexCode = (wgsl: boolean) => {
  const shape = wgsl ? 'vertexInputs.cardShape' : 'cardShape', kind = wgsl ? 'vertexInputs.cardKind' : 'cardKind', eye = wgsl ? 'scene.vEyePosition.xyz' : 'vEyePosition.xyz', state = wgsl ? 'uniforms.cardState' : 'cardState', season = wgsl ? 'uniforms.cardSeason' : 'cardSeason', out = wgsl ? 'vertexOutputs.' : '';
  const f = wgsl ? 'let ' : 'float ', v = wgsl ? 'var ' : 'float ', V3 = wgsl ? 'vec3f' : 'vec3', V4 = wgsl ? 'vec4f' : 'vec4', v3 = wgsl ? 'let ' : 'vec3 ', v4 = wgsl ? 'let ' : 'vec4 ';
  return `
{${v4}codes=floor(${kind}*255.+.5);${v3}toEye=${eye}-worldPos.xyz;${f}away=length(toEye);${v3}flatEye=normalize(${V3}(toEye.x,0.,toEye.z)+${V3}(.0001,0.,0.));${v3}right=${V3}(-flatEye.z,0.,flatEye.x);
${v}keep=1.-smoothstep(${state}.y*.88,${state}.y,away);
if(codes.y>.5&&codes.y<1.5){keep=keep*smoothstep(${state}.x*.86,${state}.x,away);}
if(codes.y>1.5&&codes.y<2.5){keep=keep*(1.-smoothstep(${state}.z*.7,${state}.z,away))*${state}.w;}
if(codes.y>2.5){keep=keep*(1.-smoothstep(${state}.z*1.3,${state}.z*1.8,away));}
${f}sway=sin(${season}.z*1.3+worldPos.x*.07+worldPos.z*.05)*.006*${shape}.y;
worldPos=${V4}(worldPos.xyz-right*(${shape}.x*keep+sway)+${V3}(0.,${shape}.y*keep,0.),worldPos.w);
${out}vCard=${V4}(${shape}.zw,codes.x,codes.w);${out}vNormalW=normalize(flatEye*.42+${V3}(0.,.55+.5*${shape}.w,0.)-right*sign(${shape}.x)*.45);${out}vCardShade=(.55+.45*codes.z/255.)*mix(.72,1.,${shape}.w);}
`;
};
const fragmentCode = (wgsl: boolean) => {
  const card = wgsl ? 'fragmentInputs.vCard' : 'vCard', f = wgsl ? 'let ' : 'float ', V3 = wgsl ? 'vec3f' : 'vec3', season = wgsl ? 'uniforms.cardSeason' : 'cardSeason';
  return `
{${wgsl ? 'let dx=dpdx(' : 'vec2 dx=dFdx('}${card}.xy);${wgsl ? 'let dy=dpdy(' : 'vec2 dy=dFdy('}${card}.xy);${wgsl ? `let leaf=textureSampleGrad(landCards,landCardsSampler,${card}.xy,i32(${card}.z+.5),dx,dy);` : `vec4 leaf=textureGrad(landCards,vec3(${card}.xy,floor(${card}.z+.5)),dx,dy);`}
${f}level=max(0.,log2(max(length(dx)*2.,length(dy))*${wgsl ? 'uniforms.' : ''}cardPx));${f}cover=leaf.a*(1.+level*.28);
if(cover<.42){discard;}
cardColour=leaf.rgb/max(leaf.a,.01);${f}grey=dot(cardColour,${V3}(.3,.59,.11));${f}broad=step(.5,${card}.w)*(1.-step(1.5,${card}.w));${f}larch=step(1.5,${card}.w)*(1.-step(2.5,${card}.w));${f}crop=step(2.5,${card}.w);
cardColour=mix(cardColour,grey*mix(${V3}(1.75,1.2,.34),${V3}(1.6,.86,.36),fract(${wgsl ? 'fragmentInputs.' : ''}vCardShade*37.)),${season}.x*(broad*.72+larch*.9+crop*.6));
cardColour=mix(cardColour,grey*${V3}(1.1,.98,.88),${season}.y*(broad+larch)*.9);
cardColour*=${wgsl ? 'fragmentInputs.' : ''}vCardShade;}
`;
};

class LandCardPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly pictures: BaseTexture, private readonly state: CardState, private readonly px: number) { super(material, 'LandCards', 180, undefined, true, true); }
  override getClassName(): string { return 'LandCardPlugin'; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getAttributes(attributes: string[]): void { attributes.push(...CARD_ATTRIBUTES); }
  override getSamplers(samplers: string[]): void { samplers.push('landCards'); }
  override getActiveTextures(textures: BaseTexture[]): void { textures.push(this.pictures); }
  override hasTexture(texture: BaseTexture): boolean { return texture === this.pictures; }
  override isReadyForSubMesh(): boolean { return this.pictures.isReady(); }
  override getUniforms() {
    const declared = 'uniform vec4 cardState;uniform vec4 cardSeason;uniform float cardPx;\n';
    return { ubo: [{ name: 'cardState', size: 4, type: 'vec4' }, { name: 'cardSeason', size: 4, type: 'vec4' }, { name: 'cardPx', size: 1, type: 'float' }], vertex: declared, fragment: declared };
  }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    const { near, far, rows, crop, autumn, winter, time, day } = this.state;
    uniforms.updateFloat4('cardState', near, far, rows, crop); uniforms.updateFloat4('cardSeason', autumn, winter, time, day); uniforms.updateFloat('cardPx', this.px); uniforms.setTexture('landCards', this.pictures);
  }
  /** The cards have no normals of their own, so the base material declares none: `vNormalW` is this plugin's. */
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    const wgsl = shaderLanguage === 1, varyings = wgsl ? 'varying vCard: vec4f;varying vCardShade: f32;varying vNormalW: vec3f;\n' : 'varying vec4 vCard;varying float vCardShade;varying vec3 vNormalW;\n';
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: (wgsl ? 'attribute cardShape: vec4f;attribute cardKind: vec4f;\n' : 'attribute vec4 cardShape;attribute vec4 cardKind;\n') + varyings, CUSTOM_VERTEX_UPDATE_WORLDPOS: vertexCode(wgsl) };
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: varyings + (wgsl ? 'var landCardsSampler: sampler;var landCards: texture_2d_array<f32>;\nvar<private> cardColour: vec3f;\n' : 'uniform highp sampler2DArray landCards;\nvec3 cardColour;\n'),
      CUSTOM_FRAGMENT_MAIN_BEGIN: fragmentCode(wgsl),
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: wgsl ? '\nbaseColor=vec4f(cardColour,1.);\n' : '\nbaseColor.rgb=cardColour;\n',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `\nnormalW=normalize(${wgsl ? 'fragmentInputs.' : ''}vNormalW);\n`,
      // Light from the open sky: the painted trees have their own shade, and would be nearly black against the sun.
      CUSTOM_FRAGMENT_BEFORE_FOG: wgsl ? '\ncolor=vec4f(color.rgb*.94+cardColour*vec3f(.15,.155,.15)*uniforms.cardSeason.w,color.a);\n' : '\ncolor.rgb=color.rgb*.94+cardColour*vec3(.15,.155,.15)*cardSeason.w;\n',
    };
  }
}

type Picture = CanvasImageSource;
/** Small random numbers in a fixed order: the same pictures every time. */
function* dice(seed: number): Generator<number, never> { for (let n = seed; ;) { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; yield n / 4294967296; } }
/** Woods by kind: which species stand in the clump, and how tall each is against the tallest. */
const CLUMPS: readonly (readonly [layer: number, species: readonly (readonly [index: number, tall: number])[], trees: number])[] = [
  [CARD.coast, [[0, .9], [1, 1], [3, .9], [6, .55]], 17], [CARD.coastDense, [[1, 1], [0, .85], [2, .95], [3, .95]], 21], [CARD.mixed, [[4, .85], [6, .8], [1, 1], [5, .95], [0, .85]], 17], [CARD.riverside, [[5, 1], [5, .9], [6, .65], [4, .7]], 15],
  [CARD.pine, [[8, 1], [8, .85], [1, .8]], 9], [CARD.interior, [[1, 1], [12, .85], [1, .85], [10, .9]], 20], [CARD.mountain, [[10, 1], [11, .8], [12, .85], [10, .85]], 24], [CARD.aspen, [[13, 1], [14, .9], [13, .85], [10, .95]], 19],
];
function clump(ctx: CanvasRenderingContext2D, scratch: CanvasRenderingContext2D, pictures: readonly Picture[], species: (typeof CLUMPS)[number][1], trees: number, w: number, h: number, seed: number): void {
  const random = dice(seed), next = () => random.next().value;
  // Back to front: the back of a wood is in its own shade, and the front trees stand lower and lighter.
  for (let n = 0; n < trees; n++) {
    const front = n / (trees - 1), [index, tall] = species[Math.floor(next() * species.length)]!, high = h * tall * (.7 + .3 * next()) * (1 - .22 * front), wide = high * (index === 11 || index === 12 ? .36 : .55), x = w * (.1 + .8 * ((n * .618 + next() * .12) % 1)) - wide / 2, s = scratch.canvas;
    scratch.globalCompositeOperation = 'source-over'; scratch.clearRect(0, 0, s.width, s.height); scratch.drawImage(pictures[index]!, 0, 0, s.width, s.height);
    scratch.globalCompositeOperation = 'source-atop'; scratch.fillStyle = `rgba(14,22,14,${(.5 * (1 - front) + .06 * next()).toFixed(3)})`; scratch.fillRect(0, 0, s.width, s.height);
    ctx.drawImage(s, x, h - high * .985, wide, high);
  }
  // Undergrowth closes the foot of the wood.
  for (let n = 0; n < 160; n++) { const x = w * (.05 + .9 * next()), y = h * (1 - .13 * next()), r = h * (.015 + .03 * next()), light = 24 + 34 * next(); ctx.fillStyle = `rgba(${light | 0},${(light * 1.25) | 0},${(light * .62) | 0},.9)`; ctx.beginPath(); ctx.ellipse(x, y, r * 1.6, r, 0, 0, 7); ctx.fill(); }
}
/** Bushes, crops and vines, drawn from the side along their row. */
function growth(ctx: CanvasRenderingContext2D, layer: number, w: number, h: number): void {
  const random = dice(7000 + layer * 31), next = () => random.next().value;
  const leafage = (count: number, top: (x: number) => number, bottom: number, size: number, dark: readonly number[], light: readonly number[]) => {
    for (let n = 0; n < count; n++) {
      const x = next() * w, high = top(x / w), y = h * (bottom + (high - bottom) * Math.sqrt(next())), up = (h - y) / h, t = Math.min(1, Math.max(0, up * .8 + (next() - .5) * .7)), r = size * h * (.6 + .8 * next());
      ctx.fillStyle = `rgb(${dark.map((d, k) => Math.round(d + (light[k]! - d) * t)).join(',')})`; ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r * .75, (next() - .5) * 2, 0, 7); ctx.fill();
    }
  };
  if (layer === CARD.corn) {
    for (let n = 0; n < 230; n++) {
      const x = next() * w, high = h * (.8 + .18 * next()), g = 78 + 60 * next(); ctx.strokeStyle = `rgb(${(g * .72) | 0},${g | 0},${(g * .36) | 0})`; ctx.lineWidth = w / 330; ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x, h - high); ctx.stroke();
      for (let k = 0; k < 7; k++) { const y = h - high * (.2 + .72 * k / 7), side = k & 1 ? 1 : -1, reach = w * (.012 + .016 * next()); ctx.lineWidth = w / 240; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + side * reach * .6, y - h * .1, x + side * reach, y + h * .04); ctx.stroke(); }
      ctx.strokeStyle = 'rgb(196,176,110)'; ctx.lineWidth = w / 400; ctx.beginPath(); ctx.moveTo(x, h - high); ctx.lineTo(x + w * .003 * (next() - .5), h - high - h * .035); ctx.stroke();
    }
  } else if (layer === CARD.bushes) leafage(2300, x => .16 + .16 * Math.abs(Math.sin(x * 29)) + .06 * Math.sin(x * 71), 1, .022, [28, 44, 22], [104, 140, 66]);
  else if (layer === CARD.hedge) leafage(3000, x => 1 - Math.sqrt(Math.max(0, 1 - (2 * x - 1) ** 4)) * (.62 + .22 * Math.abs(Math.sin(x * 11 + 1)) + .1 * Math.sin(x * 37)), 1, .028, [38, 52, 26], [122, 146, 70]);
  else if (layer === CARD.sage) leafage(1700, x => 1 - Math.sqrt(Math.max(0, 1 - (2 * x - 1) ** 6)) * (.25 + .5 * (.5 + .5 * Math.sin(x * 41)) * (.5 + .5 * Math.sin(x * 17 + 2)) + .2 * (.5 + .5 * Math.sin(x * 63))), 1, .03, [98, 102, 78], [192, 194, 162]);
  else if (layer === CARD.orchard) { for (let n = 0; n < 3; n++) { ctx.fillStyle = 'rgb(74,60,46)'; ctx.fillRect(w * ((n + .5) / 3 - .006), h * .55, w * .012, h * .45); } leafage(2600, x => { const t = Math.abs((x * 3) % 1 - .5) * 2; return .06 + .75 * t ** 4; }, .74, .026, [30, 48, 22], [112, 142, 62]); } else { ctx.fillStyle = 'rgb(116,100,82)'; for (let n = 0; n < 4; n++) ctx.fillRect(w * ((n + .5) / 4 - .003), h * .05, w * .006, h * .95); leafage(1700, x => .1 + .12 * Math.abs(Math.sin(x * 23)), .78, .026, [36, 56, 24], [118, 146, 66]); }
}

/** Every layer's pixels, colours multiplied by their cover. `pictures` are the painted species, in order. */
export function paintCardLayers(pictures: readonly Picture[], px: number, canvasOf: (w: number, h: number) => HTMLCanvasElement = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h })): { data: Uint8Array; layers: number; width: number; height: number } {
  const width = px * 2, height = px, layers = CARD.species + Math.ceil(pictures.length / 4), data = new Uint8Array(width * height * 4 * layers), canvas = canvasOf(width, height), small = canvasOf(px, px);
  const ctx = canvas.getContext('2d', { willReadFrequently: true }), scratch = small.getContext('2d', { willReadFrequently: true });
  if (!ctx || !scratch) throw new Error('Canvas 2D is required for the land beside the road');
  for (let layer = 0; layer < layers; layer++) {
    ctx.clearRect(0, 0, width, height);
    const wood = CLUMPS.find(([at]) => at === layer);
    if (wood) clump(ctx, scratch, pictures, wood[1], wood[2], width, height, 4100 + layer * 77);
    else if (layer < CARD.species) growth(ctx, layer, width, height);
    else for (let q = 0; q < 4; q++) { const picture = pictures[(layer - CARD.species) * 4 + q]; if (picture) ctx.drawImage(picture, q * width / 4 + 1, 0, width / 4 - 2, height); }
    const from = ctx.getImageData(0, 0, width, height).data;
    // Rows from the foot of the picture up, as the cards' own v runs.
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = (y * width + x) * 4, i = (((height - 1 - y) * width + x) + layer * width * height) * 4, a = from[o + 3]!; for (let k = 0; k < 3; k++) data[i + k] = from[o + k]! * a / 255; data[i + 3] = a; }
  }
  return { data, layers, width, height };
}

export class LandCards {
  readonly material: StandardMaterial;
  private readonly pictures: RawTexture2DArray;
  private readonly state: CardState = { near: 150, far: 3000, rows: 230, crop: 1, autumn: 0, winter: 0, time: 0, day: 1 };
  constructor(private readonly scene: Scene, species: readonly Picture[], px: number) {
    const { data, layers, width, height } = paintCardLayers(species, px);
    this.pictures = new RawTexture2DArray(data, width, height, layers, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    this.pictures.name = 'land-cards'; this.pictures.wrapU = this.pictures.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; this.pictures.anisotropicFilteringLevel = 2;
    this.material = new StandardMaterial('land-cards', scene); this.material.diffuseColor = Color3.White(); this.material.emissiveColor = new Color3(.018, .032, .021); this.material.specularColor = Color3.Black(); this.material.backFaceCulling = false;
    new LandCardPlugin(this.material, this.pictures, this.state, px);
  }
  /** Where the detailed trees end, metres from the camera. */
  setTrees(nearM: number): void { this.state.near = Math.max(30, Math.min(nearM, 600)); }
  /** Sun height (sine of its elevation). */
  setAmbience(sunY: number): void { this.state.day = 1 - Math.min(1, Math.max(0, (.12 - sunY) / .2)); }
  /** Farthest card, and farthest crop row, metres. */
  setDistance(farM: number, rowsM: number): void { this.state.far = Math.max(1, farM); this.state.rows = Math.max(1, rowsM); this.shown = farM > 0; for (const mesh of this.meshes) this.range(mesh); }
  private shown = true;
  private readonly meshes = new Set<Mesh>();
  private range(mesh: Mesh): void { mesh.isVisible = this.shown; mesh.removeLODLevel(null as unknown as Mesh); mesh.addLODLevel(this.state.far + 800, null); }
  setLook(look: SceneryLook, timeS: number): void {
    const { state } = this; state.time = timeS % 4096; state.autumn = look === 'autumn' ? 1 : 0; state.winter = look === 'winter' || look === 'christmas' ? 1 : 0;
    state.crop = look === 'spring' ? .4 : state.winter ? 0 : 1;
  }
  mesh(name: string, part: LandCardPart): Mesh {
    const mesh = new Mesh(name, this.scene), engine = this.scene.getEngine();
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.positions, VertexBuffer.PositionKind, { updatable: false, size: 3 }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.shape, 'cardShape', { updatable: false, size: 4 }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.kind, 'cardKind', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true }));
    mesh.setIndices(part.indices, part.positions.length / 3);
    mesh.material = this.material; mesh.isPickable = false; mesh.receiveShadows = false; mesh.useVertexColors = false;
    this.meshes.add(mesh); this.range(mesh); mesh.onDisposeObservable.addOnce(() => { this.meshes.delete(mesh); }); return mesh;
  }
  dispose(): void { this.material.dispose(); this.pictures.dispose(); }
}
