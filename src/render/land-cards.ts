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
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { CARD, type LandCardPart } from '../world/land-scatter';
import type { SceneryLook } from './scenery-look';
import { CLOSE_TREES_M } from './look/close-reach';
import { limitRange } from './draw-range';
import { SurfaceArt } from './look/surface-look';

export const CARD_ATTRIBUTES = ['cardShape', 'cardKind'] as const;
/** A layer is twice as wide as it is high. */
export const CARD_LAYER_PX = 256, CARD_LAYER_PX_SMALL = 128;

/** Nearer than this the trees of a card stand for themselves (look/close-trees.ts): they are at full height a little farther out. */
const CLOSE_CARDS_M = Math.min(...CLOSE_TREES_M.slice(2)) - 16;
interface CardState { near: number; far: number; rows: number; crop: number; autumn: number; winter: number; spring: number; time: number; /** 1 by day to 0 after dark. */ day: number }
const vertexCode = (wgsl: boolean) => {
  const shape = wgsl ? 'vertexInputs.cardShape' : 'cardShape', kind = wgsl ? 'vertexInputs.cardKind' : 'cardKind', eye = wgsl ? 'scene.vEyePosition.xyz' : 'vEyePosition.xyz', state = wgsl ? 'uniforms.cardState' : 'cardState', season = wgsl ? 'uniforms.cardSeason' : 'cardSeason', vertical = wgsl ? 'uniforms.cardUp.xyz' : 'cardUp.xyz', foot = wgsl ? 'vertexInputs.position' : 'position', out = wgsl ? 'vertexOutputs.' : '';
  const f = wgsl ? 'let ' : 'float ', v = wgsl ? 'var ' : 'float ', V3 = wgsl ? 'vec3f' : 'vec3', V4 = wgsl ? 'vec4f' : 'vec4', v3 = wgsl ? 'let ' : 'vec3 ', v4 = wgsl ? 'let ' : 'vec4 ';
  return `
{${v4}codes=floor(${kind}*255.+.5);${v3}toEye=${eye}-worldPos.xyz;${f}away=length(toEye);${v3}up=normalize(${vertical});${wgsl ? "var " : "vec3 "}levelEye=toEye-up*dot(toEye,up);if(length(levelEye)<.0001){if(abs(up.x)>.9){levelEye=cross(up,${V3}(0.,0.,1.));}else{levelEye=cross(up,${V3}(1.,0.,0.));}}${v3}flatEye=normalize(levelEye);${v3}right=normalize(cross(flatEye,up));
${v}keep=1.-smoothstep(${state}.y*.88,${state}.y,away);
if(codes.y>.5&&codes.y<1.5){keep=keep*smoothstep(${state}.x*.86,${state}.x,away);}
if(codes.y>1.5&&codes.y<2.5){keep=keep*(1.-smoothstep(${state}.z*.7,${state}.z,away));if(codes.x<${CARD.corn}.5){keep=keep*${state}.w;}}
if(codes.y>2.5&&codes.y<3.5){keep=keep*(1.-smoothstep(${state}.z*1.3,${state}.z*1.8,away));}
if(codes.y>3.5){keep=keep*smoothstep(${CLOSE_CARDS_M}.,${CLOSE_CARDS_M+14}.,away);}
// Tile-local foot coordinates remain stable when the floating origin is shifted.
${f}sway=sin(${season}.z*1.3+${foot}.x*.07+${foot}.z*.05)*.006*${shape}.y;
worldPos=${V4}(worldPos.xyz-right*(${shape}.x*keep+sway)+up*(${shape}.y*keep),worldPos.w);
${out}vCard=${V4}(${shape}.zw,codes.x,codes.w);${out}vNormalW=normalize(flatEye*.42+up*(.55+.5*${shape}.w)-right*sign(${shape}.x)*.45);${out}vCardShade=(.55+.45*codes.z/255.)*mix(.72,1.,${shape}.w);}
`;
};
const fragmentCode = (wgsl: boolean) => {
  const card = wgsl ? 'fragmentInputs.vCard' : 'vCard', f = wgsl ? 'let ' : 'float ', V3 = wgsl ? 'vec3f' : 'vec3', season = wgsl ? 'uniforms.cardSeason' : 'cardSeason', more = wgsl ? 'uniforms.cardMore' : 'cardMore', V2 = wgsl ? 'vec2f' : 'vec2', inn = wgsl ? 'fragmentInputs.' : '';
  return `
{${wgsl ? 'let dx=dpdx(' : 'vec2 dx=dFdx('}${card}.xy);${wgsl ? 'let dy=dpdy(' : 'vec2 dy=dFdy('}${card}.xy);${wgsl ? `let leaf=textureSampleGrad(landCards,landCardsSampler,${card}.xy,i32(${card}.z+.5),dx,dy);` : `vec4 leaf=textureGrad(landCards,vec3(${card}.xy,floor(${card}.z+.5)),dx,dy);`}
${f}level=max(0.,log2(max(length(dx)*2.,length(dy))*${more}.x));${wgsl ? 'var ' : 'float '}cover=leaf.a*(1.+level*.28);
${f}layer=floor(${card}.z+.5);${f}broad=step(.5,${card}.w)*(1.-step(1.5,${card}.w));${f}larch=step(1.5,${card}.w)*(1.-step(2.5,${card}.w));${f}crop=step(2.5,${card}.w);${f}own=fract(${inn}vCardShade*37.);
// Bare in winter: twigs with gaps between them near by, a grey-brown haze of them far off.
${f}twig=cardHash(floor(${V2}(${card}.x*300.,${card}.y*190.)));${f}rib=cardHash(floor(${V2}(${card}.x*120.,${card}.y*36.)+3.));${f}sparse=${season}.y*max(broad,crop)*(1.-smoothstep(.4,2.2,level))*smoothstep(.06,.3,${card}.y);
cover*=1.-sparse*step(.2,twig*.62+rib*.38)*step(twig*.62+rib*.38,.62);
if(cover<.42){discard;}
cardColour=leaf.rgb/max(leaf.a,.01);${f}grey=dot(cardColour,${V3}(.3,.59,.11));${f}light=clamp(grey*2.4,0.,1.);
// Autumn: gold and orange woods, ripe corn, crimson blueberry fields, yellow vines and orchards.
cardColour=mix(cardColour,grey*mix(${V3}(1.95,1.32,.3),${V3}(1.75,.86,.3),own),${season}.x*(broad*step(.18,own)*(.85-.4*step(abs(layer-${CARD.hedge}.),.5))+larch*.92));
if(crop>.5){${wgsl ? 'var ' : 'vec3 '}ripe=${V3}(1.75,1.5,.92);if(layer>${CARD.corn}.5){ripe=${V3}(1.5,.58,.45);}if(layer>${CARD.bushes}.5){ripe=${V3}(1.9,1.35,.42);}cardColour=mix(cardColour,grey*ripe,${season}.x*.85);}
// Spring: new leaves are light and yellow-green, and the orchards are in blossom.
cardColour=mix(cardColour,cardColour*${V3}(1.28,1.3,.86)+${V3}(.02,.03,0.),${more}.y*max(broad,larch));
if(layer>${CARD.orchard - 1}.5&&layer<${CARD.orchard}.5&&crop>.5){cardColour=mix(cardColour,mix(${V3}(.86,.7,.74),${V3}(.95,.93,.92),own)*(.55+.5*light),${more}.y*smoothstep(.3,.36,${card}.y)*step(.24,twig));}
cardColour=mix(cardColour,grey*${V3}(1.22,1.06,.94)+${V3}(.04,.035,.03),${season}.y*(broad+larch+crop)*.94);
cardColour*=${inn}vCardShade;}
`;
};

/** How much of the open sky's light of noon is left, by the height of the sun: none is left once it is dark, or the far trees would glow. */
export function skyShare(sunY: number): number { const up = Math.min(1, Math.max(0, (sunY + .02) / .24)); return up * up * (3 - 2 * up); }

class LandCardPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly pictures: BaseTexture, private readonly state: CardState, private readonly px: number, private readonly art: SurfaceArt) { super(material, 'LandCards', 180, undefined, true, true); }
  override getClassName(): string { return 'LandCardPlugin'; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getAttributes(attributes: string[]): void { attributes.push(...CARD_ATTRIBUTES); }
  override getSamplers(samplers: string[]): void { samplers.push('landCards'); }
  override getActiveTextures(textures: BaseTexture[]): void { textures.push(this.pictures); }
  override hasTexture(texture: BaseTexture): boolean { return texture === this.pictures; }
  override isReadyForSubMesh(): boolean { return this.pictures.isReady(); }
  override getUniforms() {
    const declared = 'uniform vec4 cardState;uniform vec4 cardSeason;uniform vec4 cardMore;uniform vec4 cardUp;\n';
    return { ubo: [{ name: 'cardState', size: 4, type: 'vec4' }, { name: 'cardSeason', size: 4, type: 'vec4' }, { name: 'cardMore', size: 4, type: 'vec4' }, { name: 'cardUp', size: 4, type: 'vec4' }], vertex: declared, fragment: declared };
  }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    const { near, far, rows, crop, autumn, winter, spring, time, day } = this.state;
    uniforms.updateFloat4('cardState', near, far, rows, crop); uniforms.updateFloat4('cardSeason', autumn, winter, time, day); uniforms.updateFloat4('cardMore', this.px, spring, 0, 0); const { x, y, z } = this.art.up; uniforms.updateFloat4('cardUp', x, y, z, 0); uniforms.setTexture('landCards', this.pictures);
  }
  /** The cards have no normals of their own, so the base material declares none: `vNormalW` is this plugin's. */
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    const wgsl = shaderLanguage === 1, varyings = wgsl ? 'varying vCard: vec4f;varying vCardShade: f32;varying vNormalW: vec3f;\n' : 'varying vec4 vCard;varying float vCardShade;varying vec3 vNormalW;\n';
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: (wgsl ? 'attribute cardShape: vec4f;attribute cardKind: vec4f;\n' : 'attribute vec4 cardShape;attribute vec4 cardKind;\n') + varyings, CUSTOM_VERTEX_UPDATE_WORLDPOS: vertexCode(wgsl) };
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: varyings + (wgsl ? 'var landCardsSampler: sampler;var landCards: texture_2d_array<f32>;\nvar<private> cardColour: vec3f;\nfn cardHash(p: vec2f)->f32 {var q=fract(vec3f(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\n' : 'uniform highp sampler2DArray landCards;\nvec3 cardColour;\nfloat cardHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\n'),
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
  else if (layer === CARD.hedge) {
    // Four bushes in a row, none like another: stems at the foot, ragged round the top.
    const tall = [.93, .74, .85, .66], lean = [.06, -.08, .02, .1];
    for (let n = 0; n < 4; n++) { ctx.strokeStyle = 'rgb(70,58,42)'; ctx.lineWidth = w / 330; for (let k = 0; k < 9; k++) { const x = w * (n + .5) / 4; ctx.beginPath(); ctx.moveTo(x + (next() - .5) * w * .05, h); ctx.lineTo(x + (next() - .5) * w * .2, h * (1 - .7 * tall[n]! * next())); ctx.stroke(); } }
    leafage(4200, x => { const n = Math.min(3, Math.floor(x * 4)), t = (x * 4 - n - .5) * 2.12 + lean[n]!, round = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.3)); return 1 - round * tall[n]! * (.8 + .13 * Math.sin(x * 47 + n) + .08 * Math.sin(x * 131)); }, 1, .034, [34, 46, 24], [112, 134, 64]);
  }
  else if (layer === CARD.sage) {
    const tall = [.9, .7, .82, .62], lean = [-.05, .1, 0, -.1];
    for (let n = 0; n < 4; n++) { ctx.strokeStyle = 'rgb(104,92,74)'; ctx.lineWidth = w / 300; for (let k = 0; k < 11; k++) { const x = w * (n + .5) / 4; ctx.beginPath(); ctx.moveTo(x + (next() - .5) * w * .04, h); ctx.lineTo(x + (next() - .5) * w * .22, h * (1 - .62 * tall[n]! * next())); ctx.stroke(); } }
    leafage(3000, x => { const n = Math.min(3, Math.floor(x * 4)), t = (x * 4 - n - .5) * 2.1 + lean[n]!, round = Math.sqrt(Math.max(0, 1 - t * t)); return 1 - round * tall[n]! * (.74 + .2 * Math.sin(x * 61 + n * 2) + .1 * Math.sin(x * 173)); }, .97, .03, [104, 106, 84], [186, 190, 164]);
  }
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
    else if (layer === CARD.hedge || layer === CARD.sage) {
      // One bush is a quarter of the picture and stands wider than high: drawn wide, so that its leaves come out round.
      const stretch = layer === CARD.hedge ? 2.8 : 3.4; ctx.save(); ctx.scale(1 / stretch, 1); growth(ctx, layer, width * stretch, height); ctx.restore();
    } else if (layer < CARD.species) growth(ctx, layer, width, height);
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
  private readonly state: CardState = { near: 150, far: 3000, rows: 230, crop: 1, autumn: 0, winter: 0, spring: 0, time: 0, day: 1 };
  constructor(private readonly scene: Scene, species: readonly Picture[], private readonly px: number) {
    const { data, layers, width, height } = paintCardLayers(species, px);
    this.pictures = new RawTexture2DArray(data, width, height, layers, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    this.pictures.name = 'land-cards'; this.pictures.wrapU = this.pictures.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; this.pictures.anisotropicFilteringLevel = 2;
    this.material = new StandardMaterial('land-cards', scene); this.material.diffuseColor = Color3.White(); this.material.emissiveColor = new Color3(.018, .032, .021); this.material.specularColor = Color3.Black(); this.material.backFaceCulling = false;
    new LandCardPlugin(this.material, this.pictures, this.state, px, SurfaceArt.of(scene));
  }
  /** Where the detailed trees end, metres from the camera; endless where all of them are drawn. */
  setTrees(nearM: number): void { this.state.near = Math.max(30, Math.min(nearM, 1e6)); }
  /** Sun height (sine of its elevation). */
  setAmbience(sunY: number): void { const day = skyShare(sunY); if (day === this.state.day) return; this.state.day = day; this.material.emissiveColor.set(.018 * day, .032 * day, .021 * day); }
  /** Farthest card, and farthest crop row, metres. */
  setDistance(farM: number, rowsM: number): void { this.state.far = Math.max(1, farM); this.state.rows = Math.max(1, rowsM); this.shown = farM > 0; for (const mesh of this.meshes) this.range(mesh); }
  private shown = true;
  private readonly meshes = new Set<Mesh>();
  private range(mesh: Mesh): void { mesh.isVisible = this.shown; limitRange(mesh, this.state.far); }
  setLook(look: SceneryLook, timeS: number): void {
    // Reduce to an exact wind cycle, not a time interval that would jump the sine phase.
    const { state } = this; state.time = timeS % (2 * Math.PI / 1.3); state.autumn = look === 'autumn' ? 1 : 0; state.winter = look === 'winter' || look === 'christmas' ? 1 : 0;
    state.spring = look === 'spring' ? 1 : 0;
    // Corn is sown in May; by winter it is cut. Bushes, vines and fruit trees stand all year.
    state.crop = look === 'summer' || look === 'autumn' ? 1 : 0;
  }
  mesh(name: string, part: LandCardPart): Mesh {
    const mesh = new Mesh(name, this.scene), engine = this.scene.getEngine();
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.positions, VertexBuffer.PositionKind, { updatable: false, size: 3 }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.shape, 'cardShape', { updatable: false, size: 4 }));
    mesh.setVerticesBuffer(new VertexBuffer(engine, part.kind, 'cardKind', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true }));
    mesh.setIndices(part.indices, part.positions.length / 3);
    // Positions are only the feet. Account for the shader's full turn, rise and sway before frustum culling.
    if (part.positions.length) {
      const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (let i = 0, k = 0; i < part.positions.length; i += 3, k += 4) {
        const x = part.positions[i]!, y = part.positions[i + 1]!, z = part.positions[i + 2]!, rise = part.shape[k + 1]!;
        // The geographic vertical varies along the route; bound the full rotated offset around the foot.
        const reach = Math.hypot(Math.abs(part.shape[k]!) + .006 * Math.abs(rise), rise);
        min.minimizeInPlaceFromFloats(x - reach, y - reach, z - reach);
        max.maximizeInPlaceFromFloats(x + reach, y + reach, z + reach);
      }
      const bounds = new BoundingInfo(min, max, mesh.computeWorldMatrix());
      mesh.setBoundingInfo(bounds);
      for (const sub of mesh.subMeshes) sub.setBoundingInfo(bounds);
    }
    mesh.material = this.material; mesh.isPickable = false; mesh.receiveShadows = false; mesh.useVertexColors = false;
    this.meshes.add(mesh); this.range(mesh); mesh.onDisposeObservable.addOnce(() => { this.meshes.delete(mesh); }); return mesh;
  }
  /** The same layers from other pictures of the trees, once they have loaded. */
  repaint(species: readonly Picture[]): void { this.pictures.update(paintCardLayers(species, this.px).data); }
  dispose(): void { this.material.dispose(); this.pictures.dispose(); }
}
