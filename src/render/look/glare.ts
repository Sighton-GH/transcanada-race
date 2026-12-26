/**
 * What glows. Bloom spreads the light of the brightest things over what is round them, as a lens and an eye do with a
 * lamp at night. Babylon takes everything above a fixed brightness for such a thing, at its full strength. In a low sun a
 * white truck stands above it, and wore a halo over the grass behind it.
 *
 * Paint can't be brighter than white in the light of the hour. So only what is brighter than that glows, by as much as it
 * is: the sun and its glints, and lamps, which by night are the only bright things there are.
 */
import {ShaderStore} from '@babylonjs/core/Engines/shaderStore';
import '@babylonjs/core/Shaders/extractHighlights.fragment';
import '@babylonjs/core/ShadersWGSL/extractHighlights.fragment';

type Light=readonly [number,number,number];
/** Room above white for light that shines off a car or wet road sideways. */
const OVER_WHITE=1.3;
/** At night: over what headlamps make of a white wall close by, and under a tail lamp. */
const NIGHT_FLOOR=.45;
/** The light of a thing from which on it glows, by the light of sun and sky on white, and the share of that light that comes in (in a tunnel little does). */
export function glareFrom(sun:Light,sky:Light,open=1):number{
 const white=Math.max(...sun.map((v,i)=>v+sky[i]!));return Math.max(NIGHT_FLOOR,OVER_WHITE*white*(.3+.7*Math.min(1,Math.max(0,open))));
}
/** How much of a thing's light spreads. */
export function glareOf(light:Light,from:number):number{const most=Math.max(...light);return most>from?Math.min(most-from,GLARE_MOST)/most:0;}
/** No single glint counts for more: one pixel of the sun in chrome lit up the whole car. */
export const GLARE_MOST=6;
/** Babylon's pass, with `threshold` as the light that glows from. It reads by the strongest colour: a red lamp is as much a lamp as a white one. */
export function installGlare():void{
 const most='max(max(LIGHT.r,LIGHT.g),LIGHT.b)',share=(threshold:string,light:string)=>`min(max(0.,${most.replaceAll('LIGHT',light)}-${threshold}),${GLARE_MOST.toFixed(1)})/max(${most.replaceAll('LIGHT',light)},.0001)`;
 ShaderStore.ShadersStore['extractHighlightsPixelShader']=`varying vec2 vUV;uniform sampler2D textureSampler;uniform float threshold;uniform float exposure;
#define CUSTOM_FRAGMENT_DEFINITIONS
void main(void){vec4 light=texture2D(textureSampler,vUV);gl_FragColor=vec4(light.rgb*(${share('threshold','light')}),light.a);}`;
 ShaderStore.ShadersStoreWGSL['extractHighlightsPixelShader']=`varying vUV: vec2f;var textureSamplerSampler: sampler;var textureSampler: texture_2d<f32>;uniform threshold: f32;uniform exposure: f32;
#define CUSTOM_FRAGMENT_DEFINITIONS
@fragment
fn main(input: FragmentInputs)->FragmentOutputs {let light=textureSample(textureSampler,textureSamplerSampler,input.vUV);fragmentOutputs.color=vec4f(light.rgb*(${share('uniforms.threshold','light')}),light.a);}`;
}
/** What Babylon's own setting has to be for the shader to get this number: it raises it to a power on the way. */
export const glareSetting=(from:number):number=>Math.pow(from,2.2);
