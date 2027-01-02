/* eslint-disable @typescript-eslint/no-explicit-any -- drives private parts of the game and of the browser */
/**
 * The whole game with its real renderer, for tests: every mesh, material, texture and shadow is made and every frame
 * drawn, onto a stand-in for WebGL 2 that draws nothing and keeps books: what was made and not yet given back, how much
 * was drawn, and whether a number that is no number was sent. It shows no picture and compiles no shader: what a
 * thing looks like is for the eye, and whether a shader compiles is for a real browser (tests/browser).
 */
import { existsSync, readFileSync } from 'node:fs';
import { vi } from 'vitest';
import GL from './webgl2-constants.json';
import { raceWorldFetch } from './race-world-fetch';
import { MemoryStore, realGame } from './real-game';
import { firstBadFloat } from './float-upload-check';

const SETTINGS = 'transcanada-race:settings:v1';
const KINDS = ['Buffer', 'Framebuffer', 'Program', 'Query', 'Renderbuffer', 'Shader', 'Texture', 'VertexArray'] as const;
const LIMITS: Record<number, unknown> = { 3379: 16384, 34076: 16384, 34930: 16, 35660: 16, 35661: 64, 34024: 16384, 36347: 4096, 36348: 32, 36349: 1024, 34921: 16, 34852: 8, 36183: 8, 7936: 'stand-in', 7937: 'stand-in', 7938: 'WebGL 2.0', 37445: 'stand-in', 37446: 'stand-in', 35376: 65536, 35375: 72, 35371: 14, 35373: 14, 3410: 8, 3411: 8, 3412: 8, 3413: 8, 3414: 24, 3415: 8, 2978: new Int32Array([0, 0, 1280, 720]), 35724: 'WebGL GLSL ES 3.00', 36063: 8, 35379: 4, 35380: 256 };
export class Books {
  live: Record<string, number> = Object.fromEntries(KINDS.map(k => [k, 0])); draws = 0; triangles = 0; notANumber: string[] = [];
  /** Files the page asked for that the site does not have. */
  missing: string[] = []; asked = new Set<string>();
}
function standIn(canvas: HTMLCanvasElement, books: Books): any {
  // Babylon gives a light without an end an endless range, so only a matrix may not hold infinity.
  const check = (what: string, data: any) => {
    if(books.notANumber.length>=5||!(data instanceof Float32Array))return;
    const i=firstBadFloat(what,data);
    if(i>=0)books.notANumber.push(`${what}: ${data[i]} at ${i} of ${data.length}\n${new Error().stack?.split('\n').slice(3,9).join('\n')}`);
  };
  const own: any = {
    ...GL, canvas, drawingBufferWidth: canvas.width, drawingBufferHeight: canvas.height, getParameter: (p: number) => LIMITS[p] ?? 0,
    getExtension: (name: string) => /anisotropic/.test(name) ? { TEXTURE_MAX_ANISOTROPY_EXT: 34046, MAX_TEXTURE_MAX_ANISOTROPY_EXT: 34047 } : /color_buffer|float_linear|half_float|debug_renderer/.test(name) ? { UNMASKED_VENDOR_WEBGL: 37445, UNMASKED_RENDERER_WEBGL: 37446 } : null,
    getContextAttributes: () => ({ alpha: false, antialias: true, stencil: true, depth: true }), getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getShaderParameter: () => true, getProgramParameter: (_: unknown, q: number) => q === 35718 || q === 35721 || q === 35382 ? 0 : true, getShaderInfoLog: () => '', getProgramInfoLog: () => '', getError: () => 0, isContextLost: () => false,
    checkFramebufferStatus: () => 36053, getUniformLocation: (_: unknown, name: string) => ({ name }), getAttribLocation: (p: any, name: string) => { p.names ??= []; if (!p.names.includes(name)) p.names.push(name); return p.names.indexOf(name); }, getUniformBlockIndex: (p: any, name: string) => { p.blocks ??= []; if (!p.blocks.includes(name)) p.blocks.push(name); return p.blocks.indexOf(name); },
    fenceSync: () => ({}), clientWaitSync: () => 37146, getSyncParameter: () => 37145, isTexture: () => true, getInternalformatParameter: () => new Int32Array([8, 4, 2, 1]),
    drawArrays: (_: number, __: number, n: number) => { books.draws++; books.triangles += n / 3; }, drawArraysInstanced: (_: number, __: number, n: number, many: number) => { books.draws++; books.triangles += n / 3 * many; },
    drawElements: (_: number, n: number) => { books.draws++; books.triangles += n / 3; }, drawElementsInstanced: (_: number, n: number, __: number, ___: number, many: number) => { books.draws++; books.triangles += n / 3 * many; },
    bufferData: (_: number, data: any) => check('bufferData', data), bufferSubData: (_: number, __: number, data: any) => check('bufferSubData', data),
  };
  for (const kind of KINDS) {
    own[`create${kind}`] = () => { books.live[kind]!++; return { kind }; };
    own[`delete${kind}`] = (thing: any) => { if (thing && !thing.gone) { thing.gone = true; books.live[kind]!--; } };
  }
  for (const name of ['uniform1f', 'uniform2f', 'uniform3f', 'uniform4f']) own[name] = (_: unknown, ...v: number[]) => check(name, Float32Array.from(v));
  for (const name of ['uniform1fv', 'uniform2fv', 'uniform3fv', 'uniform4fv']) own[name] = (_: unknown, v: any) => check(name, v);
  for (const name of ['uniformMatrix2fv', 'uniformMatrix3fv', 'uniformMatrix4fv']) own[name] = (_: unknown, __: boolean, v: any) => check(name, v);
  // The parts of a car are posed by a picture of numbers (render/skin): they are read in the same way.
  for (const name of ['texImage2D', 'texSubImage2D']) own[name] = (...all: any[]) => { for (const data of all) check(name, data); };
  // Everything else is taken and forgotten.
  return new Proxy(own, { get: (target, key) => key in target || typeof key === 'symbol' ? target[key] : target[key] = () => undefined });
}
const picture = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
/** A 2D canvas that takes every call. */
const flat = (canvas: HTMLCanvasElement) => new Proxy({ canvas, createImageData: picture, getImageData: (_x: number, _y: number, w: number, h: number) => picture(w, h), measureText: (t: string) => ({ width: t.length * 10 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({}) } as any, { get: (target, key) => key in target || typeof key === 'symbol' ? target[key] : target[key] = () => undefined });

/** The page's files as the site serves them: the packaged world, else public/. */
function site(books: Books): typeof fetch {
  const world = raceWorldFetch();
  return async input => {
    const path = decodeURI(String((input as Request).url ?? input).replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]!); books.asked.add(path);
    if (path.startsWith('/world/')) try { return await world(path); } catch { /* not of a road package */ }
    if (path.includes('..') || !existsSync(`public${path}`)) { books.missing.push(path); return new Response('', { status: 404 }); }
    return new Response(Uint8Array.from(readFileSync(`public${path}`)));
  };
}
function restoreProperties(target:object,keys:readonly string[]):()=>void {
  const before=keys.map(key=>[key,Object.getOwnPropertyDescriptor(target,key)] as const);
  return ()=>{
    for(const [key,descriptor] of before){if(descriptor)Object.defineProperty(target,key,descriptor);else Reflect.deleteProperty(target,key);}
  };
}
/** The game at its menu, drawn once. `draw()` runs one frame of the page as it stands; `steps` first drives that many fixed steps. */
export async function drawnGame(settings: Record<string, unknown> = {}, store = new MemoryStore(), width = 1280, height = 720) {
  const books = new Books(), proto = HTMLCanvasElement.prototype as any, contexts = new WeakMap<object, Record<string, unknown>>();
  // Preserve the previous descriptors, including inherited canvas properties
  // and pre-existing test stubs. vi.restoreAllMocks does not undo assignments
  // or stubGlobal calls. Attach cleanup to the real game's fixture scope.
  const restoreCanvas=restoreProperties(proto,['getContext','getBoundingClientRect','toBlob','clientWidth','offsetWidth','clientHeight','offsetHeight']);
  const restoreGlobals=restoreProperties(globalThis,['WebGL2RenderingContext','WebGLRenderingContext','ResizeObserver','Path2D','Image','fetch']);
  let restored=false;
  const cleanup=()=>{if(restored)return;restored=true;restoreCanvas();restoreGlobals();};
  try {
    localStorage.setItem(SETTINGS, JSON.stringify({ version: 1, api: 'webgl2', ...settings }));
    proto.getContext = function (this: HTMLCanvasElement, type: string) { let own = contexts.get(this); if (!own) contexts.set(this, own = {}); return type === '2d' ? own.flat ??= flat(this) : type === 'webgl2' ? own.gl ??= standIn(this, books) : null; };
    proto.getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0 }); proto.toBlob = (done: (b: Blob) => void) => done(new Blob(['picture'], { type: 'image/png' }));
    for (const [name, size] of [['clientWidth', width], ['offsetWidth', width], ['clientHeight', height], ['offsetHeight', height]] as const) Object.defineProperty(proto, name, { configurable: true, get: () => size });
    const context = Object.assign(class {}, GL); vi.stubGlobal('WebGL2RenderingContext', context); vi.stubGlobal('WebGLRenderingContext', context);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} }); vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} addPath() {} });
    // Pictures arrive at once; one that the site does not have is noted and fails, as in a browser.
    vi.stubGlobal('Image', class { width = 1024; height = 1024; naturalWidth = 1024; naturalHeight = 1024; complete = true; on: Record<string, Array<(e: unknown) => void>> = {}; onload?: (e: unknown) => void; onerror?: (e: unknown) => void; from = '';
      addEventListener(type: string, then: (e: unknown) => void) { (this.on[type] ??= []).push(then); } removeEventListener() {} decode() { return Promise.resolve(); } get src() { return this.from; }
      set src(from: string) { this.from = from; const path = from.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0]!, local = path.startsWith('/'), there = !local || existsSync(`public${path}`); if (local) { books.asked.add(path); if (!there) books.missing.push(path); } queueMicrotask(() => { const type = there ? 'load' : 'error'; this[`on${type}`]?.({}); for (const then of this.on[type] ?? []) then({}); }); } });
    const made = await realGame(store, site(books),cleanup), { game } = made; let now = performance.now();
    // The test drives; the page's own clock stands still.
    game.clock.advance = () => undefined; game.clock.hold = () => undefined;
    const draw = async (frames = 1, steps = 2, each?: () => void) => {
      for (let i = 0; i < frames; i++) {
        for (let s = 0; s < steps && game.mode === 'driving'; s++) { if (game.step(1 / 120) === false) await new Promise(r => setTimeout(r, 1)); else game.recordPresentation(1 / 120); }
        const raf = globalThis.requestAnimationFrame; globalThis.requestAnimationFrame = () => 0; game.running = true; now += Math.max(17, steps * 1000 / 120); try { game.tick(now); } finally { game.running = false; globalThis.requestAnimationFrame = raf; }
        each?.(); if (i % 5 === 4) await new Promise(r => setTimeout(r, 0));
      }
    };
    return { ...made, books, draw };
  } catch(error){cleanup();throw error;}
}
