import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { RoadFilm } from '../../vehicles/road-film';
import { toGlsl,toWgsl } from './shader-dialect';

export const finishes=new WeakMap<AbstractMesh,{u:number;film?:RoadFilm;speed:number;rain:number;time:number}>();
const uniforms=['filmLayer','filmRain'];
/** One palette column per skin. Glass, number plates and lamp columns never receive a coating. */
export class CarFilm extends MaterialPluginBase {
 constructor(m:Material,private readonly glass=false){super(m,glass?'GlassRain':'CarFilm',196);this.registerForExtraEvents=true;this._enable(true);}
 override isCompatible(language:number){return language===0||language===1;}
 override getUniforms(){
  const declaration=uniforms.map(n=>'uniform vec4 '+n+';').join('\n')+'\n';
  return {ubo:uniforms.map(name=>({name,size:4,type:'vec4'})),vertex:declaration,fragment:declaration};
 }
 override hardBindForSubMesh(...[u,,,sub]:Parameters<MaterialPluginBase['hardBindForSubMesh']>){
  const s=finishes.get(sub.getMesh()),f=this.glass?undefined:s?.film;
  const visible=s && (s.rain>.02||f&&(f.dirt>.001||f.snow>.001||f.bonnet>.001));
  u.updateFloat4('filmLayer',visible?s.u:-1,f?.dirt??0,f?.snow??0,f?.bonnet??0);
  if(this.glass&&!visible)u.updateFloat4('filmRain',0,0,0,0);
  if(visible)u.updateFloat4('filmRain',s.rain,s.rain>.02?s.time:0,s.rain>.02?s.speed:0,0);
 }
 override getCustomCode(stage:string,language=0):Record<string,string>|null{
  const wg=language===1,decl=wg?'\nvarying filmAt: vec4f;\n':'\nvarying vec4 filmAt;\n';
  if(this.glass&&stage==='vertex')return {CUSTOM_VERTEX_DEFINITIONS:decl,CUSTOM_VERTEX_MAIN_END:wg?
   '\nvertexOutputs.filmAt=vec4f(vertexInputs.position,-.5);\n':'\nfilmAt=vec4(position,-.5);\n'};
  if(stage==='vertex')return {CUSTOM_VERTEX_DEFINITIONS:decl,CUSTOM_VERTEX_MAIN_END:wg?
   '\nvertexOutputs.filmAt=vec4f(vertexInputs.position,select(-2.,vertexInputs.normal.y,abs(vertexInputs.uv.x-uniforms.filmLayer.x)<.001));\n':
   '\nfilmAt=vec4(position,abs(uv.x-filmLayer.x)<.001?normal.y:-2.);\n'};
  if(stage!=='fragment')return null;
  const code=`
  if(filmAt.w> -1.1&&filmLayer.x>=0.){
   float top=smoothstep(.32,.9,filmAt.w);
   float snow=mix(filmLayer.z,filmLayer.w,smoothstep(.5,1.25,filmAt.z))*top;
   float grime=filmLayer.y*(1.-smoothstep(-.35,.56,filmAt.y))*(1.-smoothstep(-2.,2.,filmAt.z)*.72);
   surfaceAlbedo=mix(surfaceAlbedo,vec3(.28,.234,.18),grime*.84);
   surfaceAlbedo=mix(surfaceAlbedo,vec3(.81,.855,.90),snow);
   if(filmRain.x>.02){
    vec2 cell=vec2(filmAt.x+filmAt.y,filmAt.z+filmRain.y*(1.+filmRain.z*.42))*vec2(69.,53./(1.+filmRain.z*.08));
    float jitter=fract(sin(dot(floor(cell),vec2(41.4,73.2)))*141.31);
    vec2 beads=fract(cell)-vec2(.28+.44*jitter,.72-.44*jitter);
    surfaceAlbedo=surfaceAlbedo+vec3(.12)*filmRain.x*(1.-smoothstep(.04,.16,length(beads)));
   }
  }
  `;
  return {CUSTOM_FRAGMENT_DEFINITIONS:decl,CUSTOM_FRAGMENT_UPDATE_ALBEDO:wg?toWgsl(code,{uniforms,varyings:['filmAt']}):toGlsl(code)};
 }
}
