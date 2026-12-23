import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';

/**
 * Changes a roughness that varies while driving (the sea's shine, a road or a car drying out).
 *
 * Babylon's `roughness` setter marks the textures of every mesh drawn with the material as changed:
 * it searches the whole scene for them, and each one then rebuilds its shader's list of features
 * before it draws. That list only records whether a material has a roughness at all, never its value,
 * and the value itself is sent with every draw. So a number is replaced by another number in place,
 * and only the first one goes through the setter.
 */
export function setRoughness(material:Pick<PBRMaterial,'roughness'|'_roughness'>,value:number):void{
 if(!Number.isFinite(value))throw new Error('Invalid roughness');
 if(typeof material._roughness==='number')material._roughness=value;else material.roughness=value;
}
