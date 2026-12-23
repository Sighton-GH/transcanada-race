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
 setDetail:(normalMaps:boolean,anisotropy:number)=>void;
 dispose:()=>void;
}

/** Source maps retain their published physical width. Existing mesh UV units are
 * converted here; vehicle scale, geographic coordinates and colliders are untouched.
 * ARM channels are occlusion/red, roughness/green and metalness/blue, all linear.
 */
export function scannedSurface(scene:Scene,name:string,id:keyof typeof MATERIAL_ASSETS,metresPerUv:number):ScannedSurface {
 const asset=MATERIAL_ASSETS[id],material=new PBRMaterial(name,scene),textures:Texture[]=[];
 const map=(kind:'diffuse'|'normal'|'arm')=>{
  const t=new Texture(asset[kind],scene,false,true,Texture.TRILINEAR_SAMPLINGMODE);
  t.name=`${name}-${kind}`;t.gammaSpace=kind==='diffuse';t.wrapU=Texture.WRAP_ADDRESSMODE;t.wrapV=Texture.WRAP_ADDRESSMODE;
  t.uScale=metresPerUv/asset.widthMetres;t.vScale=t.uScale;t.anisotropicFilteringLevel=8;textures.push(t);return t;
 };
 material.albedoColor=Color3.White();material.metallic=0;material.roughness=1;
 material.albedoTexture=map('diffuse');const normal=map('normal');material.bumpTexture=normal;material.metallicTexture=map('arm');
 material.useRoughnessFromMetallicTextureAlpha=false;material.useRoughnessFromMetallicTextureGreen=true;
 material.useMetallnessFromMetallicTextureBlue=true;material.useAmbientOcclusionFromMetallicTextureRed=true;
 material.ambientTextureStrength=.8;material.enableSpecularAntiAliasing=true;
 const minimumMaterial=new StandardMaterial(`${name}-minimum-lit-diffuse`,scene);
 minimumMaterial.diffuseTexture=material.albedoTexture;minimumMaterial.diffuseColor=material.albedoColor;
 minimumMaterial.specularColor=Color3.Black();minimumMaterial.specularPower=48;minimumMaterial.disableLighting=false;lightPlainly(minimumMaterial,false,id==='forrest_ground_01'?.7:1);
 let disposed=false;
 return {material,minimumMaterial,textures,setDetail:(normalMaps,anisotropy)=>{material.bumpTexture=normalMaps?normal:null;for(const t of textures)t.anisotropicFilteringLevel=anisotropy;},dispose:()=>{if(disposed)return;disposed=true;material.dispose();minimumMaterial.dispose();for(const t of textures)t.dispose();}};
}

/** World-projected material UVs for irregular shoulder width. They remain in
 * metres so one metre of gravel has the same scale on every bend and shoulder. */
export function groundUvMetres(positions:readonly number[]):number[]{
 const uv:number[]=[];for(let i=0;i<positions.length;i+=3)uv.push(positions[i]!,positions[i+2]!);return uv;
}
