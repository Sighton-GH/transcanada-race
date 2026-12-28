/**
 * Lit rooms from afar, for the buildings by the road (facades.ts) and those further out (land-things.ts). Close by, each window is lit or dark
 * by a number of its own. Where a window is smaller than a pixel, that
 * number belongs to whichever window the middle of the pixel falls on: another one with each movement, and full light from a wall that is
 * mostly not lit glass. So from about three pixels a window on, windows are taken in blocks of 1, 2, 4 … along either way of the wall, as
 * large as a pixel or two. A block is lit if its first window is, so a light stays where it is as the wall comes nearer, and gives what the
 * windows of such a block give on average. Edges are as soft as a pixel is wide, and one size of block passes into the next.
 */
import {toWgsl} from './look/shader-dialect';
import {OPENING_LAYERS} from '../world/facade-layers';

/** Light of a whole bay with its room lit, beside that of a pane, by layer of openings (facade-textures.ts): the glass is only a part of it. */
export const BAY_LIGHT:readonly number[]=[0,.14,.19,.06,.24,.31,.2,.04,.03,.04,.39,.39,.27,.45,.01,0,.13,0,.06,.17,.13,.11,.08,.06,0,0,0,0,0,0];
/** A block is from half to twice this many pixels wide: smaller ones would flicker again, larger ones show as blocks. */
const BLOCK_PX='1.6';

export const ROOMS_DEFINITIONS=`
float facadeRoomNumber(float x,float y,float z){
 float a=fract(x*.1031);float b=fract(y*.1030);float c=fract(z*.0973);float d=a*(b+33.33)+b*(c+33.33)+c*(a+33.33);
 return fract((a+b+2.*d)*(c+d));
}
float facadeRoomLight(float on,float share){return step(on,share)*(.55+.6*fract(on*3.1));}
vec3 facadeRoomLamp(float on){return mix(mix(vec3(1.,.74,.44),vec3(1.,.9,.74),fract(on*7.3)),vec3(.62,.76,1.),step(.9,fract(on*13.7)));}
vec3 facadeBlock(float x,float y,float wide,float high,float seed,float share){
 float on=facadeRoomNumber(floor(x)*wide+8.,floor(y)*high+8.,seed+8.);return facadeRoomLamp(on)*facadeRoomLight(on,share);
}
vec3 facadeBlocks(vec2 at,vec2 pixel,vec2 level,float seed,float share){
 vec2 size=exp2(level);vec2 p=at/size;vec2 soft=clamp(pixel/size,vec2(.001),vec2(1.));vec2 low=floor(p-vec2(.5));
 vec2 t=clamp((p-low-vec2(1.))/soft+vec2(.5),vec2(0.),vec2(1.));
 vec3 below=mix(facadeBlock(low.x,low.y,size.x,size.y,seed,share),facadeBlock(low.x+1.,low.y,size.x,size.y,seed,share),t.x);
 vec3 above=mix(facadeBlock(low.x,low.y+1.,size.x,size.y,seed,share),facadeBlock(low.x+1.,low.y+1.,size.x,size.y,seed,share),t.x);
 return mix(below,above,t.y);
}
vec3 facadeFarRooms(vec2 at,vec2 pixel,float seed,float share){
 vec2 want=max(log2(max(pixel,vec2(.0001))*${BLOCK_PX}),vec2(0.));vec2 level=floor(want);vec2 t=smoothstep(vec2(.2),vec2(.8),want-level);
 vec3 fine=mix(facadeBlocks(at,pixel,level,seed,share),facadeBlocks(at,pixel,level+vec2(1.,0.),seed,share),t.x);
 vec3 rough=mix(facadeBlocks(at,pixel,level+vec2(0.,1.),seed,share),facadeBlocks(at,pixel,level+vec2(1.),seed,share),t.x);
 return mix(fine,rough,t.y);
}
/* How far a window is lost in its pixel: 0 at three pixels a window, 1 at one and a half. */
float facadeFarness(vec2 pixel){return smoothstep(.33,.66,max(pixel.x,pixel.y));}
`;
/** The functions alone, for the buildings further out (land-things.ts). */
export const roomFunctions=(wgsl:boolean):string=>wgsl?toWgsl(ROOMS_DEFINITIONS):ROOMS_DEFINITIONS;
/** How strongly rooms shine, by how dark it is (0 to 1). The eye opens nearly tenfold after dark (look/exposure.ts): a lit room stays yellow, not white. The same for every building near and far. */
export const roomGlow=(night:number):number=>night*(.5-.37*night);
/** Light of a pane that is drawn plain, without the picture of a window, beside `roomGlow`: that of the glass in those pictures. */
export const PLAIN_PANE=.45;
const numbers=BAY_LIGHT.map(n=>n.toFixed(2)).join(',');
/** `facadeBayLight(first,variants)`: of a set of openings, the mean of its first and its last. */
export const roomsDefinitions=(wgsl:boolean):string=>wgsl
 ?`var<private> facadeBays: array<f32,${OPENING_LAYERS}>=array<f32,${OPENING_LAYERS}>(${numbers});\nfn facadeBayLight(first: f32,variants: f32)->f32 {return .5*(facadeBays[i32(clamp(first,0.,${OPENING_LAYERS-1}.))]+facadeBays[i32(clamp(first+variants-1.,0.,${OPENING_LAYERS-1}.))]);}\n${roomFunctions(true)}`
 :`const float facadeBays[${OPENING_LAYERS}]=float[${OPENING_LAYERS}](${numbers});\nfloat facadeBayLight(float first,float variants){return .5*(facadeBays[int(clamp(first,0.,${OPENING_LAYERS-1}.))]+facadeBays[int(clamp(first+variants-1.,0.,${OPENING_LAYERS-1}.))]);}\n${roomFunctions(false)}`;
