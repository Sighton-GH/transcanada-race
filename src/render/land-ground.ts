/**
 * Draws the ground map (src/world/land-map.ts) on the ground: fields, woods, lawns, lots, streets,
 * ballast and water become the colour of the ground that is already there. A material plugin mixes it
 * into every ground material, so the land costs no mesh and no draw call, and there is no second
 * surface to flicker against the first.
 *
 * The squares round the car lie in the layers of two texture arrays; a small table says which layer
 * holds which square. A worker paints them, and the page hands at most one to the graphics card a frame.
 */
import { Constants } from '@babylonjs/core/Engines/constants';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import { BAKED_LIGHT, COARSE, EDGE_RANGE_M, MAP_PX, ROCKY_COVER, SQUARE_M } from '../world/land-map';
import { SquarePainter, type PaintedSquare, type SquareRequest } from '../world/land-painting';
import { onLand, type LandPlace } from '../world/land-place';
import { LAND_CELLS } from '../world/generated/land-cells';
import { RACE_SECTIONS } from '../race/legs';
import { LAND_CELL_M } from '../world/land-map';
import { landSeason, type LandSeason } from '../world/land-seasons';
import { CORNER_ATTRIBUTE, COVER_SHARE, keepSquare, LandCorners } from './land-corners';
import { waterOn } from './look/water';
import type { SceneryLook } from './scenery-look';

export const LAND_ATTRIBUTE = 'landCoords';
/** The table of squares repeats after this many squares each way: far more than are ever kept. */
const TABLE = 32, SECTIONS = 8;
/** Fine squares are kept within this distance of the car, coarse ones to the edge of the ground. */
const FINE_M = 1500, COARSE_M = 5200;
/** Layers for squares: twelve to sixteen fine ones and nine to sixteen coarse ones are in use at a time. */
const SLOTS = 34;
/** Squares asked for and not yet painted at one time. */
const WAITING = 3;
const REACH = [[1, FINE_M], [COARSE, COARSE_M]] as const;
const clock = () => performance.now();

interface LandState { /** 1 in spring: flowers in the grass. */ spring: number; /** Dry country: balsamroot; elsewhere dandelions, daisies and lupins. */ dry: number; time: number; wet: number; /** 0 for the lightest drawing (weak graphics cards), 1 for all of it. */ rich: number; up: {x:number;y:number;z:number} }

const wrap = (n: number) => ((n % TABLE) + TABLE) % TABLE;
const rows = (wgsl: boolean) => {
  const f = wgsl ? 'let ' : 'float ', v2 = wgsl ? 'vec2f' : 'vec2';
  // Rows of a field: how much of the ground between them shows. They fade before they could shimmer.
  return `if(code>.5&&perPixel<2.){${f}bearing=row.z*3.14159265;${f}across=metres.x*sin(bearing)-metres.y*cos(bearing);${f}along=metres.x*cos(bearing)+metres.y*sin(bearing);
${f}kind=floor(code*255./60.+.5);${wgsl ? 'var ' : 'float '}period=.76;if(kind>1.5){period=7.5;}if(kind>2.5){period=3.;}if(kind>3.5){period=4.6;}
${f}wave=.5+.5*cos(across*6.2831853/period+landNoise(${v2}(across,along)*.2)*1.2);${f}clump=landNoise(${v2}(across/period*.7,along*.9));
${f}seen=1.-smoothstep(.16,.42,perPixel/period);landColour*=1.+seen*(wave-.5+(clump-.5)*.5)*(kind>1.5?.34:.42);}`.replace('(kind>1.5?.34:.42)', wgsl ? 'select(.42,.34,kind>1.5)' : '(kind>1.5?.34:.42)');
};
function mainCode(wgsl: boolean, px: typeof MAP_PX[keyof typeof MAP_PX]): string {
  const at = wgsl ? 'fragmentInputs.vLand' : 'vLand', state = wgsl ? 'uniforms.landState' : 'landState', f = wgsl ? 'let ' : 'float ', v = wgsl ? 'var ' : 'float ';
  const sample = (name: string, uv: string, layer: string) => wgsl ? `textureSampleGrad(${name},${name}Sampler,${uv},${layer},dx,dy)` : `textureGrad(${name},vec3(${uv},${layer}),dx,dy)`;
  const nearest = wgsl ? 'textureLoad(landDetail,vec2i(clamp(uv*uniforms.landPx,vec2f(0.),vec2f(uniforms.landPx-1.))),i32(layer),0)' : 'texelFetch(landDetail,ivec3(clamp(uv*landPx,vec2(0.),vec2(landPx-1.)),int(layer)),0)';
  const table = wgsl ? `textureLoad(landTable,vec2i(i32(cell.x-floor(cell.x/${TABLE}.)*${TABLE}.),i32(cell.y-floor(cell.y/${TABLE}.)*${TABLE}.)+${TABLE}*i32(${at}.z-.5)),0)` : `texelFetch(landTable,ivec2(int(cell.x-floor(cell.x/${TABLE}.)*${TABLE}.),int(cell.y-floor(cell.y/${TABLE}.)*${TABLE}.)+${TABLE}*int(${at}.z-.5)),0)`;
  
const lodOf = (name: string, texels: number) => { const up = Math.log2(texels).toFixed(3); return wgsl ? `textureSampleLevel(${name},${name}Sampler,uv,i32(layer),max(0.,lod+${up}))` : `textureLod(${name},vec3(uv,layer),max(0.,lod+${up}))`; };
  const v2 = wgsl ? 'let ' : 'vec2 ', v4 = wgsl ? 'let ' : 'vec4 ', V3 = wgsl ? 'vec3f' : 'vec3', dpdx = wgsl ? 'dpdx' : 'dFdx', dpdy = wgsl ? 'dpdy' : 'dFdy';
  return `
${v}landUp=1.;
#ifdef NORMAL
landUp=dot(normalize(${wgsl ? 'fragmentInputs.vNormalW' : 'vNormalW'}),${wgsl?'uniforms.landNormalUp':'landNormalUp'}.xyz);
#endif
${f}landFlat=smoothstep(.9,.945,landUp);
// Open water lies level. Where the drawn hillside stands on a mapped lake, the hill is what is seen; a brook may run down it.
${v}steep=1.-smoothstep(.94,.98,landUp);
{${wgsl ? 'var dx' : 'vec2 dx'}=${dpdx}(${at}.xy);${wgsl ? 'var dy' : 'vec2 dy'}=${dpdy}(${at}.xy);
if(${at}.z>.5){${v2}cell=floor(${at}.xy);${v4}entry=floor(${table}*255.+.5);
${v}layer=-1.;${v}size=1.;${wgsl ? 'var ' : 'vec2 '}uv=${at}.xy-cell;
if(entry.x>.5){layer=entry.x-1.;}else if(entry.y>.5){layer=entry.y-1.;size=${COARSE}.;uv=${at}.xy/${COARSE}.-floor(${at}.xy/${COARSE}.);dx=dx/${COARSE}.;dy=dy/${COARSE}.;}
if(layer>-.5){
#ifndef LANDRICH
// The baked map includes pavement, but its colour cannot tell a shallow shore from deep water.
${f}span=max(max(dot(dx,dx),dot(dy,dy)),1e-12);${f}lod=.5*log2(span);${v4}paint=${lodOf('landColour', px.colour)};landColour=paint.rgb/max(paint.a,.004);landColour=mix(${V3}(dot(landColour,${V3}(.3,.59,.11))),landColour,.86)*${px.baked ? 1.1 : BAKED_LIGHT};landCover=paint.a;
${v4}edge=${lodOf('landDetail', px.detail)};${f}perPixel=sqrt(span)*size*${SQUARE_M}.;
${v}paved=clamp((edge.x*2.-1.)*${EDGE_RANGE_M}.*size/max(perPixel,.35*size)+.5,0.,1.)*landFlat;landWater=clamp((edge.y*2.-1.)*${EDGE_RANGE_M}.*size/clamp(perPixel,.5*size,${2 * EDGE_RANGE_M}.*size)+.5,0.,1.)*(1.-paved);
steep*=smoothstep(2.,6.,(edge.y*2.-1.)*${EDGE_RANGE_M}.*size);landWater*=1.-steep;
landShore=(edge.y*2.-1.)*${EDGE_RANGE_M}.*size;${px.baked ? '' : `landColour=mix(landColour,mix(${V3}(.285,.285,.29),${V3}(.56,.52,.46),edge.z),paved);`}landCover=max(paint.a,max(paved,landWater))*(1.-steep);landPaved=paved;
#else
${v4}paint=${sample('landColour', 'uv', wgsl ? 'i32(layer)' : 'layer')};${v4}edge=${sample('landDetail', 'uv', wgsl ? 'i32(layer)' : 'layer')};${v4}row=${nearest};
${v2}metres=uv*size*${SQUARE_M}.;${f}perPixel=max(length(dx),length(dy))*size*${SQUARE_M}.;${f}code=row.w;
landColour=paint.rgb/max(paint.a,.004);landColour=mix(${V3}(dot(landColour,${V3}(.3,.59,.11))),landColour,.86)*1.22;landCover=paint.a;/*rocky*/
${v}grain=landNoise(metres*1.7)*.6+landNoise(metres*.31)*.4;grain=mix(.5,grain,1.-smoothstep(.3,2.,perPixel));
${rows(wgsl)}
// Spring flowers, in drifts: yellow balsamroot on the dry hills, dandelions, daisies and lupins in the green valleys. (The colours of the season itself are painted: land-seasons.ts.)
if(${state}.x>.5&&code<.5&&perPixel<1.5){${f}drift=smoothstep(.5,.8,landNoise(metres*.055)*.7+landNoise(metres*.31)*.3)*clamp((landColour.g-landColour.b)*4.,0.,1.);${v2}spot=floor(metres*7.);${v2}middle=fract(metres*7.)-.5;${f}own=landHash(spot);
${v}tint=landHash(spot+17.);${wgsl ? 'var ' : 'vec3 '}petal=${V3}(.9,.76,.14);if(${state}.y<.5&&tint>.7){petal=${V3}(.9,.9,.85);}if(${state}.y<.5&&tint>.9){petal=${V3}(.5,.42,.74);}
${f}close=1.-smoothstep(.03,.1,perPixel);landColour=mix(landColour,petal,step(1.-.16*drift,own)*(1.-smoothstep(.13,.2,dot(middle,middle)))*close*.9);landColour=mix(landColour,mix(petal,${V3}(.86,.76,.24),.8),.075*drift*(1.-close));}
${f}inside=(edge.x*2.-1.)*${EDGE_RANGE_M}.*size;${f}soft=max(perPixel,.35*size);${f}paved=clamp(inside/soft+.5,0.,1.)*landFlat;
${f}tone=edge.z;${wgsl ? 'var ' : 'vec3 '}pavement=mix(${V3}(.285,.285,.29),${V3}(.56,.52,.46),tone)*(.9+.2*grain);
${f}rubble=smoothstep(.45,.62,tone)*(1.-smoothstep(.72,.9,tone));pavement=mix(pavement,${V3}(.4,.375,.35)*(.72+.56*grain),rubble);
landColour=mix(landColour*(.82+.36*grain),pavement,paved);landCover=max(landCover,paved);landPaved=paved;
${f}depth=(edge.y*2.-1.)*${EDGE_RANGE_M}.*size;steep*=smoothstep(2.,6.,depth);landWater=clamp(depth/clamp(perPixel,.5*size,${2 * EDGE_RANGE_M}.*size)+.5,0.,1.)*(1.-paved)*(1.-steep);
${f}bank=clamp(1.-abs(depth+1.2)/2.4,0.,1.)*(1.-landWater)*(1.-paved)*step(size,1.5);landColour=mix(landColour,landColour*.62+${V3}(.1,.09,.06),bank*.8);landCover=max(landCover,max(landWater,bank*.8));
landShore=depth;
${f}bankWet=(1.-smoothstep(.12,2.4,abs(depth)))*(1.-paved);
${f}stones=smoothstep(.48,.8,grain)*(1.-smoothstep(.3,2.,perPixel));
landColour=mix(landColour,(${V3}(.22,.19,.16)+stones*${V3}(.16,.16,.15))*(.65+.31*grain),bankWet);
landCover=max(landCover,bankWet);
landCover*=1.-steep;landMetres=metres;landPixel=perPixel;
#endif
if(fract(${at}.z)>.125&&fract(${at}.z)<.375){
 landColour=mix(landColour,${V3}(.36,.33,.27),landWater);landWater=0.;landShore=-99.;
}
// Keep water and pavement colours intact. Rain dulls the green excess in mapped grass.
${f}soaked=${state}.w*(1.-max(landWater,landPaved))*smoothstep(.015,.12,landColour.g-landColour.b);
landColour=mix(landColour,${V3}(dot(landColour,${V3}(.26,.43,.11))),.42*soaked);
}}}
`;
}
const NOISE = (wgsl: boolean) => wgsl
  ? 'fn landHash(p: vec2f)->f32 {var q=fract(vec3f(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nfn landNoise(p: vec2f)->f32 {let i=floor(p);var f=p-i;f=f*f*(3.-2.*f);return mix(mix(landHash(i),landHash(i+vec2f(1.,0.)),f.x),mix(landHash(i+vec2f(0.,1.)),landHash(i+vec2f(1.,1.)),f.x),f.y);}\n'
  : 'float landHash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nfloat landNoise(vec2 p){vec2 i=floor(p);vec2 f=p-i;f=f*f*(3.-2.*f);return mix(mix(landHash(i),landHash(i+vec2(1.,0.)),f.x),mix(landHash(i+vec2(0.,1.)),landHash(i+vec2(1.,1.)),f.x),f.y);}\n';

/** The three pictures the ground material reads. */
interface LandTextures { readonly colour: BaseTexture; readonly detail: BaseTexture; readonly table: BaseTexture }

class LandPlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly maps: LandTextures, private readonly state: LandState, private readonly px: typeof MAP_PX[keyof typeof MAP_PX], private readonly hill = false) { super(material, 'LandGround', hill ? 207 : 190, { LANDRICH: true }, true, true);
    // WebGPU hands at most 16 values from corners to pixels. The place on the ground map is one more than a ground picture with four sun shadows leaves: its sky light is worked out in the pixel instead.
    if (material instanceof PBRMaterial && material.getScene().getEngine().isWebGPU) material.forceIrradianceInFragment = true;
  }
  /** True for the Minimum level's own materials. */
  private get corners(): boolean { return !this.hill && !(this._material instanceof PBRMaterial); }
  /** Plain materials are the Minimum level's own: they never need the full drawing. The others follow the level. */
  override prepareDefines(defines: MaterialDefines): void { (defines as unknown as { LANDRICH: boolean }).LANDRICH = this.state.rich > 0 && (this.hill || this._material instanceof PBRMaterial); }
  redraw(): void { this.markAllDefinesAsDirty(); }
  /** Babylon keeps one compiled shader a name, so each form of the code has its own. */
  override getClassName(): string { return `LandGround${this.hill ? 'Hill' : ''}${this.corners ? 'Corner' : ''}${this.px?.baked ? 'Baked' : ''}Plugin`; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getAttributes(attributes: string[]): void { attributes.push(this.corners ? CORNER_ATTRIBUTE : LAND_ATTRIBUTE); }
  override getSamplers(samplers: string[]): void { if (!this.corners) samplers.push('landColour', 'landDetail', 'landTable'); }
  override getActiveTextures(textures: BaseTexture[]): void { textures.push(this.maps.colour, this.maps.detail, this.maps.table); }
  override hasTexture(texture: BaseTexture): boolean { return texture === this.maps.colour || texture === this.maps.detail || texture === this.maps.table; }
  override isReadyForSubMesh(): boolean { return this.corners || this.maps.colour.isReady() && this.maps.detail.isReady() && this.maps.table.isReady(); }
  override getUniforms() { return { ubo: [{ name: 'landState', size: 4, type: 'vec4' }, { name: 'landPx', size: 1, type: 'float' },{name:'landNormalUp',size:4,type:'vec4'}], fragment: 'uniform vec4 landState;uniform float landPx;uniform vec4 landNormalUp;\n' }; }
  override bindForSubMesh(uniforms: UniformBuffer): void {
    uniforms.updateFloat4('landState', this.state.spring, this.state.dry, this.state.time, this.state.wet); uniforms.updateFloat('landPx', this.px.detail);
    const {up}=this.state;uniforms.updateFloat4('landNormalUp',up.x,up.y,up.z,0);
    if (this.corners) return;
    uniforms.setTexture('landColour', this.maps.colour); uniforms.setTexture('landDetail', this.maps.detail); uniforms.setTexture('landTable', this.maps.table);
  }
  private cornerForm(shaderType: string, wgsl: boolean): { [pointName: string]: string } | null {
    const V3 = wgsl ? 'vec3f' : 'vec3';
    if (shaderType === 'vertex') {
      const from = wgsl ? `vertexInputs.${CORNER_ATTRIBUTE}` : CORNER_ATTRIBUTE, V4 = wgsl ? 'vec4f' : 'vec4', out = wgsl ? 'vertexOutputs.' : '';
      // Ground that carries no colours (yet) keeps its own look.
      return {
        CUSTOM_VERTEX_DEFINITIONS: wgsl ? `attribute ${CORNER_ATTRIBUTE}: vec4f;\nvarying vLandTint: vec4f;\n` : `attribute vec4 ${CORNER_ATTRIBUTE};\nvarying vec4 vLandTint;\n`,
        CUSTOM_VERTEX_MAIN_END: `\n${out}vLandTint=${from};if(${from}.r<.002){${out}vLandTint=${V4}(0.);}\n`,
      };
    }
    if (shaderType !== 'fragment') return null;
    const at = wgsl ? 'fragmentInputs.vLandTint' : 'vLandTint', f = wgsl ? 'let ' : 'float ';
    // The corner's colour under the growth's light and dark, but for the rock and soil of steep places: both from look/surface-look.ts, which has just drawn the ground of this place into baseColor.
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: wgsl ? '\nvarying vLandTint: vec4f;\nvar<private> landWater: f32=0.;var<private> landShore: f32=0.;\n' : '\nvarying vec4 vLandTint;\nfloat landWater=0.;float landShore=0.;\n',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `\n#ifdef DIFFUSE\n{landShore=(${at}.a-${(COVER_SHARE + (1 - COVER_SHARE) / 2).toFixed(3)})*${(2 * EDGE_RANGE_M / (1 - COVER_SHARE)).toFixed(4)};landWater=clamp(landShore*.875+.5,0.,1.);${wgsl?'var ':'float '}landUp=1.;\n#ifdef NORMAL\nlandUp=dot(normalize(${wgsl?'fragmentInputs.vNormalW':'vNormalW'}),${wgsl?'uniforms.landNormalUp':'landNormalUp'}.xyz);\n#endif\n${wgsl?'var ':'float '}steep=1.-smoothstep(.94,.98,landUp);steep*=smoothstep(2.,6.,landShore);landWater*=1.-steep;${f}landCover=clamp(${at}.a*${(1 / COVER_SHARE).toFixed(3)},0.,1.)*(1.-lkWild)*(1.-steep);${wgsl ? 'let landLain: vec3f' : 'vec3 landLain'}=mix(baseColor.rgb,${at}.rgb*${V3}(.82,.88,.74)*sqrt(lkGrain),landCover);${wgsl ? 'baseColor=vec4f(landLain,baseColor.a);' : 'baseColor.rgb=landLain;'}diffuseColor=${V3}(1.);snowShare*=1.-landWater;}\n#endif\n`,
    };
  }
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    const wgsl = shaderLanguage === 1, V3 = wgsl ? 'vec3f' : 'vec3', f = wgsl ? 'let ' : 'float ';
    if (this.corners) return this.cornerForm(shaderType, wgsl);
    if (shaderType === 'vertex') return wgsl
      ? { CUSTOM_VERTEX_DEFINITIONS: `attribute ${LAND_ATTRIBUTE}: vec3f;\nvarying vLand: vec3f;\n`, CUSTOM_VERTEX_MAIN_END: `\nvertexOutputs.vLand=vertexInputs.${LAND_ATTRIBUTE};\n` }
      : { CUSTOM_VERTEX_DEFINITIONS: `attribute vec3 ${LAND_ATTRIBUTE};\nvarying highp vec3 vLand;\n`, CUSTOM_VERTEX_MAIN_END: `\nvLand=${LAND_ATTRIBUTE};\n` };
    if (shaderType !== 'fragment') return null;
    const definitions = wgsl
      ? '\nvarying vLand: vec3f;\nvar landColourSampler: sampler;var landColour_: texture_2d_array<f32>;'.replace('landColour_', 'landColour') + 'var landDetailSampler: sampler;var landDetail: texture_2d_array<f32>;var landTable: texture_2d<f32>;\nvar<private> landTint: vec3f=vec3f(0.);var<private> landCover: f32=0.;var<private> landWater: f32=0.;var<private> landPaved: f32=0.;var<private> landShore: f32=99.;var<private> landMetres: vec2f=vec2f(0.);var<private> landPixel: f32=0.;\n'
      : '\nvarying highp vec3 vLand;uniform highp sampler2DArray landColour;uniform highp sampler2DArray landDetail;uniform highp sampler2D landTable;\nvec3 landTint=vec3(0.);float landCover=0.;float landWater=0.;float landPaved=0.;float landShore=99.;vec2 landMetres=vec2(0.);float landPixel=0.;\n';
    // The picture's name is taken by the texture: the colour worked out from it is landTint.
    let main = mainCode(wgsl, this.px ?? MAP_PX.full).replaceAll('landColour', 'landTint');
    main = wgsl ? main.replaceAll('(landTint,landTintSampler', '(landColour,landColourSampler') : main.replaceAll('(landTint,vec3(uv', '(landColour,vec3(uv');
    // What the map calls bare or rock carries a share of its own (ROCKY_COVER, land-map.ts). On a slope the rock itself comes through there (look/surface-look.ts), not the map's flat grey.
    main = main.replace('/*rocky*/', this.hill ? '' : `lkRocky=smoothstep(${(ROCKY_COVER - .1).toFixed(2)},${(ROCKY_COVER - .04).toFixed(2)},paint.a)*(1.-smoothstep(${(ROCKY_COVER + .03).toFixed(2)},${(ROCKY_COVER + .08).toFixed(2)},paint.a));`);
    const snow = 'snowShare*=1.-landWater;\n';
    const common = { CUSTOM_FRAGMENT_DEFINITIONS: definitions + NOISE(wgsl), CUSTOM_FRAGMENT_MAIN_BEGIN: main };
    // The hillside beyond the graded ground paints its whole colour itself, so the map goes over it, and the hillside's snow over both.
    // Where the map is painted its water is the only water, and the hillside draws all of it: two shades of one river would meet in a ragged line.
    if (this.hill) return { CUSTOM_FRAGMENT_DEFINITIONS: definitions + NOISE(wgsl), CUSTOM_FRAGMENT_MAIN_BEGIN: main,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `\n{${wgsl ? 'let' : 'vec3'} lain=mix(landTint*mix(1.,hillGrain,1.-max(landWater,landPaved)),${V3}(.92,.937,.963),hillSnow*(1.-landWater)*(1.-.8*landPaved));${wgsl ? 'baseColor=vec4f(mix(baseColor.rgb,lain,landCover),1.);' : 'baseColor.rgb=mix(baseColor.rgb,lain,landCover);'}hillShore=mix(hillShore,landShore,landCover);hillWater=mix(hillWater,landWater,landCover);landRelief*=1.-.92*landCover;landKeep=max(landKeep,smoothstep(.3,.6,landWater));}\n` };
    return { ...common,
      // The growth's own light and dark (look/surface-look.ts) stays in the map's colour, and where the land is wild its soil and stones come through; fields, lawns and lots keep theirs.
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: `\n{${f}landSmooth=max(landWater,landPaved*.85);${f}landWild=(1.-smoothstep(.94,.985,landCover))*(1.-landSmooth);landCover*=1.-landWild*lkWild;\nsurfaceAlbedo=mix(surfaceAlbedo,${wgsl ? 'toLinearSpaceVec3' : 'toLinearSpace'}(clamp(landTint,${V3}(0.),${V3}(1.)))*mix(mix(1.,lkGrain,.5+.5*landWild),1.,landSmooth),landCover);}\n${snow}`,
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: '\nmetallicRoughness.g=mix(metallicRoughness.g,.3,landWater);metallicRoughness.r=metallicRoughness.r*(1.-landCover);\n#ifdef AOSTOREINMETALMAPRED\noutParams.ambientOcclusionColor=mix(outParams.ambientOcclusionColor,' + V3 + '(1.),max(landWater,landPaved*.7));\n#endif\n' };
  }
}

/** Puts one picture into a layer of a texture array, with the smaller versions the worker made. */
function uploadLayer(engine: AbstractEngine, texture: RawTexture2DArray, layer: number, levels: readonly Uint8Array[], px: number): void {
  const internal = texture.getInternalTexture(); if (!internal) return;
  const page = engine as unknown as { _gl?: WebGL2RenderingContext; _bindTextureDirectly(target: number, texture: unknown, force?: boolean): boolean; _unpackFlipY?(flip: boolean): void;
    _textureHelper?: { updateTexture(data: Uint8Array, texture: unknown, width: number, height: number, layers: number, format: string, face: number, mip: number, invertY: boolean, premultiply: boolean, x: number, y: number): void } };
  const gl = page._gl;
  if (gl && typeof gl.texSubImage3D === 'function') {
    page._bindTextureDirectly(gl.TEXTURE_2D_ARRAY, internal, true); page._unpackFlipY?.(false);
    levels.forEach((level, mip) => { const size = Math.max(1, px >> mip); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, mip, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, level); });
    page._bindTextureDirectly(gl.TEXTURE_2D_ARRAY, null, true);
  } else if (page._textureHelper) {
    const { format } = (internal as unknown as { _hardwareTexture: { format: string } })._hardwareTexture;
    levels.forEach((level, mip) => { const size = Math.max(1, px >> mip); page._textureHelper!.updateTexture(level, internal, size, size, 1, format, layer, mip, false, false, 0, 0); });
  }
}

interface Square { readonly key: string; readonly section: number; readonly size: number; readonly i: number; readonly j: number; slot: number; state: 'asked' | 'ready' | 'blank'; wanted: number; retryAt?: number }
/** What the squares are painted by: the worker, or the page. */
export interface LandPainter { ask(request: SquareRequest, done: (made: PaintedSquare) => void): void; dispose(): void }
function startPainter(): LandPainter {
  const waiting = new Map<number, (made: PaintedSquare) => void>(), pending = new Map<number, SquareRequest>();
  let stopped = false, here: SquarePainter | null = null, worker: Worker | null = null;
  const onPage = (request: SquareRequest) => { here ??= new SquarePainter(); void here.paint(request).catch(() => ({ id: request.id, levels: null, retry: true })).then(settle); };
  const settle = (made: PaintedSquare) => { const done = waiting.get(made.id); waiting.delete(made.id); pending.delete(made.id); if (!stopped) done?.(made); };
  try {
    if (typeof Worker !== 'undefined') {
      worker = new Worker(new URL('../app/land-painter.worker.ts', import.meta.url), { type: 'module', name: 'land' });
      worker.onmessage = (event: MessageEvent<PaintedSquare>) => { settle(event.data); };
      worker.onerror = event => { console.warn('The land beside the road is painted on the page: its worker stopped', event.message); worker?.terminate(); worker = null; for (const request of [...pending.values()]) onPage(request); };
    }
  } catch (error) { console.warn('The land beside the road is painted on the page: no worker', error); }
  return {
    ask(request, done) { waiting.set(request.id, done); pending.set(request.id, request); if (worker) worker.postMessage(request); else onPage(request); },
    dispose() { stopped = true; worker?.terminate(); worker = null; waiting.clear(); pending.clear(); here = null; },
  };
}

export class LandGround {
  private readonly state: LandState = { spring: 0, dry: 0, time: 0, wet: 0, rich: 1, up:{x:0,y:1,z:0} };
  private readonly plugins: LandPlugin[] = [];
  private readonly squares = new Map<string, Square>();
  private readonly stale = new Set<string>();
  private season: LandSeason = 'summer';
  private readonly free = Array.from({ length: SLOTS }, (_, slot) => SLOTS - 1 - slot);
  private readonly table = new Uint8Array(TABLE * TABLE * SECTIONS * 4);
  private readonly maps: { colour: RawTexture2DArray; detail: RawTexture2DArray; table: RawTexture };
  private readonly painted: { square: Square; levels: NonNullable<PaintedSquare['levels']> }[] = [];
  /** The drive check reads these as LandPlace values too. Keep their usual section keys and projection matrix. */
  private readonly places = new Map<number, LandPlace & { x: number; z: number; i: number; j: number }>();
  private readonly tintPosition = { x: 0, z: 0 };
  private painter: LandPainter | null = null;
  private nextId = 1; private turn = 0; private asked = 0; private disposed = false;
  private nextRetry = Infinity;
  /** The land on the Minimum level's ground. */
  readonly corners = new LandCorners({ coarse: COARSE, at: (section, i, j, coarse) => this.table[((wrap(j) + TABLE * (section - 1)) * TABLE + wrap(i)) * 4 + (coarse ? 1 : 0)]! });
  private readonly highways = new Map<number, Float32Array>();
  /** `highway` gives the middle of the road of a section, x and z in its own plan, some 20 m apart: lots keep off its verges. */
  constructor(private readonly scene: Scene, private readonly px: keyof typeof MAP_PX, private readonly start: () => LandPainter = startPainter, private readonly highway: (section: number) => ArrayLike<number> = () => []) {
    const { colour, detail } = MAP_PX[px], array = (name: string, size: number) => {
      const made = new RawTexture2DArray(null as unknown as ArrayBufferView, size, size, SLOTS, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
      made.name = name; made.wrapU = made.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE; made.anisotropicFilteringLevel = 8; return made;
    };
    const table = RawTexture.CreateRGBATexture(this.table, TABLE, TABLE * SECTIONS, scene, false, false, Constants.TEXTURE_NEAREST_SAMPLINGMODE);
    table.name = 'land-table'; table.wrapU = table.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    this.maps = { colour: array('land-colour', colour), detail: array('land-detail', detail), table };
  }
  /** Lays the land on these ground materials. Call it once for each, before they are first drawn. */
  on(...materials: readonly Material[]): void { for (const material of materials) { this.plugins.push(new LandPlugin(material, this.maps, this.state, MAP_PX[this.px])); waterOn(this.scene, material instanceof PBRMaterial ? 'ground' : 'corner', material); } }
  /** The same map on a hillside material that paints its own colour and lays its own snow (the interchanges' land-shader.ts). Its meshes need the land coordinates too. */
  onHill(material: Material): void { this.plugins.push(new LandPlugin(material, this.maps, this.state, MAP_PX[this.px], true)); waterOn(this.scene, 'hill', material); }
  /** Ground of a section is on screen: `place` says where in the section's plan a point of the race lies. */
  know(place: LandPlace): void {
    const previous = this.places.get(place.section);
    this.places.set(place.section, { section: place.section, m: place.m, x: 0, z: 0, i: previous?.i ?? NaN, j: previous?.j ?? NaN });
  }
  /** Goes up whenever a square is painted or given up. */
  version = 0;
  /** The painted colour (display values) at a place of the race's frame; null where the map is blank, not painted yet, or water. */
  colourAt(x: number, y: number, z: number): readonly [number, number, number] | null {
    for (const place of this.places.values()) { const p = onLand(place, x, y, z, this.tintPosition), tint = this.corners.tintAt(place.section, p.x / SQUARE_M, p.z / SQUARE_M); if (tint) return tint; }
    return null;
  }
  /** Actual vertical at the camera in the shared race frame. */
  setUp(up:Readonly<{x:number;y:number;z:number}>):void{this.state.up.x=up.x;this.state.up.y=up.y;this.state.up.z=up.z;}
  setLook(look: SceneryLook, timeS: number, wetness: number, dryCountry = false): void {
    const season = landSeason(look); this.state.spring = season === 'spring' ? 1 : 0; this.state.dry = dryCountry ? 1 : 0; this.state.time = timeS % 4096; this.state.wet = wetness;
    // The old season stays on the ground until each square is painted anew.
    if (season !== this.season) { this.season = season; for (const [key, square] of this.squares) if (square.slot >= 0) this.stale.add(key); this.missing = true; }
  }
  /** False for the two lowest graphics levels: two picture reads a pixel and no noise. */
  setRich(rich: boolean): void { if (this.state.rich === (rich ? 1 : 0)) return; this.state.rich = rich ? 1 : 0; for (const plugin of this.plugins) plugin.redraw(); }
  setAnisotropy(level: number): void { this.maps.colour.anisotropicFilteringLevel = level; this.maps.detail.anisotropicFilteringLevel = Math.min(4, level); }
  get diagnostics() { return { squares: this.squares.size, ready: [...this.squares.values()].filter(s => s.state === 'ready').length, asked: this.asked }; }

  /** Keeps the squares round the car. `focus` is its place in the race's frame. */
  update(focus: { x: number; y?: number; z: number }): void {
    if (this.disposed) return;
    this.corners.step(clock);
    // One a frame, and three when many wait: at the start of a drive, or after a jump along the road.
    for (let left = this.painted.length > 5 ? 3 : 1; left && this.painted.length; left--) { const { square, levels } = this.painted.shift()!; if (this.squares.get(square.key) === square) this.show(square, levels); }
    let moved = false;
    for (const at of this.places.values()) {
      onLand(at, focus.x, focus.y ?? 0, focus.z, at);
      const i = Math.floor(at.x / 128), j = Math.floor(at.z / 128);
      if (i !== at.i || j !== at.j) { moved = true; at.i = i; at.j = j; }
    }
    // Stationary drivers must recover missing paint too, but never hammer the
    // fetcher or replan every frame while a failed cell is cooling down.
    const now = this.nextRetry < Infinity ? clock() : 0;
    if (now >= this.nextRetry) { this.missing = true; this.nextRetry = Infinity; }
    if (!moved && (this.asked >= WAITING || !this.missing)) return;
    this.turn++;
    const wanted: { square: Square; distance: number }[] = [];
    for (const { section, x, z } of this.places.values()) for (const [size, reach] of REACH) {
      const side = SQUARE_M * size, away = (v: number, low: number) => Math.max(low - v, v - low - side, 0);
      for (let i = Math.floor((x - reach) / side); i <= Math.floor((x + reach) / side); i++) for (let j = Math.floor((z - reach) / side); j <= Math.floor((z + reach) / side); j++) {
        const distance = Math.hypot(away(x, i * side), away(z, j * side));
        if (distance > reach || !this.hasLand(section, i * side, j * side, side)) continue;
        const key = `${section}:${size}:${i}:${j}`;
        let square = this.squares.get(key);
        square ??= { key, section, size, i, j, slot: -1, state: 'asked', wanted: 0 };
        square.wanted = this.turn; wanted.push({ square, distance: distance + (size > 1 ? 400 : 0) });
      }
    }
    wanted.sort((a, b) => a.distance - b.distance); wanted.length = Math.min(wanted.length, SLOTS);
    const keep = new Set(wanted.map(w => w.square.key));
    // Blank replies return their slot immediately. A drive through unmapped
    // areas may never need makeRoom, so reclaim their keys when we move.
    if (moved) for (const [key, square] of this.squares) {
      if (square.state === 'blank' && !keep.has(key)) {
        this.squares.delete(key);
        this.stale.delete(key);
      }
    }
    this.missing = false;
    for (const { square } of wanted) {
      const retry = square.retryAt !== undefined;
      if (retry && square.retryAt! > now) { this.nextRetry = Math.min(this.nextRetry, square.retryAt!); continue; }
      const again = this.stale.has(square.key) && square.state === 'ready';
      if (this.squares.has(square.key) && !again && !retry) continue;
      if (this.asked >= WAITING) { this.missing = true; break; }
      if (again) { this.stale.delete(square.key); square.retryAt = undefined; this.request(square); continue; }
      if (!this.free.length) this.makeRoom(keep);
      if (!this.free.length) { this.missing = true; break; }
      square.slot = this.free.pop()!; square.state = 'asked'; square.retryAt = undefined; this.squares.set(square.key, square); this.request(square);
    }
  }
  private missing = true;
  private hasLand(section: number, x0: number, z0: number, side: number): boolean {
    const index = LAND_CELLS[RACE_SECTIONS[section - 1]?.leg.routeId ?? '']; if (!index) return false;
    for (let i = Math.floor(x0 / LAND_CELL_M); i * LAND_CELL_M < x0 + side; i++) for (let j = Math.floor(z0 / LAND_CELL_M); j * LAND_CELL_M < z0 + side; j++) if (index[`${i},${j}`]) return true;
    return false;
  }
  private request(square: Square): void {
    this.painter ??= this.start(); this.asked++;
    const { section, size, i, j } = square, { season } = this;
    this.painter.ask({ id: this.nextId++, section, size, i, j, px: this.px, season, highway: this.highwayOn(section, i, j, size) }, made => {
      this.asked--; this.missing = true;
      if (this.disposed || this.squares.get(square.key) !== square) return;
      if (made.retry) {
        square.retryAt = clock() + 1000; this.nextRetry = Math.min(this.nextRetry, square.retryAt);
        if (square.state === 'ready') this.stale.add(square.key);
        else { square.state = 'blank'; this.free.push(square.slot); square.slot = -1; }
        return;
      }
      // The season was changed while this was being painted.
      if (season !== this.season) this.stale.add(square.key);
      if (made.levels) this.painted.push({ square, levels: made.levels });
      else if (square.state === 'asked') { square.state = 'blank'; this.free.push(square.slot); square.slot = -1; }
    });
  }
  /** The highway where it crosses a square, as x and z in the section's plan. */
  private highwayOn(section: number, i: number, j: number, size: number): number[] {
    let line = this.highways.get(section); if (!line) this.highways.set(section, line = Float32Array.from(this.highway(section)));
    const side = SQUARE_M * size, x0 = i * side - 60, z0 = j * side - 60, x1 = x0 + side + 120, z1 = z0 + side + 120, out: number[] = [];
    for (let k = 0; k < line.length; k += 2) if (line[k]! > x0 && line[k]! < x1 && line[k + 1]! > z0 && line[k + 1]! < z1) out.push(line[k]!, line[k + 1]!);
    return out;
  }
  /** Gives up the square that has been out of reach for longest. */
  private makeRoom(keep: ReadonlySet<string>): void {
    let oldest: Square | null = null;
    for (const square of this.squares.values()) if (square.slot >= 0 && square.state === 'ready' && !keep.has(square.key) && (!oldest || square.wanted < oldest.wanted)) oldest = square;
    if (!oldest) return;
    this.squares.delete(oldest.key); this.stale.delete(oldest.key); this.free.push(oldest.slot); this.write(oldest, 0); this.corners.square(oldest.slot, oldest.section, oldest.i, oldest.j, oldest.size, null); this.version++;
  }
  private show(square: Square, levels: NonNullable<PaintedSquare['levels']>): void {
    const engine = this.scene.getEngine(), { colour, detail } = MAP_PX[this.px];
    uploadLayer(engine, this.maps.colour, square.slot, levels.colour, colour); uploadLayer(engine, this.maps.detail, square.slot, levels.detail, detail);
    square.state = 'ready'; this.write(square, square.slot + 1); this.version++;
    this.corners.square(square.slot, square.section, square.i, square.j, square.size, keepSquare(levels, square.size, MAP_PX[this.px].baked, MAP_PX[this.px].baked ? 1.1 : BAKED_LIGHT));
  }
  private write(square: Square, value: number): void {
    const { size, section } = square;
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) this.table[((wrap(square.j * size + b) + TABLE * (section - 1)) * TABLE + wrap(square.i * size + a)) * 4 + (size > 1 ? 1 : 0)] = value;
    this.maps.table.update(this.table);
  }
  dispose(): void { this.disposed = true; this.painter?.dispose(); this.maps.colour.dispose(); this.maps.detail.dispose(); this.maps.table.dispose(); }
}
