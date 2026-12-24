/**
 * The look of land away from the road, worked out for every pixel from what stands there: height
 * above the sea, slope, aspect, climate, season and, where the map says so, lake, glacier, town,
 * field or wood. The hillsides of the streamed tiles (hillside.ts) and the far mountains
 * (far-terrain.ts) use the one shader, so a mountain keeps its look where one ends and the other
 * begins, and nothing is decided triangle by triangle.
 *
 * Forest thins out in a ragged line towards the tree line of its region (land-cover.ts), cliffs and
 * scree stand clear of trees, snow lies as snowCover (snow-line.ts) has it. One small noise texture,
 * read at four sizes that all repeat within LAND_PATTERN_M, gives crowns, stands, patches and rock.
 */
import {SceneLight} from './look/scene-light';
import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import {StandardMaterial} from '@babylonjs/core/Materials/standardMaterial';
import type {Material} from '@babylonjs/core/Materials/material';
import type {UniformBuffer} from '@babylonjs/core/Materials/uniformBuffer';
import type {BaseTexture} from '@babylonjs/core/Materials/Textures/baseTexture';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Texture} from '@babylonjs/core/Materials/Textures/texture';
import {Color3} from '@babylonjs/core/Maths/math.color';
import type {DirectionalLight} from '@babylonjs/core/Lights/directionalLight';
import type {Scene} from '@babylonjs/core/scene';
import {TREE_LINE_M,type LandLook} from '../world/land-cover';
import {SNOW_FADE_M,SNOW_LINE_M} from '../world/snow-line';

/** Everything the shader reads by place repeats within this distance, so the floating origin can wrap. */
export const LAND_PATTERN_M=16384;
/** Per vertex: height above the sea, then the shares of dry interior, wet interior and Rockies climate (the coast is the rest). */
export const LAND_PLACE='landPlace';
/** Per vertex: ice (+1) or water (-1), how far the map is known, wood (+1), open (0) or town (-1), and metres beside the pavement (LAND_FAR away from any road). */
export const LAND_COVER='landCover';
export const LAND_FAR=1e4;
/** Where the hillside takes over from the ground beside the road, metres from the pavement: ragged between these. */
export const LAND_JOIN_M:readonly [number,number]=[62,122];

export const LAND_NOISE_PX=256;
/** Red: broad noise. Green: another. Blue: lit crowns, 18 across. Alpha: beds of rock, lying flat. Tiles without a seam. */
export function hillNoisePixels(size=LAND_NOISE_PX):Uint8Array{
 const hash=(a:number,b:number,c:number)=>{const s=Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453;return s-Math.floor(s);};
 const value=(u:number,v:number,cu:number,cv:number,seed:number)=>{const x=u*cu,y=v*cv,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,a=fx*fx*(3-2*fx),b=fy*fy*(3-2*fy),h=(i:number,j:number)=>hash((ix+i)%cu,(iy+j)%cv,seed);return (h(0,0)*(1-a)+h(1,0)*a)*(1-b)+(h(0,1)*(1-a)+h(1,1)*a)*b;};
 const octaves=(u:number,v:number,cu:number,cv:number,seed:number,n:number)=>{let sum=0,w=.5,total=0;for(let k=0;k<n;k++){sum+=w*value(u,v,cu*2**k,cv*2**k,seed+k);total+=w;w*=.6;}return sum/total;};
 const out=new Uint8Array(size*size*4),CROWNS=18,planes=[0,1,3].map(()=>new Float32Array(size*size));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size,v=y/size,i=y*size+x;
  planes[0]![i]=octaves(u,v,6,6,1,5);planes[1]![i]=octaves(u,v,9,9,40,4);planes[2]![i]=octaves(u,v,4,26,80,4);
  const cu=u*CROWNS,cv=v*CROWNS;let best=0;
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++){const p=(Math.floor(cu)+a+CROWNS)%CROWNS,q=(Math.floor(cv)+b+CROWNS)%CROWNS,dx=cu-(Math.floor(cu)+a+.5+(hash(p,q,1)-.5)*.8),dy=cv-(Math.floor(cv)+b+.5+(hash(p,q,2)-.5)*.8),d=Math.hypot(dx,dy)/(.5+hash(p,q,3)*.35);if(d<1)best=Math.max(best,(1-d*d*.8)*(.7+hash(p,q,4)*.3));}
  out[i*4+2]=Math.round(best*255);
 }
 // Each noise is stretched over the whole range, so a threshold means the same share of land in all of them.
 planes.forEach((plane,k)=>{const order=Float32Array.from(plane).sort(),channel=[0,1,3][k]!;for(let i=0;i<plane.length;i++){let lo=0,hi=order.length;while(lo<hi){const m=lo+hi>>1;if(order[m]!<plane[i]!)lo=m+1;else hi=m;}out[i*4+channel]=Math.round(lo/order.length*255);}});
 return out;
}

type Rgb=readonly [number,number,number];
interface SeasonLook {/** Leafy trees, two tones, and how bare they stand. */leaf:Rgb;leaf2:Rgb;bare:number;/** Grass on the coast and in the dry interior. */grass:Rgb;dryGrass:Rgb;alpine:Rgb;/** Larches turn gold below the tree line in the Rockies. */larch:number}
const SEASON:Readonly<Record<LandLook,SeasonLook>>={
 spring:{leaf:[.07,.105,.032],leaf2:[.052,.088,.032],bare:.15,grass:[.075,.125,.035],dryGrass:[.14,.16,.075],alpine:[.115,.105,.065],larch:0},
 summer:{leaf:[.055,.088,.03],leaf2:[.045,.075,.028],bare:0,grass:[.085,.11,.042],dryGrass:[.225,.19,.105],alpine:[.09,.105,.05],larch:0},
 autumn:{leaf:[.27,.165,.034],leaf2:[.235,.095,.028],bare:.12,grass:[.115,.115,.05],dryGrass:[.23,.185,.1],alpine:[.15,.095,.05],larch:1},
 winter:{leaf:[.1,.085,.072],leaf2:[.085,.072,.065],bare:1,grass:[.12,.105,.065],dryGrass:[.19,.165,.11],alpine:[.13,.11,.08],larch:0},
 christmas:{leaf:[.1,.085,.072],leaf2:[.085,.072,.065],bare:1,grass:[.12,.105,.065],dryGrass:[.19,.165,.11],alpine:[.13,.11,.08],larch:0},
};

/** Forest seen from outside, by climate: coast, dry interior, wet interior, Rockies. */
const CONIFER:readonly Rgb[]=[[.034,.062,.034],[.062,.074,.038],[.032,.058,.036],[.04,.064,.044]];
/** Numbers shared by every land material of one scene. */
export class LandState {
 look:LandLook='summer';/** Where the route frame stands in the scene, wrapped. */x=0;z=0;/** The vertical at the camera, in the route frame. */up:{x:number;y:number;z:number}={x:0,y:1,z:0};/** The sky's light, for water. */sky:Rgb=[.5,.55,.6];
 setRoot(root:Readonly<{x:number;z:number}>):void{const wrap=(v:number)=>((v%LAND_PATTERN_M)+LAND_PATTERN_M)%LAND_PATTERN_M;this.x=wrap(-root.x);this.z=wrap(-root.z);}
}

/**
 * One source for both shading languages. `num x=`, `two x=`, `tri x=` and `quad x=` declare what never
 * changes, `Num`/`Tri` what does; `tex(at)` reads the noise.
 */
const translate=(source:string,wgsl:boolean):string=>{
 let s=source;
 if(wgsl)s=s.replace(/\bnum (\w+)=/g,'let $1: f32=').replace(/\btwo (\w+)=/g,'let $1: vec2f=').replace(/\btri (\w+)=/g,'let $1: vec3f=').replace(/\bquad (\w+)=/g,'let $1: vec4f=').replace(/\bNum (\w+)=/g,'var $1: f32=').replace(/\bTri (\w+)=/g,'var $1: vec3f=')
  .replace(/\bvec([234])\(/g,'vec$1f(').replace(/\btex\(/g,'textureSample(hillNoise,hillNoiseSampler,').replace(/\bdx\(/g,'dpdx(').replace(/\bdy\(/g,'dpdy(').replace(/\bu_(\w+)/g,'uniforms.$1').replace(/\bv_(\w+)/g,'fragmentInputs.$1').replace(/\beye\b/g,'scene.vEyePosition.xyz');
 else s=s.replace(/\bnum (?=\w+=)/g,'float ').replace(/\btwo (?=\w+=)/g,'vec2 ').replace(/\btri (?=\w+=)/g,'vec3 ').replace(/\bquad (?=\w+=)/g,'vec4 ').replace(/\bNum (?=\w+=)/g,'float ').replace(/\bTri (?=\w+=)/g,'vec3 ')
  .replace(/\btex\(/g,'texture2D(hillNoise,').replace(/\bdx\(/g,'dFdx(').replace(/\bdy\(/g,'dFdy(').replace(/\bu_(\w+)/g,'$1').replace(/\bv_(\w+)/g,'$1').replace(/\beye\b/g,'vEyePosition.xyz');
 return s;
};

const n=(v:number)=>{const t=String(+v.toFixed(5));return /[.e]/.test(t)?t:t+'.';};
/** Works out hillColour (linear), hillWater, hillSnow (what lies on open ground) and landRelief (metres) before anything is lit. */
const SURFACE=`
two at=v_vPositionW.xz+u_hillState.xy;num sea=v_vLandPlace.x;tri clime=v_vLandPlace.yzw;num coast=clamp(1.-clime.x-clime.y-clime.z,0.,1.);quad region=vec4(coast,clime);
quad broad=tex(at/4096.);quad stand=tex(at.yx/1024.);quad clump=tex(at/512.);quad crown=tex(at.yx/128.);quad fine=tex(at/16.);
tri facing=normalize(v_vNormalW);num level=clamp(dot(facing,u_landUp.xyz),0.,1.);num away=distance(v_vPositionW,eye);
num steep=1.-level+(stand.x-.5)*.1+(clump.x-.5)*.09;num sunny=-facing.z;
num beside=v_vLandCover.w;landKeep=smoothstep(${n(LAND_JOIN_M[0])},${n(LAND_JOIN_M[1])},beside+(crown.x-.5)*6.+(clump.y-.5)*34.);
num ice=v_vLandCover.x;num known=clamp(v_vLandCover.y,0.,1.);num wooded=v_vLandCover.z;
num treeLine=dot(region,${`vec4(${[TREE_LINE_M.coast,TREE_LINE_M.dry,TREE_LINE_M.wet,TREE_LINE_M.rockies].map(n).join(',')})`})+(broad.x-.5)*260.;
num thin=1.-smoothstep(treeLine-230.,treeLine+90.,sea+(stand.y-.5)*280.+(clump.x-.5)*170.+(crown.x-.5)*60.-sunny*70.);
num floorTop=dot(region,vec4(70.,400.,450.,1200.));
num wild=clamp(max(smoothstep(.012,.05,1.-level),smoothstep(floorTop,floorTop+150.,sea))+smoothstep(.42,.6,broad.y*.5+stand.x*.5),0.,1.);
num shade=smoothstep(.36,.62,(sea-560.)/950.-sunny*.55+(stand.x-.5)*.55+(clump.y-.5)*.45);
num openings=1.-smoothstep(.8,.9,stand.y*.75+broad.y*.25)*(1.-clime.x)*.75;
num rule=wild*mix(1.,shade,clime.x)*openings;
num mapped=mix(clamp(wooded+(clump.x-.5)*.5,0.,1.),clamp(wooded,0.,1.),.5);
num top=smoothstep(treeLine-140.,treeLine+240.,sea+(stand.x-.5)*300.+(clump.x-.5)*160.);
num firm=mix(.33,.12,top*dot(region,vec4(.75,.45,.9,1.)));num rocky=smoothstep(firm,firm+.13,steep-.07*known*clamp(wooded,0.,1.));
num trees=smoothstep(.3,.6,mix(rule,mapped,known)*thin*(1.-rocky)+(crown.y-.5)*.22);
num leafy=smoothstep(.6,.74,broad.y*.45+stand.y*.55)*(1.-smoothstep(-150.,250.,sea-dot(region,vec4(420.,900.,850.,1650.))))*mix(1.,.45,clime.x)*(1.-smoothstep(.14,.25,1.-level)*.5);
tri conifer=(u_landConifer.xyz*coast+u_landConifer2.xyz*clime.x+u_landConifer3.xyz*clime.y+u_landConifer4.xyz*clime.z)*(.72+.56*stand.x);
num larch=u_landLeaf2.w*clime.z*smoothstep(treeLine-420.,treeLine-140.,sea)*smoothstep(.45,.6,stand.y);
tri leaves=mix(u_landLeaf.xyz,u_landLeaf2.xyz,smoothstep(.35,.65,crown.x*.5+clump.y*.5));
tri canopy=mix(mix(conifer,vec3(.34,.21,.05),larch*.8),leaves*(.8+.4*crown.y),clamp(leafy,0.,1.));
num lit=(.5+.8*crown.z)*(.66+.52*clump.z)*(.8+.3*stand.z);
num under=1.-smoothstep(120.,190.,min(beside,away*1.4));tri litter=mix(vec3(.066,.066,.034),vec3(.046,.066,.028),smoothstep(.35,.65,clump.y*.5+fine.y*.5))*(.5+.8*fine.x);
tri grass=mix(u_landGrass.xyz,u_landDryGrass.xyz,clime.x*(1.-smoothstep(900.,1500.,sea)));
num high=smoothstep(treeLine-250.,treeLine+150.,sea);
tri turf=mix(grass,u_landAlpine.xyz,high)*(.62+.34*clump.x+.22*crown.y+.24*fine.x);
turfTown
tri sheer=abs(facing);num side=sheer.x/max(sheer.x+sheer.z,.001);num bedLift=sea+dot(at,vec2(.11,-.07))*0.;
quad beds=mix(tex(vec2(at.x,bedLift)/512.),tex(vec2(at.y,bedLift+90.)/512.),side);quad grit=mix(tex(vec2(at.x,sea)/128.),tex(vec2(at.y,sea)/128.),side);
num layered=clime.z*.85+clime.y*.4+clime.x*.35+.12;
num face=mix(beds.x*.5+grit.x*.32,beds.w*.52+grit.w*.3,layered)+fine.x*.18;
tri stone=(vec3(.135,.122,.104)*coast+vec3(.16,.125,.09)*clime.x+vec3(.15,.14,.124)*clime.y+vec3(.225,.21,.185)*clime.z)*(.42+1.02*face);
num loose=smoothstep(.13,.2,1.-level)*(1.-rocky)*smoothstep(treeLine-520.,treeLine-120.,sea+(clump.x-.5)*300.);
tri scree=stone*.35+(vec3(.16,.158,.15)*(1.-clime.z)+vec3(.24,.232,.218)*clime.z)*(.55+.3*crown.x);
tri bareLand=mix(mix(turf,scree,clamp(loose+top*dot(region,vec4(.55,.25,.65,.95)),0.,1.)),stone,rocky);
num snowLine=dot(region,u_landSnow);num lies=clamp((sea-snowLine)/${n(SNOW_FADE_M)}+.5+(stand.x*.5+clump.y*.5-.5)*.7,0.,1.);
num hold=1.-smoothstep(.4,.62,steep);num snow=lies*lies*(3.-2.*lies);
num glacier=smoothstep(.35,.65,ice+(clump.x-.5)*.4);
tri white=vec3(.8,.83,.88)*(.93+.07*crown.x);tri blueIce=mix(vec3(.5,.62,.7),vec3(.74,.79,.84),beds.x);
Tri land=mix(bareLand,mix(canopy*lit,litter,under),trees);
num onOpen=max(snow*hold,glacier*(.62+.38*snow)*(1.-rocky*.6));num onTrees=snow*mix(.38,.45,leafy)*smoothstep(.1,.95,crown.z*.55+clump.z*.45+.1);num snowed=mix(onTrees,onOpen*.86,under);
land=mix(land,mix(blueIce,white,clamp(snow+.35*clump.x,0.,1.)),mix(onOpen,snowed,trees));
hillWater=smoothstep(.42,.58,-ice+(crown.x-.5)*.06)*(1.-smoothstep(.02,.06,1.-level)*.9);
hillSnow=snow*hold;num frozen=hillWater*smoothstep(.55,.95,snow)*(1.-coast);
tri lake=mix(vec3(.02,.045,.055),vec3(.03,.13,.145),clamp(clime.z*1.1+clime.y*.35,0.,1.)*smoothstep(700.,1200.,sea));
hillColour=mix(mix(land,lake,hillWater),white,frozen);hillWater=hillWater*(1.-frozen);
landRelief=(mix(face*(4.+7.*top)+grit.x*(1.4+1.6*top)+fine.x*.4,mix(clump.z*7.+crown.z*4.5,fine.x*.35,under),trees)*(1.-snow*hold*.7*(1.-trees))+stand.x*10.*(1.-hillWater))*(1.-hillWater);
`;
/** Turns the lighting to the relief of crowns and rock; further off each pixel holds many of them and it fades by itself. */
const RELIEF=`
{tri px=dx(v_vPositionW);tri py=dy(v_vPositionW);tri r1=cross(py,normalW);tri r2=cross(normalW,px);num det=dot(px,r1);num span=max(length(px),length(py));num soft=1.-.88*smoothstep(.8,5.,span);
tri slopeOf=sign(det)*(dx(landRelief)*r1+dy(landRelief)*r2)*soft;normalW=normalize(abs(det)*normalW-clamp(slopeOf,vec3(-abs(det)*.7),vec3(abs(det)*.7)));}
`;

/** What every shader of the land is told of season, place and sky. */
/** What far water mirrors: sky from above the horizon rather than its glowing rim, as dark as the hour. `fog` is the haze at the horizon. */
export function waterSky(fog:Readonly<{r:number;g:number;b:number}>,sunUp:number):Rgb{
 const grey=fog.r*.25+fog.g*.6+fog.b*.15,day=Math.min(1,Math.max(0,(sunUp+.04)/.3)),lit=.3+.7*day,rim=.25+.3*day;
 return [.72,1.,1.26].map((c,i)=>(grey*c+([fog.r,fog.g,fog.b][i]!-grey*c)*rim)*lit) as unknown as Rgb;
}
/** How high the sun stands: the sine of its height, from the scene's light. */
/**
 * What the land's water mirrors now. With the shared light in the scene (look/scene-light.ts) the land is finished in its
 * measure, and so is this: brighter than the open sky by some of the haze over the horizon, since water is mostly seen flat, but not
 * by all of it, as hills stand round it; and close to the sky in colour, or a red dusk would turn a whole lake pink.
 */
export function skyInWater(scene:Scene):Rgb{
 const light=SceneLight.find(scene);if(!light)return waterSky(scene.fogColor,sunUpIn(scene));
 const {sky,haze}=light,seen=[0,1,2].map(i=>sky[i]!+(haze[i]!*.85-sky[i]!)*.35),bright=(c:readonly number[])=>c[0]!*.25+c[1]!*.6+c[2]!*.15,level=bright(seen)/Math.max(1e-6,bright(sky));
 return [0,1,2].map(i=>seen[i]!*.35+sky[i]!*level*.65) as unknown as Rgb;
}
export const sunUpIn=(scene:Scene):number=>{const sun=scene.getLightByName('sun') as DirectionalLight|null;return sun?.direction?-sun.direction.y/(sun.direction.length()||1):1;};
export const LAND_LOOK_UNIFORMS=['hillState','landUp','landSnow','landLeaf','landLeaf2','landConifer','landConifer2','landConifer3','landConifer4','landGrass','landDryGrass','landAlpine','landSky'] as const;
export function landLookUniforms(s:LandState,set:(name:string,a:number,b:number,c:number,d:number)=>void):void{
 const look=SEASON[s.look],line=s.look==='christmas'?{coast:-1e5,dry:-1e5,wet:-1e5,rockies:-1e5}:SNOW_LINE_M[s.look],four=(name:string,c:Rgb,w=0)=>set(name,c[0],c[1],c[2],w);
 set('hillState',s.x,s.z,0,0);set('landUp',s.up.x,s.up.y,s.up.z,0);set('landSnow',line.coast,line.dry,line.wet,line.rockies);
 four('landLeaf',look.leaf,look.bare);four('landLeaf2',look.leaf2,look.larch);CONIFER.forEach((c,i)=>four(i?`landConifer${i+1}`:'landConifer',c));four('landGrass',look.grass);four('landDryGrass',look.dryGrass);four('landAlpine',look.alpine);four('landSky',s.sky);
}

const SAMPLER='hillNoise';
class LandPlugin extends MaterialPluginBase {
 constructor(material:Material,private readonly state:LandState,private readonly noise:BaseTexture){super(material,'LandSurface',205,undefined,true,true);}
 override getClassName():string{return 'LandSurface';}
 override isCompatible(shaderLanguage:number):boolean{return shaderLanguage===0||shaderLanguage===1;}
 override getAttributes(attributes:string[]):void{attributes.push(LAND_PLACE,LAND_COVER);}
 override getSamplers(samplers:string[]):void{samplers.push(SAMPLER);}
 override getActiveTextures(textures:BaseTexture[]):void{textures.push(this.noise);}
 override hasTexture(texture:BaseTexture):boolean{return texture===this.noise;}
 override isReadyForSubMesh():boolean{return this.noise.isReady();}
 override getUniforms(){
  const names=LAND_LOOK_UNIFORMS;
  return {ubo:names.map(name=>({name,size:4,type:'vec4'})),fragment:names.map(name=>`uniform vec4 ${name};`).join('\n')+'\n'};
 }
 override bindForSubMesh(u:UniformBuffer):void{
  landLookUniforms(this.state,(name,a,b,c,d)=>u.updateFloat4(name,a,b,c,d));
  u.setTexture(SAMPLER,this.noise);
 }
 override getCustomCode(shaderType:string,shaderLanguage=0):{[pointName:string]:string}|null{
  const wgsl=shaderLanguage===1;
  if(shaderType==='vertex')return wgsl
   ?{CUSTOM_VERTEX_DEFINITIONS:`attribute ${LAND_PLACE}: vec4f;attribute ${LAND_COVER}: vec4f;\nvarying vLandPlace: vec4f;varying vLandCover: vec4f;\n`,CUSTOM_VERTEX_MAIN_END:`\nvertexOutputs.vLandPlace=vertexInputs.${LAND_PLACE};vertexOutputs.vLandCover=vertexInputs.${LAND_COVER};\n`}
   :{CUSTOM_VERTEX_DEFINITIONS:`attribute vec4 ${LAND_PLACE};attribute vec4 ${LAND_COVER};\nvarying vec4 vLandPlace;varying vec4 vLandCover;\n`,CUSTOM_VERTEX_MAIN_END:`\nvLandPlace=${LAND_PLACE};vLandCover=${LAND_COVER};\n`};
  if(shaderType!=='fragment')return null;
  const code=(source:string)=>translate(source,wgsl);
  const surface=SURFACE.replace('turfTown','num town=clamp(-wooded,0.,1.)*known;num roofs=smoothstep(.45,.6,crown.z*.5+clump.y*.5);tri settled=mix(turf*.8,vec3(.2,.19,.18)*(.6+.8*crown.y),roofs);\nsettled=mix(settled,canopy*lit,smoothstep(.42,.55,crown.x*.55+clump.z*.45)*(.35+.6*coast)*(1.-clime.x*.7));\n').replace('mix(mix(turf,scree','mix(mix(mix(turf,settled,town),scree');
  const v3=wgsl?'vec3f':'vec3';
  return {
   CUSTOM_FRAGMENT_DEFINITIONS:wgsl?`\nvar hillNoise: texture_2d<f32>;var hillNoiseSampler: sampler;\nvarying vLandPlace: vec4f;varying vLandCover: vec4f;\nvar<private> hillColour: vec3f=vec3f(0.);var<private> hillWater: f32=0.;var<private> hillSnow: f32=0.;var<private> landRelief: f32=0.;var<private> landKeep: f32=1.;\n`
    :`\nuniform sampler2D hillNoise;\nvarying vec4 vLandPlace;varying vec4 vLandCover;\nvec3 hillColour=vec3(0.);float hillWater=0.;float hillSnow=0.;float landRelief=0.;float landKeep=1.;\n`,
   CUSTOM_FRAGMENT_MAIN_BEGIN:`\n{${code(surface)}}\n`,
   // The standard material lights display values.
   CUSTOM_FRAGMENT_UPDATE_DIFFUSE:wgsl?`\nbaseColor=vec4f(pow(max(hillColour,vec3f(0.)),vec3f(1./2.2)),1.);\n`:`\nbaseColor=vec4(pow(max(hillColour,vec3(0.)),vec3(1./2.2)),1.);\n`,
   // Decided here, after the painted land (land-ground.ts) has had its say.
   CUSTOM_FRAGMENT_BEFORE_LIGHTS:`\nif(landKeep<.5){discard;}\n${code(RELIEF)}`,
   // Lakes and the sea mirror the sky the more, the flatter they are looked at.
   CUSTOM_FRAGMENT_BEFORE_FOG:code(`\n{num graze=pow(1.-clamp(dot(viewDirectionW,normalize(v_vNormalW)),0.,1.),3.);tri mirrored=mix(color.rgb,u_landSky.xyz*.92,.12+.8*graze);`)+(wgsl?`color=vec4f(mix(color.rgb,mirrored,hillWater),1.);}\n`:`color=vec4(mix(color.rgb,mirrored,hillWater),1.);}\n`).replaceAll('vec3(',`${v3}(`),
  };
 }
}

/** The land material and its noise: one of each for a scene. */
export function createLandMaterial(scene:Scene,name:string,state:LandState,noise:BaseTexture):StandardMaterial{
 const m=new StandardMaterial(name,scene);m.diffuseColor=Color3.White();m.specularColor=Color3.Black();m.ambientColor=new Color3(1,1,1);new LandPlugin(m,state,noise);return m;
}
export function createLandNoise(scene:Scene):RawTexture{
 const t=RawTexture.CreateRGBATexture(hillNoisePixels(),LAND_NOISE_PX,LAND_NOISE_PX,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);t.name='land-noise';t.wrapU=t.wrapV=Texture.WRAP_ADDRESSMODE;t.anisotropicFilteringLevel=8;return t;
}
