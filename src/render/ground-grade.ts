import type {PBRMaterial} from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type {Scene} from '@babylonjs/core/scene';

/**
 * Colour the scanned ground toward the Lower Mainland's roadside: moss, grass and needle
 * litter under the forest rather than bare sandy earth (photos of the Upper Levels Highway and
 * Highway 1 through the Fraser Valley). The scanned texture keeps its detail; only its tint
 * changes. Gravel shoulders are a little darker and cooler, like wet-coast crushed rock.
 */
export const GROUND_TINTS:Readonly<Record<string,readonly [number,number,number]>>={
 'coastal-earth':[0.4,0.55,0.36],
 gravel:[0.78,0.8,0.82],
};
export function gradeGround(scene:Scene){
 for(const [name,[r,g,b]] of Object.entries(GROUND_TINTS)){const m=scene.getMaterialByName(name) as PBRMaterial|null;if(m&&'albedoColor' in m)m.albedoColor.set(r,g,b);/* set, not replaced: the plain material of the Minimum level shares this colour */}
}
