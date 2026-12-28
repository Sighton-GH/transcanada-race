import {trials as pack} from '../../trials/pack-6';
/**
 * How light becomes a picture: the curve from the scene's linear light to the display, as a camera's film or sensor has it.
 *
 * Before, this was Babylon's ACES curve with extra contrast and saturation on top. It is made for film stock that is
 * graded afterwards: leaves in the sun came out a glowing yellow-green, all of one hue, and everything in the shade close
 * to black. This curve keeps detail in the shade, lets bright things fade to white softly instead of turning a pure
 * colour first, and calms the greens, which no camera shows as strong as a paint box does.
 *
 * It takes the place of the curve inside Babylon's own include, so the finishing pass and, on the levels without one, the
 * materials themselves draw with the same curve. It needs one square root where the old way needed two matrices, a
 * power and three blends a pixel.
 */
import {ShaderStore} from '@babylonjs/core/Engines/shaderStore';
import {imageProcessingFunctions} from '@babylonjs/core/Shaders/ShadersInclude/imageProcessingFunctions';
import {imageProcessingFunctionsWGSL} from '@babylonjs/core/ShadersWGSL/ShadersInclude/imageProcessingFunctions';
import {toGlsl,toWgsl} from './shader-dialect';

/** Keep middle grey at 99/255. Sharing the numerator with the denominator makes
 * the curve approach white smoothly, preserving texture above the old cutoff of 7.4. */
// Anchor both curves at the same grey exposure. Larger toe coefficients
// lift dim surfaces at the expense of specular contrast.
export const FILM_CURVE=pack.film==='a'?[.29,.454] as const:
 pack.film==='b'?[.062,.306] as const:[.122,.345] as const;
/** Strength taken from full greens, given to every colour, and how much deeper the shade is than the light over the middle. */
export const LEAF_CALM=pack.film==='a'?.27:.18,
 FILM_RICH=pack.film==='a'?.075:.12,
 FILM_DEPTH=pack.film==='a'?.19:pack.film==='b'?.43:.3;
const n=(v:number)=>v.toFixed(4);
export const FILM=`
vec3 slFilm(vec3 light){
 float grey=dot(light,vec3(.2126,.7152,.0722));float most=max(light.y,.0001);
 float leaf=smoothstep(-.3,.1,(light.y-light.x)/most)*smoothstep(.3,.9,(light.y-light.z)/most);
 vec3 s=sqrt(max(mix(light,vec3(grey),${n(LEAF_CALM)}*leaf-${n(FILM_RICH)}),vec3(0.)));
 vec3 signal=s*(s+vec3(${n(FILM_CURVE[0])}));
 vec3 seen=signal/(signal+vec3(${n(FILM_CURVE[1])}));
 return mix(seen,seen*seen*(3.-2.*seen),${n(FILM_DEPTH)});
}
`;
/** The same sum outside a shader, 0 to 1, for one grey value (tests, and colours the page draws itself). */
export function filmTone(light:number):number{const s=Math.sqrt(Math.max(0,light));const signal=s*(s+FILM_CURVE[0]),y=signal/(signal+FILM_CURVE[1]);return y+(y*y*(3-2*y)-y)*FILM_DEPTH;}

/** The include with our curve in place of the ACES one. The curve already gives display values, so the step to them is left out. */
export function filmInclude(source:string,wgsl:boolean):string{
 const film=wgsl?toWgsl(FILM):toGlsl(FILM),colour=wgsl?'rgb':'result.rgb',swap=(text:string,from:string,to:string)=>{if(!text.includes(from))throw new Error('Babylon\'s image processing has changed: '+from);return text.replace(from,()=>to);};
 let s=source;
 s=swap(s,'#define CUSTOM_IMAGEPROCESSINGFUNCTIONS_DEFINITIONS',film+'#define CUSTOM_IMAGEPROCESSINGFUNCTIONS_DEFINITIONS');
 s=swap(s,`${colour}=ACESFitted(${colour});`,`${colour}=slFilm(${colour});`);
 const display=wgsl?'rgb=toGammaSpaceVec3(rgb);':'result.rgb=toGammaSpace(result.rgb);';
 return swap(s,display,`\n#if TONEMAPPING!=2\n${display}\n#endif\n`);
}
/** Puts the curve in for everything drawn from now on. Both shader languages, whichever is in use. */
export function installFilm():void{
 ShaderStore.IncludesShadersStore[imageProcessingFunctions.name]=filmInclude(imageProcessingFunctions.shader,false);
 ShaderStore.IncludesShadersStoreWGSL[imageProcessingFunctionsWGSL.name]=filmInclude(imageProcessingFunctionsWGSL.shader,true);
}
