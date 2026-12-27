import {trials} from '../trials/pack-1'
import {artTexture} from './packed-texture'
import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import type {Scene} from '@babylonjs/core/scene';
import {lightPlainly} from './plain-light';
import {MATERIAL_ASSETS} from './material-assets';

export interface ScannedSurface {
 readonly material:PBRMaterial;
 readonly minimumMaterial:StandardMaterial;
 readonly textures:readonly Texture[];
 /** `rich`: the full material is drawn, and its relief and gloss pictures are fetched if they are not here yet. */
 setDetail:(normalMaps:boolean,anisotropy:number,rich?:boolean)=>void;
 dispose:()=>void;
}

/** Source maps retain their published physical width. Existing mesh UV units are
 * converted here; vehicle scale, geographic coordinates and colliders are untouched.
 * Without `rich` only the colour picture is fetched: the two lowest levels draw nothing else of it.
 * ARM channels are occlusion/red, roughness/green and metalness/blue, all linear.
 */
export function scannedSurface(scene:Scene,name:string,id:keyof typeof MATERIAL_ASSETS,metresPerUv:number,rich=true):ScannedSurface {
 const asset=MATERIAL_ASSETS[id],material=new PBRMaterial(name,scene),textures:Texture[]=[];let anisotropic=8,bumps=true,normal:Texture|null=null,arm:Texture|null=null,disposed=false;
 const map=(kind:'diffuse'|'normal'|'arm',ready?:(t:Texture)=>void)=>{
  const t:Texture=artTexture(asset[kind],scene,true,ready?()=>{if(!disposed)ready(t);}:null);
  t.name=`${name}-${kind}`;t.gammaSpace=kind==='diffuse';t.wrapU=Texture.WRAP_ADDRESSMODE;t.wrapV=Texture.WRAP_ADDRESSMODE;
  t.uScale=metresPerUv/asset.widthMetres;t.vScale=t.uScale;t.anisotropicFilteringLevel=anisotropic;textures.push(t);return t;
 };
 material.albedoColor=Color3.White();material.metallic=0;material.roughness=1;
 material.albedoTexture=map('diffuse');if(rich){material.bumpTexture=normal=map('normal');material.metallicTexture=arm=map('arm');}
 material.useRoughnessFromMetallicTextureAlpha=false;material.useRoughnessFromMetallicTextureGreen=true;
 material.useMetallnessFromMetallicTextureBlue=true;material.useAmbientOcclusionFromMetallicTextureRed=true;
 material.ambientTextureStrength=.8;material.enableSpecularAntiAliasing=true;
 const minimumMaterial=new StandardMaterial(`${name}-minimum-lit-diffuse`,scene);
 minimumMaterial.diffuseTexture=material.albedoTexture;minimumMaterial.diffuseColor=material.albedoColor;
 minimumMaterial.specularColor=Color3.Black();minimumMaterial.specularPower=48;minimumMaterial.disableLighting=false;lightPlainly(minimumMaterial,false,id==='forrest_ground_01'?.7:1);
 return {material,minimumMaterial,textures,setDetail:(normalMaps,anisotropy,full=true)=>{
  if(trials.textures==='a'&&anisotropy>=4&&anisotropy<=8)anisotropy=Math.min(12,scene.getEngine().getCaps().maxAnisotropy)
  bumps=normalMaps;anisotropic=anisotropy;
  // Laid on once they are here: a material waiting for a picture is not drawn at all.
  if(full&&!arm){normal=map('normal',t=>{if(bumps)material.bumpTexture=t;});arm=map('arm',t=>{material.metallicTexture=t;});}
  else if(normal?.isReady()||!normalMaps||rich)material.bumpTexture=normalMaps?normal:null;
  for(const t of textures)t.anisotropicFilteringLevel=anisotropy;},dispose:()=>{if(disposed)return;disposed=true;material.dispose();minimumMaterial.dispose();for(const t of textures)t.dispose();}};
}

/** World-projected material UVs for irregular shoulder width. They remain in
 * metres so one metre of gravel has the same scale on every bend and shoulder. */
export function groundUvMetres(positions:readonly number[]):number[]{
 const uv:number[]=[];for(let i=0;i<positions.length;i+=3)uv.push(positions[i]!,positions[i+2]!);return uv;
}
