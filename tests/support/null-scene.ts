/** NullEngine scene helpers shared by development render checks (copied from world-streamed-render.test.ts). */
import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {Scene} from '@babylonjs/core/scene';
import {buildWorld} from '../../src/render/world';
import type {WorldVisual} from '../../src/render/world';
import type {QualityProfile} from '../../src/render/quality';
import type {WorldRoute} from '../../src/world/route';
import type {TerrainGrid} from '../../src/world/terrain';
// Tree instances are thin instances; the game registers this in src/render/renderer.ts.
import '@babylonjs/core/Meshes/thinInstanceMesh';
function context2dStub():CanvasRenderingContext2D{
 const target:object={
  createImageData:(width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  getImageData:(_x:number,_y:number,width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  measureText:()=>({width:0}),
 };
 return new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as CanvasRenderingContext2D;
}
function canvasStub(width=300,height=150):HTMLCanvasElement{
 const context=context2dStub(),target:object={width,height,style:{},getContext:(type:string)=>type==='2d'?context:null,toDataURL:()=>'',remove:()=>undefined};
 const canvas=new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as HTMLCanvasElement;
 Reflect.set(context,'canvas',canvas);return canvas;
}
function elementStub(tag:string):HTMLElement{
 const target:object={tagName:tag.toUpperCase(),style:{},width:1,height:1,naturalWidth:1,naturalHeight:1,complete:true,remove:()=>undefined,setAttribute:()=>undefined,appendChild:()=>undefined};
 return new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as HTMLElement;
}
export function installCanvasStubs(engine:NullEngine):()=>void{
 engine.createCanvas=(width,height)=>canvasStub(width,height) as unknown as ReturnType<NullEngine['createCanvas']>;
 const globalScope=globalThis as unknown as {document?:Document},original=globalScope.document;
 globalScope.document={createElement:(tag:string)=>tag.toLowerCase()==='canvas'?canvasStub():elementStub(tag),createElementNS:(_namespace:string,tag:string)=>tag.toLowerCase()==='canvas'?canvasStub():elementStub(tag)} as unknown as Document;
 return()=>{if(original===undefined)delete globalScope.document;else globalScope.document=original;};
}
export function nullScene():{engine:NullEngine;scene:Scene;restore:()=>void}{
 const engine=new NullEngine(),scene=new Scene(engine),restore=installCanvasStubs(engine);
 return {engine,scene,restore};
}
export function nullWorld(scene:Scene,route:WorldRoute,terrain:TerrainGrid,profile:QualityProfile,surfaceMode:'legacy'|'streamed'):WorldVisual{
 return buildWorld(scene,route,terrain,profile,surfaceMode);
}
