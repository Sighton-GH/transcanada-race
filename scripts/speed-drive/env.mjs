/* eslint-disable */
// Browser stand-in for CPU-only benchmarks: happy-dom + a counting WebGL2 mock. No GPU, no pixels.
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';
const ROOT=new URL('../../',import.meta.url).pathname.replace(/\/$/,'');
const require=createRequire(ROOT+'/package.json');
const {Window}=await import(require.resolve('happy-dom'));
export const counts={};
export const reset=()=>{for(const k in counts)counts[k]=0;};
const native=globalThis.performance;
const win=new Window({url:'http://localhost/?diagnostics&'+(process.env.QS??''),width:1920,height:1080});
const LEGS=JSON.parse(readFileSync(ROOT+'/tools/legs/highway-1-legs.json','utf8')).legs.map(l=>({prefix:l.servedAt,folder:l.world})).sort((a,b)=>b.prefix.length-a.prefix.length);
globalThis.fetch=async input=>{
 const p=String(input?.url??input).replace(/^https?:\/\/[^/]+/,'').split('?')[0];let f=null;
 if(p.startsWith('/world/')){const m=LEGS.find(l=>p.startsWith(l.prefix));if(m)f=join(ROOT,m.folder,p.slice(m.prefix.length));}
 if(!f||!existsSync(f))f=join(ROOT,'public',p);
 if(!existsSync(f))return new Response('',{status:404});
 return new Response(Uint8Array.from(readFileSync(f)));
};
for(const k of ['document','location','HTMLElement','HTMLCanvasElement','HTMLInputElement','HTMLSelectElement','HTMLButtonElement','Element','Node','Event','KeyboardEvent','MouseEvent','PointerEvent','CustomEvent','localStorage','getComputedStyle','MutationObserver','DOMParser','XMLHttpRequest','HTMLDialogElement','HTMLImageElement'])if(win[k]!==undefined)Object.defineProperty(globalThis,k,{value:typeof win[k]==='function'&&k==='getComputedStyle'?win[k].bind(win):win[k],configurable:true,writable:true});
Object.defineProperty(globalThis,'navigator',{value:win.navigator,configurable:true});
globalThis.window=globalThis;globalThis.self=globalThis;
globalThis.addEventListener=win.addEventListener.bind(win);globalThis.removeEventListener=win.removeEventListener.bind(win);globalThis.dispatchEvent=win.dispatchEvent.bind(win);
globalThis.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
globalThis.devicePixelRatio=1;globalThis.innerWidth=1920;globalThis.innerHeight=1080;
let raf=0;const rafs=new Map();
globalThis.requestAnimationFrame=f=>{const id=++raf;rafs.set(id,setTimeout(()=>{rafs.delete(id);f(native.now());},1));return id;};
globalThis.cancelAnimationFrame=id=>{clearTimeout(rafs.get(id));rafs.delete(id);};
globalThis.ResizeObserver=class{observe(){}disconnect(){}unobserve(){}};
// Images "load" at once with a plausible size.
globalThis.Image=class{constructor(){this.width=this.naturalWidth=1024;this.height=this.naturalHeight=1024;this.complete=true;this.l={};}
 addEventListener(t,f){(this.l[t]??=[]).push(f);}removeEventListener(){}
 set src(v){this._s=v;queueMicrotask(()=>{this.onload?.({});for(const f of this.l.load??[])f({});});}get src(){return this._s;}decode(){return Promise.resolve();}};
const img=(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)});
const ctx2d=c=>new Proxy({canvas:c,createImageData:(w,h)=>img(w,h),getImageData:(x,y,w,h)=>img(w,h),measureText:t=>({width:String(t).length*10}),createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),createPattern:()=>({})},{get:(o,k)=>k in o?o[k]:(typeof k==='symbol'?undefined:(o[k]=()=>undefined)),set:(o,k,v)=>{o[k]=v;return true;}});
globalThis.Path2D=class{moveTo(){}lineTo(){}closePath(){}arc(){}addPath(){}};
globalThis.OffscreenCanvas=undefined;
const GLC=JSON.parse(readFileSync(new URL('./glconst.json',import.meta.url),'utf8'));
globalThis.WebGL2RenderingContext=class{};Object.assign(globalThis.WebGL2RenderingContext,GLC);globalThis.WebGLRenderingContext=globalThis.WebGL2RenderingContext;
export function mockGL(canvas){
 const params={3379:16384,34076:16384,34930:16,35660:16,35661:64,34024:16384,36347:4096,36348:32,36349:1024,34921:16,34852:8,36183:8,7936:'mock',7937:'mock renderer',7938:'WebGL 2.0',37445:'mock',37446:'mock renderer',35376:65536,35375:72,35371:14,35373:14,3410:8,3411:8,3412:8,3413:8,3414:24,3415:8,2978:new Int32Array([0,0,1920,1080]),35724:'WebGL GLSL ES 3.00',36063:8,35379:4,35380:256};
 const ext={};
 const own={canvas,drawingBufferWidth:1920,drawingBufferHeight:1080,...GLC,
  getParameter:p=>params[p]??0,getExtension:n=>/anisotropic/.test(n)?(ext[n]??={TEXTURE_MAX_ANISOTROPY_EXT:34046,MAX_TEXTURE_MAX_ANISOTROPY_EXT:34047}):/color_buffer|float_linear|half_float|debug_renderer/.test(n)?(ext[n]??={UNMASKED_VENDOR_WEBGL:37445,UNMASKED_RENDERER_WEBGL:37446}):null,
  getContextAttributes:()=>({alpha:false,antialias:true,stencil:true,depth:true}),getShaderPrecisionFormat:()=>({precision:23,rangeMin:127,rangeMax:127}),
  getShaderParameter:()=>true,getProgramParameter:(p,q)=>q===35718||q===35721||q===35382?0:true,getShaderInfoLog:()=>'',getProgramInfoLog:()=>'',getError:()=>0,isContextLost:()=>false,
  checkFramebufferStatus:()=>36053,getUniformLocation:(p,n)=>/\bunused\b/.test(n)?null:{n},getAttribLocation:(p,n)=>{const m=p.attrs??=new Map();if(!m.has(n))m.set(n,m.size);return m.get(n);},getUniformBlockIndex:(p,n)=>{const m=p.blocks??=new Map();if(!m.has(n))m.set(n,m.size);return m.get(n);},
  fenceSync:()=>({}),clientWaitSync:()=>37146,getSyncParameter:()=>37145,isTexture:()=>true,getInternalformatParameter:()=>new Int32Array([8,4,2,1])};
 const gl=own;
 const methods='activeTexture attachShader beginQuery bindAttribLocation bindBuffer bindBufferBase bindBufferRange bindFramebuffer bindRenderbuffer bindTexture bindVertexArray blendColor blendEquation blendEquationSeparate blendFunc blendFuncSeparate blitFramebuffer bufferData bufferSubData clear clearBufferfv clearBufferiv clearColor clearDepth clearStencil colorMask compileShader compressedTexImage2D copyTexSubImage2D cullFace deleteBuffer deleteFramebuffer deleteProgram deleteQuery deleteRenderbuffer deleteShader deleteSync deleteTexture deleteVertexArray depthFunc depthMask depthRange detachShader disable disableVertexAttribArray drawArrays drawArraysInstanced drawBuffers drawElements drawElementsInstanced enable enableVertexAttribArray endQuery finish flush framebufferRenderbuffer framebufferTexture2D framebufferTextureLayer frontFace generateMipmap hint invalidateFramebuffer linkProgram pixelStorei polygonOffset readBuffer readPixels renderbufferStorage renderbufferStorageMultisample scissor shaderSource stencilFunc stencilFuncSeparate stencilMask stencilOp stencilOpSeparate texImage2D texImage3D texParameterf texParameteri texStorage2D texStorage3D texSubImage2D texSubImage3D uniform1f uniform1fv uniform1i uniform1iv uniform2f uniform2fv uniform2i uniform3f uniform3fv uniform3i uniform4f uniform4fv uniform4i uniformBlockBinding uniformMatrix2fv uniformMatrix3fv uniformMatrix4fv useProgram validateProgram vertexAttrib4fv vertexAttribDivisor vertexAttribIPointer vertexAttribPointer viewport vertexAttrib4f'.split(' ');
 for(const m of methods){counts[m]=0;gl[m]=m==='drawElements'?(a,n)=>{counts.drawElements++;counts.tris=(counts.tris??0)+n/3;}:m==='drawElementsInstanced'?(a,n,t,o,i)=>{counts.drawElementsInstanced++;counts.tris=(counts.tris??0)+n/3*i;}:m==='bufferSubData'||m==='bufferData'?(...a)=>{counts[m]++;counts.uploadBytes=(counts.uploadBytes??0)+(a[4]?a[4]*(a[2]?.BYTES_PER_ELEMENT??1):(a[2]?.byteLength??a[1]?.byteLength??0));}:()=>{counts[m]++;};}
 for(const c of ['createBuffer','createFramebuffer','createProgram','createQuery','createRenderbuffer','createShader','createTexture','createVertexArray','createSampler'])gl[c]=()=>({});
 return gl;
}
const mkCanvas=(w,h)=>{const c=win.document.createElement('canvas');c.width=w;c.height=h;return c;};
const proto=win.HTMLCanvasElement.prototype;
proto.getContext=function(t){this._c??={};if(t==='2d')return this._c['2d']??=ctx2d(this);if(t==='webgl2')return this._c.gl??=mockGL(this);return null;};
proto.getBoundingClientRect=()=>({left:0,top:0,right:1920,bottom:1080,width:1920,height:1080,x:0,y:0});
for(const k of ['clientWidth','offsetWidth'])Object.defineProperty(proto,k,{configurable:true,get(){return 1920;}});
for(const k of ['clientHeight','offsetHeight'])Object.defineProperty(proto,k,{configurable:true,get(){return 1080;}});
proto.toBlob=function(cb){cb(new Blob([]));};
win.document.body.innerHTML='<div id="app"></div>';
export {win,ROOT,mkCanvas};
