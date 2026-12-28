import {MaterialPluginBase} from '@babylonjs/core/Materials/materialPluginBase';
import type {Material} from '@babylonjs/core/Materials/material';
import type {ScannedSurface} from './surface-materials';
import {pack4} from '../trials/pack-4';
/** Keep seams anchored to the casting when the floating origin moves. */
class CastConcrete extends MaterialPluginBase{
 constructor(material:Material){super(material,'CastConcrete',165,undefined,true,true);}
 override isCompatible(language:number){return language===0||language===1;}
 override getCustomCode(stage:string,language=0):Record<string,string>|null{
   const gpu=language===1,varying=gpu?'varying castPoint: vec3f;':'varying vec3 castPoint;';
   if(stage==='vertex')return {CUSTOM_VERTEX_DEFINITIONS:varying,CUSTOM_VERTEX_MAIN_END:
     gpu?'vertexOutputs.castPoint=vertexInputs.position;':'castPoint=position;'};
   if(stage!=='fragment')return null;
   const p=gpu?'fragmentInputs.castPoint':'castPoint',f=gpu?'let ':'float ';
   const code=`{
    ${f}alongCast=${p}.x+.793*${p}.z;
    // Seams and runs of rain fade out before they get finer than a pixel, or they would crawl.
    ${f}grainCast=fwidth(alongCast);
    ${f}jointCast=abs(fract(alongCast*.2)-.5)*5.;${f}wideCast=max(.02,grainCast);
    ${f}wetCast=smoothstep(.62,.99,sin(alongCast*8.2+sin(alongCast*14.)+.17*${p}.y))*(1.-smoothstep(.06,.2,grainCast));
    surfaceAlbedo=surfaceAlbedo*(.94+.047*sin(1.9*alongCast)-.18*wetCast*(.6+.4*cos(${p}.y*2.7))-.32*(1.-smoothstep(.6*wideCast,1.6*wideCast,jointCast))*min(1.,.03/wideCast));
   }`;
   return {CUSTOM_FRAGMENT_DEFINITIONS:varying,CUSTOM_FRAGMENT_UPDATE_ALBEDO:code};
 }
}
/** Seams of the casting every five metres and the marks of rain below them; Minimum goes without. */
export function weatherConcrete(s:ScannedSurface){
 if(pack4.protection!=='a')return;
 new CastConcrete(s.material);
}
