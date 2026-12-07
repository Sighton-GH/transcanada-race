import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import type {Scene} from '@babylonjs/core/scene';
import {MATERIAL_ASSETS} from './material-assets';

export interface ScannedSurface {
 readonly material:PBRMaterial;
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
 return {material,textures,setDetail:(normalMaps,anisotropy)=>{material.bumpTexture=normalMaps?normal:null;for(const t of textures)t.anisotropicFilteringLevel=anisotropy;},dispose:()=>{material.dispose();for(const t of textures)t.dispose();}};
}

/** World-projected material UVs for irregular shoulder width. They remain in
 * metres so one metre of gravel has the same scale on every bend and shoulder. */
export function groundUvMetres(positions:readonly number[]):number[]{
 const uv:number[]=[];for(let i=0;i<positions.length;i+=3)uv.push(positions[i]!,positions[i+2]!);return uv;
}
