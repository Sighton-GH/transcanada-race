import '@babylonjs/core/Meshes/thinInstanceMesh';
/**
 * The one material every building is drawn with, and its meshes. Walls, roofs, windows, doors and
 * signs are layers of two texture arrays (facade-textures.ts); the geometry says which
 * (src/world/facade-mesh.ts), so a street of different buildings is one draw call and no layer can
 * bleed into another. A material plugin does the mixing for both the full PBR material and the
 * Minimum preset's plain lit one, in WebGL 2 and WebGPU.
 */
import { lightPlainly } from './plain-light';
import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { Scene } from '@babylonjs/core/scene';
import type { FacadeMesh } from '../world/facade-mesh';
import { CLAD, CLAD_LAYERS, OPENING_LAYERS } from '../world/facade-layers';
import type { ScannedSurface } from './surface-materials';
import {roomGlow,roomsDefinitions} from './facade-rooms';
import { paintCladding, paintOpenings, type LayerArray } from './facade-textures';

/** Edge length of a layer: 1.2 cm a texel on a wall, half that detail when the drive starts on Minimum. */
export const FACADE_LAYER_PX = 256, FACADE_LAYER_PX_MINIMUM = 128;
export const FACADE_ATTRIBUTES = ['facadeCoords', 'facadeCodes', 'facadeTint'] as const;

/** How far a window or a door stands back from the wall. */
const REVEAL_M='.11';
/**
 * Windows and doors stand back in the wall without a triangle more: what is painted as glass is
 * looked up where the line of sight meets it that much deeper, and where the wall comes in between,
 * the side of the opening shows. The lintel's shade lies on the pane. Fades out where the depth would be under a pixel.
 */
const reveal=(wgsl:boolean)=>{
  const f=wgsl?'let ':'float ',v2=wgsl?'let ':'vec2 ',v3=wgsl?'let ':'vec3 ',v4=wgsl?'let ':'vec4 ',V2=wgsl?'vec2f':'vec2',V3=wgsl?'vec3f':'vec3',V4=wgsl?'vec4f':'vec4';
  const dx=wgsl?'dpdx':'dFdx',dy=wgsl?'dpdy':'dFdy',at=wgsl?'fragmentInputs.vPositionW':'vPositionW',eye=wgsl?'scene.vEyePosition.xyz':'vEyePosition.xyz',uv=wgsl?'coords.zw':'vFacadeCoords.zw';
  const look=(where:string)=>wgsl?`textureSample(facadeOpenings,facadeOpeningsSampler,${where},i32(first))`:`texture(facadeOpenings,vec3(${where},first))`;
  return `{${v3}px=${dx}(${at});${v3}py=${dy}(${at});${v2}ux=${dx}(${uv});${v2}uy=${dy}(${uv});${f}det=ux.x*uy.y-ux.y*uy.x;
${f}turned=(step(0.,det)*2.-1.)/max(abs(det),1e-12);${v3}along=(px*uy.y-py*ux.y)*turned;${v3}up=(py*ux.x-px*uy.x)*turned;
${v3}line=${at}-${eye};${v3}face=normalize(cross(px,py)+${V3}(0.,1e-12,0.));${f}away=length(line);
${v3}ray=line*(${REVEAL_M}/max(abs(dot(line,face)),.2*away));
${f}near=(1.-smoothstep(45.,110.,away))*step(1e-10,abs(det));
${v2}deeper=clamp(${V2}(dot(ray,along)/max(dot(along,along),.01),dot(ray,up)/max(dot(up,up),.01)),${V2}(-.12),${V2}(.12))*near;
${v4}pane=${look(`${uv}+deeper`)};${v4}above=${look(`${uv}+deeper+${V2}(.018,.05)*near`)};
${f}open=smoothstep(.52,.8,part.a);${f}side=open*(1.-smoothstep(.52,.8,pane.a));
${v3}behind=mix(pane.rgb*(1.-.5*near*(1.-smoothstep(.52,.8,above.a))),${V3}(.62,.6,.57)*(.5+.3*step(deeper.y,0.)),side);
part=${V4}(mix(part.rgb,behind,open*near),mix(part.a,.5,side*near));}`;
};
const GLSL_DEFINITIONS = `
varying vec4 vFacadeCoords;varying vec4 vFacadeCodes;varying vec4 vFacadeTint;
uniform highp sampler2DArray facadeCladding;uniform highp sampler2DArray facadeOpenings;
vec3 facadeAlbedo;float facadeGlass;vec3 facadeGlow;
float facadeHash(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
${roomsDefinitions(false)}`;
const GLSL_MAIN = (deep:boolean) => `
{vec4 codes=floor(vFacadeCodes*255.+.5);vec4 clad=texture(facadeCladding,vec3(vFacadeCoords.xy,codes.x));
float grime=texture(facadeCladding,vec3(vFacadeCoords.xy*.37,${CLAD.grime}.)).r-.5;
float litClass=floor(codes.w/16.),variants=codes.w-16.*litClass;vec3 cell=vec3(floor(vFacadeCoords.zw)+1.,codes.z+1.);
float pick=facadeHash(cell),first=codes.y+floor(pick*variants*.999);first=clamp(first,0.,${OPENING_LAYERS-1}.);vec4 part=texture(facadeOpenings,vec3(vFacadeCoords.zw,first));
${deep?reveal(false):''}
float cover=min(1.,part.a*1.99),glass=clamp(part.a*2.-1.,0.,1.);
float darkFrames=codes.y<7.&&codes.z>178.?.34:1.;part.rgb*=mix(darkFrames,1.,glass);
vec3 wall=clad.rgb*mix(vec3(.9),vFacadeTint.rgb,clad.a)*(1.+grime*.34);
facadeAlbedo=mix(wall,part.rgb*(1.+grime*.12*(1.-glass)),cover)*vFacadeTint.a;
// Weathered walls and gravel roofs send back half the light, not nearly all of it.
if(!(dot(facadeAlbedo,facadeAlbedo)>.0001)){facadeAlbedo=max(vFacadeTint.rgb,vec3(.22))*.45;}
facadeAlbedo*=1.-.36*smoothstep(.28,.75,dot(facadeAlbedo,vec3(.33)));
float snow=facadeState.z*smoothstep(.35,.7,vNormalW.y);facadeAlbedo=mix(facadeAlbedo,vec3(.9,.92,.95),snow*.92);
facadeGlass=glass*(1.-snow);
float on=facadeHash(cell+7.),share=litClass<.5?facadeState.y:litClass<1.5?.82:-1.;
vec2 pixel=fwidth(vFacadeCoords.zw);float farRooms=facadeState.x>0.&&share>0.?facadeFarness(pixel):0.;
vec3 rooms=facadeRoomLamp(on)*facadeRoomLight(on,share)*glass*(.3+1.25*part.rgb);
if(farRooms>0.){rooms=mix(rooms,facadeFarRooms(vFacadeCoords.zw,pixel,codes.z,share)*facadeBayLight(codes.y,variants),farRooms);}
facadeGlow=facadeState.x*(rooms+(abs(litClass-2.)<.5?cover*part.rgb*part.rgb*mix(.75,1.5,glass):vec3(0.)));}
`;
const WGSL_DEFINITIONS = `
varying vFacadeCoords: vec4f;varying vFacadeCodes: vec4f;varying vFacadeTint: vec4f;
var facadeCladdingSampler: sampler;var facadeCladding: texture_2d_array<f32>;var facadeOpeningsSampler: sampler;var facadeOpenings: texture_2d_array<f32>;
var<private> facadeAlbedo: vec3f;var<private> facadeGlass: f32;var<private> facadeGlow: vec3f;
fn facadeHash(q: vec3f)->f32 {var p=fract(q*vec3f(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
${roomsDefinitions(true)}`;
const WGSL_MAIN = (deep:boolean) => `
{let codes=floor(fragmentInputs.vFacadeCodes*255.+.5);let coords=fragmentInputs.vFacadeCoords;let wallTint=fragmentInputs.vFacadeTint;
let clad=textureSample(facadeCladding,facadeCladdingSampler,coords.xy,i32(codes.x));
let grime=textureSample(facadeCladding,facadeCladdingSampler,coords.xy*.37,${CLAD.grime}).r-.5;
let litClass=floor(codes.w/16.);let variants=codes.w-16.*litClass;let cell=vec3f(floor(coords.zw)+1.,codes.z+1.);
let first=clamp(codes.y+floor(facadeHash(cell)*variants*.999),0.,${OPENING_LAYERS-1}.);var part=textureSample(facadeOpenings,facadeOpeningsSampler,coords.zw,i32(first));
${deep?reveal(true):''}
let cover=min(1.,part.a*1.99);let glass=clamp(part.a*2.-1.,0.,1.);
let darkFrames=select(1.,.34,codes.y<7.&&codes.z>178.);part=vec4f(part.rgb*mix(darkFrames,1.,glass),part.a);
let wall=clad.rgb*mix(vec3f(.9),wallTint.rgb,clad.a)*(1.+grime*.34);
facadeAlbedo=mix(wall,part.rgb*(1.+grime*.12*(1.-glass)),cover)*wallTint.a;
if(!(dot(facadeAlbedo,facadeAlbedo)>.0001)){facadeAlbedo=max(wallTint.rgb,vec3f(.22))*.45;}
facadeAlbedo=facadeAlbedo*(1.-.36*smoothstep(.28,.75,dot(facadeAlbedo,vec3f(.33))));
let snow=uniforms.facadeState.z*smoothstep(.35,.7,fragmentInputs.vNormalW.y);facadeAlbedo=mix(facadeAlbedo,vec3f(.9,.92,.95),snow*.92);
facadeGlass=glass*(1.-snow);
let on=facadeHash(cell+7.);let share=select(select(-1.,.82,litClass<1.5),uniforms.facadeState.y,litClass<.5);
let pixel=fwidth(coords.zw);let farRooms=select(0.,facadeFarness(pixel),uniforms.facadeState.x>0.&&share>0.);
var rooms=facadeRoomLamp(on)*facadeRoomLight(on,share)*glass*(.3+1.25*part.rgb);
if(farRooms>0.){rooms=mix(rooms,facadeFarRooms(coords.zw,pixel,codes.z,share)*facadeBayLight(codes.y,variants),farRooms);}
facadeGlow=uniforms.facadeState.x*(rooms+select(vec3f(0.),cover*part.rgb*part.rgb*mix(.75,1.5,glass),abs(litClass-2.)<.5));}
`;

/** Shared state of both materials: how dark it is, how many rooms are lit, snow on the roofs. */
interface FacadeState { day:number; glow: number; rooms: number; snow: number }

class FacadePlugin extends MaterialPluginBase {
  constructor(material: Material, private readonly cladding: BaseTexture, private readonly openings: BaseTexture, private readonly state: FacadeState) { super(material, 'BuildingFacade', 200, undefined, true, true); }
  override getClassName(): string { return 'BuildingFacadePlugin'; }
  override isCompatible(shaderLanguage: number): boolean { return shaderLanguage === 0 || shaderLanguage === 1; }
  override getAttributes(attributes: string[]): void { attributes.push(...FACADE_ATTRIBUTES); }
  override getSamplers(samplers: string[]): void { samplers.push('facadeCladding', 'facadeOpenings'); }
  override getActiveTextures(textures: BaseTexture[]): void { textures.push(this.cladding, this.openings); }
  override hasTexture(texture: BaseTexture): boolean { return texture === this.cladding || texture === this.openings; }
  override isReadyForSubMesh(): boolean { return this.cladding.isReady() && this.openings.isReady(); }
  override getUniforms() { return { ubo: [{ name: 'facadeState', size: 4, type: 'vec4' }, { name: 'facadeFade', size: 4, type: 'vec4' }], fragment: 'uniform vec4 facadeState;uniform vec4 facadeFade;\n' }; }
  override bindForSubMesh(uniforms: UniformBuffer,scene:Scene,_engine:unknown,part:import('@babylonjs/core/Meshes/subMesh').SubMesh): void {
    // Small parts thin out over the last quarter of their reach: nothing springs into view.
    const mesh=part.getRenderingMesh(),range=mesh.metadata?.facadeRange as number|undefined;
    let fade=0;
    if(range&&scene.activeCamera){
      const centre=mesh.getBoundingInfo().boundingSphere.centerWorld,eye=scene.activeCamera.globalPosition;
      const t=Math.max(0,Math.min(1,(Math.hypot(centre.x-eye.x,centre.y-eye.y,centre.z-eye.z)/range-.76)/.24));
      fade=t*t*(3-2*t);
    }
    uniforms.updateFloat4('facadeState', this.state.glow, this.state.rooms, this.state.snow, this.state.day);uniforms.updateFloat4('facadeFade',fade,0,0,0);
    uniforms.setTexture('facadeCladding', this.cladding); uniforms.setTexture('facadeOpenings', this.openings);
  }
  override getCustomCode(shaderType: string, shaderLanguage = 0): { [pointName: string]: string } | null {
    const wgsl = shaderLanguage === 1, pbr = this._material instanceof PBRMaterial;
    if (shaderType === 'vertex') return wgsl
      ? { CUSTOM_VERTEX_DEFINITIONS: FACADE_ATTRIBUTES.map(a => `attribute ${a}: vec4f;`).join('') + '\nvarying vFacadeCoords: vec4f;varying vFacadeCodes: vec4f;varying vFacadeTint: vec4f;\n', CUSTOM_VERTEX_MAIN_END: '\nvertexOutputs.vFacadeCoords=vertexInputs.facadeCoords;vertexOutputs.vFacadeCodes=vertexInputs.facadeCodes;vertexOutputs.vFacadeTint=vertexInputs.facadeTint;\n' }
      : { CUSTOM_VERTEX_DEFINITIONS: FACADE_ATTRIBUTES.map(a => `attribute vec4 ${a};`).join('') + '\nvarying vec4 vFacadeCoords;varying vec4 vFacadeCodes;varying vec4 vFacadeTint;\n', CUSTOM_VERTEX_MAIN_END: '\nvFacadeCoords=facadeCoords;vFacadeCodes=facadeCodes;vFacadeTint=facadeTint;\n' };
    if (shaderType !== 'fragment') return null;
    const common = { CUSTOM_FRAGMENT_DEFINITIONS: wgsl ? WGSL_DEFINITIONS : GLSL_DEFINITIONS, CUSTOM_FRAGMENT_MAIN_BEGIN: wgsl ?
      WGSL_MAIN(pbr)+(pbr?'\nif(uniforms.facadeFade.x>fract(dot(floor(fragmentInputs.position.xy),vec2f(.75488,.56984)))){discard;}\n':'') :
      GLSL_MAIN(pbr)+(pbr?'\nif(facadeFade.x>fract(dot(floor(gl_FragCoord.xy),vec2(.75488,.56984))))discard;\n':'') };
    // Babylon clamps negative final radiance *after* this hook. An additive
    // floor alone can therefore still go to zero, and NaN survives addition.
    // Check the composed lighting before adding the separate window emission.
    const target=pbr?'finalColor':'color'
    const finish=wgsl?`
    {
     var wallResult=${target}.rgb;
     let power=dot(wallResult,vec3f(.2126,.7152,.0722));
     if(!(dot(facadeAlbedo,facadeAlbedo)<64.)){facadeAlbedo=vec3f(.22);}
     if(!(dot(facadeGlow,facadeGlow)<65504.)){facadeGlow=vec3f(0.);}
     if(!(dot(wallResult,wallResult)<4.29e9)){wallResult=vec3f(0.);}
     if(!(power>=0. && power<65504.)){wallResult=vec3f(0.);}
     let skyFloor=max(facadeAlbedo,vec3f(.09))*(uniforms.facadeState.w*.055);
     ${target}=vec4f(max(wallResult,skyFloor)+facadeGlow,${target}.a);
    }
    `:`
    {
     vec3 wallResult=${target}.rgb;
     float power=dot(wallResult,vec3(.2126,.7152,.0722));
     if(!(dot(facadeAlbedo,facadeAlbedo)<64.)){facadeAlbedo=vec3(.22);}
     if(!(dot(facadeGlow,facadeGlow)<65504.)){facadeGlow=vec3(0.);}
     if(!(dot(wallResult,wallResult)<4.29e9)){wallResult=vec3(0.);}
     if(!(power>=0. && power<65504.)){wallResult=vec3(0.);}
     vec3 skyFloor=max(facadeAlbedo,vec3(.09))*(facadeState.w*.055);
     ${target}.rgb=max(wallResult,skyFloor)+facadeGlow;
    }
    `
    if (pbr) return { ...common,
      CUSTOM_FRAGMENT_UPDATE_ALBEDO: wgsl ? '\nsurfaceAlbedo=toLinearSpaceVec3(facadeAlbedo);\n' : '\nsurfaceAlbedo=toLinearSpace(facadeAlbedo);\n',
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: '\nmetallicRoughness.g=mix(metallicRoughness.g,.1,facadeGlass);\n',
      CUSTOM_FRAGMENT_BEFORE_FOG: finish };
    return { ...common,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: wgsl ? '\nbaseColor=vec4f(facadeAlbedo,baseColor.a);\n' : '\nbaseColor.rgb=facadeAlbedo;\n',
      CUSTOM_FRAGMENT_BEFORE_FOG: finish };
  }
}

export interface FacadeSurface extends ScannedSurface {
  /** Sun height (sine of its elevation) and season: rooms light up at dusk, roofs whiten in winter and at Christmas. */
  setAmbience(sunY: number, season: string, rooms?: number): void;
  /** How much of the ground here is under snow in winter, 0..1 (src/world/snow-line.ts). */
  setSnow(share: number): void;
}

export function facadeSurface(scene: Scene, layerPx = FACADE_LAYER_PX): FacadeSurface {
  const array = (name: string, layers: LayerArray, mode: number) => {
    const t = new RawTexture2DArray(layers.data, layers.size, layers.size, layers.layers, Constants.TEXTUREFORMAT_RGBA, scene, true, false, Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
    t.name = name; t.wrapU = t.wrapV = mode; t.anisotropicFilteringLevel = 8; return t;
  };
  const cladding = array('building-cladding', paintCladding(layerPx), Constants.TEXTURE_WRAP_ADDRESSMODE), openings = array('building-openings', paintOpenings(layerPx), Constants.TEXTURE_WRAP_ADDRESSMODE);
  let here = 1;
  const state: FacadeState = { day:0, glow: 0, rooms: 0, snow: 0 }, material = new PBRMaterial('building-facades', scene), minimumMaterial = new StandardMaterial('building-facades-minimum-lit-diffuse', scene);
  material.albedoColor = Color3.White(); material.metallic = 0; material.roughness = .9; material.enableSpecularAntiAliasing = false;
  minimumMaterial.diffuseColor = Color3.White(); minimumMaterial.specularColor = Color3.Black(); lightPlainly(minimumMaterial);
  for (const m of [material, minimumMaterial]) new FacadePlugin(m, cladding, openings, state);
  let disposed = false;
  return {
    material, minimumMaterial, textures: [cladding, openings], missing: [],
    setDetail: (_normalMaps, anisotropy) => { cladding.anisotropicFilteringLevel = anisotropy; openings.anisotropicFilteringLevel = anisotropy; },
    setAmbience: (sunY, season, rooms = .52) => { if(!Number.isFinite(sunY))return;const night = Math.min(1, Math.max(0, (.09 - sunY) / .16)); state.day = Number.isFinite(sunY) ? 1-night : 0; state.rooms = (Number.isFinite(rooms)?rooms:.52) * night;
      state.glow = roomGlow(night); state.snow = season === 'christmas' ? 1 : season === 'winter' ? here : 0; },
    setSnow: share => { if(Number.isFinite(share))here = Math.min(1,Math.max(0,share)); },
    dispose: () => { if (disposed) return; disposed = true; material.dispose(); minimumMaterial.dispose(); cladding.dispose(); openings.dispose(); },
  };
}

/** Distance from the camera to a cell's centre beyond which its small parts are not drawn. */
export const FACADE_DETAIL_RANGES_M: readonly number[] = [0, 420, 700, 1000, 1400, 2000];

/** A corrupt normal must be rebuilt before normalization in either lighting path.
 * FacadeWriter uses clockwise front faces, so reverse the geometric cross product. */
export function recoverFacadeNormals({normals:n,positions:p,indices:ix}:Pick<FacadeMesh,'positions'|'normals'|'indices'>){
 for(let k=0;k<ix.length;k+=3){
  const a=ix[k],b=ix[k+1],c=ix[k+2]
  if((n[a*4]||n[a*4+1]||n[a*4+2])&&(n[b*4]||n[b*4+1]||n[b*4+2])&&(n[c*4]||n[c*4+1]||n[c*4+2]))continue
  const i=a*3,j=b*3,h=c*3
  const x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2]
  const u=p[h]-p[i],v=p[h+1]-p[i+1],w=p[h+2]-p[i+2]
  const nx=v*z-w*y,ny=w*x-u*z,nz=u*y-v*x,length=Math.hypot(nx,ny,nz)
  if(!Number.isFinite(length)||length<1e-9)continue
  for(let t=k;t<k+3;t++){
   const offset=ix[t]*4
   if(n[offset]||n[offset+1]||n[offset+2])continue
   n[offset]=Math.round(nx*127/length);n[offset+1]=Math.round(ny*127/length);n[offset+2]=Math.round(nz*127/length)
  }
 }
}
export function guardFacade(normals:Int8Array,tints:Uint8Array,codes?:Uint8Array){
  for(let i=0;i<normals.length;i+=4){
    if(codes){
      if(codes[i]>=CLAD_LAYERS)codes[i]=CLAD.plain
      const count=codes[i+3]&15
      if(codes[i+1]+Math.max(1,count)>OPENING_LAYERS){
        codes[i+1]=0
        codes[i+3]=49 // blank opening, never lit
      }
    }
    const length2=normals[i]**2+normals[i+1]**2+normals[i+2]**2
    if(!length2)normals[i+1]=127
    else if(length2<126**2||length2>128**2){
      const scale=127/Math.sqrt(length2)
      for(let j=i;j<i+3;j++)normals[j]=Math.round(normals[j]*scale)
    }
    if(!(tints[i]||tints[i+1]||tints[i+2]))tints[i]=tints[i+1]=tints[i+2]=155
    if(!tints[i+3])tints[i+3]=180
    else if(tints[i+3]<32)tints[i+3]=32
  }
}
/** Uploads one cell's buffers as they are. */
export function facadeMesh(scene: Scene, name: string, part: FacadeMesh): Mesh {
  const mesh = new Mesh(name, scene)
  try{uploadFacade(mesh,part);}catch(error){mesh.dispose();throw error}
  mesh.receiveShadows = true; mesh.isPickable = false; mesh.useVertexColors = false;
  return mesh;
}

function uploadFacade(mesh:Mesh,part:FacadeMesh){
  for(let i=0;i<part.coords.length;i++)if(!(Math.abs(part.coords[i])<1e7))part.coords[i]=0
  recoverFacadeNormals(part)
  guardFacade(part.normals,part.tints,part.codes)
  const engine=mesh.getScene().getEngine()
  const positions=new VertexBuffer(engine,part.positions,VertexBuffer.PositionKind,{updatable:false,size:3});
  mesh.setVerticesBuffer(positions);
  mesh.setVerticesBuffer(new VertexBuffer(engine, part.normals, VertexBuffer.NormalKind, { updatable: false, size: 4, type: VertexBuffer.BYTE, normalized: true }));
  mesh.setVerticesBuffer(new VertexBuffer(engine, part.coords, 'facadeCoords', { updatable: false, size: 4 }));
  mesh.setVerticesBuffer(new VertexBuffer(engine, part.codes, 'facadeCodes', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true }));
  mesh.setVerticesBuffer(new VertexBuffer(engine, part.tints, 'facadeTint', { updatable: false, size: 4, type: VertexBuffer.UNSIGNED_BYTE, normalized: true }));
  mesh.setIndices(part.indices, part.positions.length / 3);
}
