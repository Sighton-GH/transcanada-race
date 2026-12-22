import {Color3} from '@babylonjs/core/Maths/math.color';
import {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Scene} from '@babylonjs/core/scene';
import type {ScannedSurface} from './surface-materials';

/** Weathered cast-in-place concrete (median and roadside barriers, bridge parapets).
 * Linear albedo about 0.36 (sRGB about 162), the usual range for aged grey concrete,
 * slightly warm; rough and non-metallic. Untextured, so it costs no downloads. */
export const CONCRETE_ALBEDO = Object.freeze({r: .36, g: .355, b: .34});

/** A flat-coloured surface with the same interface as a scanned one, so streamed meshes
 * can bind it the same way (full PBR, or the minimum-quality lit diffuse material). */
export function flatSurface(scene:Scene,name:string,albedo:Readonly<{r:number;g:number;b:number}>,roughness=.92):ScannedSurface {
 const material=new PBRMaterial(name,scene);
 material.albedoColor=new Color3(albedo.r,albedo.g,albedo.b);material.metallic=0;material.roughness=roughness;material.enableSpecularAntiAliasing=true;
 const minimumMaterial=new StandardMaterial(`${name}-minimum-lit-diffuse`,scene);
 minimumMaterial.diffuseColor=material.albedoColor;minimumMaterial.specularColor=Color3.Black();
 let disposed=false;
 return {material,minimumMaterial,textures:[],setDetail:()=>{},dispose:()=>{if(disposed)return;disposed=true;material.dispose();minimumMaterial.dispose();}};
}

export function concreteBarrierSurface(scene:Scene):ScannedSurface {
 return flatSurface(scene,'concrete-barrier',CONCRETE_ALBEDO);
}

/** Galvanised steel of median cable barriers and W-beam guardrail: a light, dull grey (linear
 * albedo about 0.5, weathered zinc) and fairly smooth. Untextured. */
export const GALVANISED_ALBEDO = Object.freeze({r: .5, g: .51, b: .52});
export function steelRailSurface(scene:Scene):ScannedSurface {
 return flatSurface(scene,'galvanised-steel-rail',GALVANISED_ALBEDO,.55);
}

/** Road sign backs, posts and cantilever poles: the same galvanised steel, drawn from
 * outside only (a sign back is a single plate behind the lettered face). */
export function galvanisedSignSurface(scene:Scene):ScannedSurface {
 const surface=flatSurface(scene,'road-sign-galvanised',GALVANISED_ALBEDO,.6);
 // Closed posts and arms, and panel backs that face away from the lettering: culling the far side
 // means a back can never show through its own sign face, whatever the depth buffer resolves.
 surface.material.backFaceCulling=true;surface.minimumMaterial.backFaceCulling=true;
 return surface;
}

/** Bridge decks, pier caps and columns: the same concrete, a little darker for shade and age. */
export function bridgeConcreteSurface(scene:Scene):ScannedSurface {
 return flatSurface(scene,'bridge-concrete',{r:CONCRETE_ALBEDO.r*.85,g:CONCRETE_ALBEDO.g*.85,b:CONCRETE_ALBEDO.b*.85});
}

/** River and sea water under bridges (linear albedo; smooth, so they reflect the sky as the
 * Howe Sound plane does). Silty is the grey-brown glacial silt of the lower Fraser; clear is a
 * dark green-brown stream; sea matches the Howe Sound water. */
export const WATER_ALBEDO = Object.freeze({
 silty:Object.freeze({r:.085,g:.08,b:.055}),
 clear:Object.freeze({r:.03,g:.06,b:.055}),
 sea:Object.freeze({r:.025,g:.12,b:.145}),
});
export function riverWaterSurfaces(scene:Scene):Record<keyof typeof WATER_ALBEDO,ScannedSurface> {
 return {silty:flatSurface(scene,'river-water-silty',WATER_ALBEDO.silty,.19),clear:flatSurface(scene,'river-water-clear',WATER_ALBEDO.clear,.19),sea:flatSurface(scene,'river-water-sea',WATER_ALBEDO.sea,.19)};
}

/** Walls and flat roofs of the OpenStreetMap buildings beside the road (src/world/roadside-buildings.ts):
 * a light weathered siding or stucco and a dark asphalt-shingle or membrane roof (linear albedo,
 * modelled; no facade or roof data is used). Drawn from both faces, so footprint winding never
 * hides a wall. */
export const BUILDING_WALL_ALBEDO = Object.freeze({r: .46, g: .43, b: .38});
export const BUILDING_ROOF_ALBEDO = Object.freeze({r: .075, g: .075, b: .08});
export function roadsideBuildingSurfaces(scene:Scene):{walls:ScannedSurface;roofs:ScannedSurface} {
 const walls=flatSurface(scene,'roadside-building-wall',BUILDING_WALL_ALBEDO,.9),roofs=flatSurface(scene,'roadside-building-roof',BUILDING_ROOF_ALBEDO,.85);
 for(const surface of [walls,roofs]){surface.material.backFaceCulling=false;surface.minimumMaterial.backFaceCulling=false;}
 return {walls,roofs};
}
