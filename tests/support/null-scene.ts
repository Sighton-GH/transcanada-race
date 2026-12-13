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
/**
 * Canvas 2D stand-in that records path drawing as SVG, so the software rasteriser
 * (scene-raster.ts, prepareCardTextures) can draw alpha-tested foliage cards with the
 * textures the game actually paints. Only the calls the procedural textures use are
 * recorded (paths with lines and quadratic curves, fill, stroke, fillRect, clearRect,
 * drawImage of another recorded canvas, scale/translate, destination-out); anything
 * else is a no-op as before.
 */
type Affine=[number,number,number,number,number,number];
interface CanvasRecord {svg(defs:string[],ids:{n:number}):string;readonly width:number;readonly height:number}
const recordedCanvases=new WeakMap<object,CanvasRecord>();
/** The recording of a stub canvas (or its 2D context), if it has one. */
export function canvasRecording(canvasOrContext:unknown):CanvasRecord|undefined{return typeof canvasOrContext==='object'&&canvasOrContext!==null?recordedCanvases.get(canvasOrContext):undefined;}
function svgColour(style:unknown):{colour:string;alpha:number}{
 const text=String(style??'#000').trim();let m=/^rgba?\(([^)]+)\)$/i.exec(text);
 if(m){const v=m[1]!.split(',').map(Number);return {colour:`rgb(${Math.round(v[0]!)},${Math.round(v[1]!)},${Math.round(v[2]!)})`,alpha:v.length>3?v[3]!:1};}
 m=/^#([0-9a-f]{6})$/i.exec(text);if(m)return {colour:`#${m[1]}`,alpha:1};
 m=/^#([0-9a-f]{3})$/i.exec(text);if(m)return {colour:`#${m[1]}`,alpha:1};
 return {colour:'#000',alpha:1};
}
function recordingContext(canvas:{width:number;height:number}):object{
 interface State {fillStyle:unknown;strokeStyle:unknown;lineWidth:number;lineCap:string;lineJoin:string;globalCompositeOperation:string;globalAlpha:number;m:Affine}
 let state:State={fillStyle:'#000',strokeStyle:'#000',lineWidth:1,lineCap:'butt',lineJoin:'miter',globalCompositeOperation:'source-over',globalAlpha:1,m:[1,0,0,1,0,0]};
 const stack:State[]=[];
 // ops: drawn elements; an `erase` op holds black shapes that mask out everything before it.
 type Op={kind:'draw';svg:(defs:string[],ids:{n:number})=>string}|{kind:'erase';svg:string};
 let ops:Op[]=[];let path='';
 const pt=(x:number,y:number)=>{const m=state.m;return `${(m[0]*x+m[2]*y+m[4]).toFixed(3)} ${(m[1]*x+m[3]*y+m[5]).toFixed(3)}`;};
 const scaleOf=()=>Math.sqrt(Math.abs(state.m[0]*state.m[3]-state.m[1]*state.m[2]));
 const multiply=(n:Affine)=>{const m=state.m;state.m=[m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];};
 const emit=(shape:string,paint:'fill'|'stroke')=>{
  const {colour,alpha}=svgColour(paint==='fill'?state.fillStyle:state.strokeStyle),a=alpha*state.globalAlpha;
  const attrs=paint==='fill'?`fill="${colour}" fill-opacity="${a}"`:`fill="none" stroke="${colour}" stroke-opacity="${a}" stroke-width="${(state.lineWidth*scaleOf()).toFixed(3)}" stroke-linecap="${state.lineCap}" stroke-linejoin="${state.lineJoin}"`;
  if(state.globalCompositeOperation==='destination-out'){
   const black=paint==='fill'?`fill="black" fill-opacity="${a}"`:attrs.replace(/stroke="[^"]*"/,'stroke="black"').replace(/stroke-opacity="[^"]*"/,`stroke-opacity="${a}"`);
   ops.push({kind:'erase',svg:shape.replace('/>',` ${black}/>`)});
  }else{const element=shape.replace('/>',` ${attrs}/>`);ops.push({kind:'draw',svg:()=>element});}
 };
 const record:CanvasRecord={
  get width(){return canvas.width;},get height(){return canvas.height;},
  svg(defs,ids){
   // Consecutive erases become one mask over everything drawn before them.
   let body='',erase:string[]=[];
   const flush=()=>{if(!erase.length)return;const id=`m${ids.n++}`;defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${canvas.width}" height="${canvas.height}"><rect x="0" y="0" width="${canvas.width}" height="${canvas.height}" fill="white"/>${erase.join('')}</mask>`);body=`<g mask="url(#${id})">${body}</g>`;erase=[];};
   for(const op of ops){if(op.kind==='erase')erase.push(op.svg);else{flush();body+=op.svg(defs,ids);}}
   flush();return body;
  },
 };
 const target={
  canvas,
  get fillStyle(){return state.fillStyle;},set fillStyle(v:unknown){state.fillStyle=v;},
  get strokeStyle(){return state.strokeStyle;},set strokeStyle(v:unknown){state.strokeStyle=v;},
  get lineWidth(){return state.lineWidth;},set lineWidth(v:number){state.lineWidth=v;},
  get lineCap(){return state.lineCap;},set lineCap(v:string){state.lineCap=v;},
  get lineJoin(){return state.lineJoin;},set lineJoin(v:string){state.lineJoin=v;},
  get globalAlpha(){return state.globalAlpha;},set globalAlpha(v:number){state.globalAlpha=v;},
  get globalCompositeOperation(){return state.globalCompositeOperation;},set globalCompositeOperation(v:string){state.globalCompositeOperation=v;},
  save:()=>{stack.push({...state,m:[...state.m] as Affine});},
  restore:()=>{state=stack.pop()??state;},
  scale:(x:number,y:number)=>multiply([x,0,0,y,0,0]),
  translate:(x:number,y:number)=>multiply([1,0,0,1,x,y]),
  rotate:(a:number)=>multiply([Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),0,0]),
  setTransform:(a:number,b:number,c:number,d:number,e:number,f:number)=>{state.m=[a,b,c,d,e,f];},
  beginPath:()=>{path='';},
  moveTo:(x:number,y:number)=>{path+=`M${pt(x,y)} `;},
  lineTo:(x:number,y:number)=>{path+=`L${pt(x,y)} `;},
  quadraticCurveTo:(cx:number,cy:number,x:number,y:number)=>{path+=`Q${pt(cx,cy)} ${pt(x,y)} `;},
  bezierCurveTo:(ax:number,ay:number,bx:number,by:number,x:number,y:number)=>{path+=`C${pt(ax,ay)} ${pt(bx,by)} ${pt(x,y)} `;},
  rect:(x:number,y:number,w:number,h:number)=>{path+=`M${pt(x,y)} L${pt(x+w,y)} L${pt(x+w,y+h)} L${pt(x,y+h)} Z `;},
  closePath:()=>{path+='Z ';},
  fill:()=>{if(path)emit(`<path d="${path.trim()}"/>`,'fill');},
  stroke:()=>{if(path)emit(`<path d="${path.trim()}"/>`,'stroke');},
  fillRect:(x:number,y:number,w:number,h:number)=>emit(`<path d="M${pt(x,y)} L${pt(x+w,y)} L${pt(x+w,y+h)} L${pt(x,y+h)} Z"/>`,'fill'),
  clearRect:(x:number,y:number,w:number,h:number)=>{
   if(x<=0&&y<=0&&state.m[0]===1&&state.m[3]===1&&state.m[4]===0&&state.m[5]===0&&x+w>=canvas.width&&y+h>=canvas.height){ops=[];return;}
   ops.push({kind:'erase',svg:`<path d="M${pt(x,y)} L${pt(x+w,y)} L${pt(x+w,y+h)} L${pt(x,y+h)} Z" fill="black"/>`});
  },
  drawImage:(image:unknown,...args:number[])=>{
   const source=canvasRecording(image);if(!source)return;
   const [dx,dy,dw,dh]=args.length>=8?args.slice(4):args.length>=4?args:[args[0]??0,args[1]??0,source.width,source.height];
   const m=state.m,sx=(dw??source.width)/source.width,sy=(dh??source.height)/source.height;
   const matrix=`matrix(${m[0]*sx} ${m[1]*sx} ${m[2]*sy} ${m[3]*sy} ${m[0]*(dx??0)+m[2]*(dy??0)+m[4]} ${m[1]*(dx??0)+m[3]*(dy??0)+m[5]})`;
   ops.push({kind:'draw',svg:(defs,ids)=>`<g transform="${matrix}" opacity="${state.globalAlpha}">${source.svg(defs,ids)}</g>`});
  },
  createImageData:(width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  getImageData:(_x:number,_y:number,width:number,height:number)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  measureText:()=>({width:0}),
 };
 recordedCanvases.set(target,record);recordedCanvases.set(canvas,record);
 return target;
}
function context2dStub(canvas:{width:number;height:number}):CanvasRenderingContext2D{
 const target=recordingContext(canvas);
 const context=new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as CanvasRenderingContext2D;
 recordedCanvases.set(context,canvasRecording(target)!);
 return context;
}
function canvasStub(width=300,height=150):HTMLCanvasElement{
 const target:{width:number;height:number}&Record<string,unknown>={width,height,style:{},toDataURL:()=>'',remove:()=>undefined},context=context2dStub(target);target.getContext=(type:string)=>type==='2d'?context:null;
 const canvas=new Proxy(target,{
  get:(object,property)=>{
   if(Reflect.has(object,property))return Reflect.get(object,property);
   if(property===Symbol.toPrimitive)return undefined;
   const noop=()=>undefined;Reflect.set(object,property,noop);return noop;
  },
  set:(object,property,value)=>{Reflect.set(object,property,value);return true;},
 }) as unknown as HTMLCanvasElement;
 Reflect.set(context,'canvas',canvas);const record=canvasRecording(context);if(record)recordedCanvases.set(canvas,record);return canvas;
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
