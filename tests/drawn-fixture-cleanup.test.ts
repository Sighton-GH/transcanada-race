// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { drawnGame } from './support/drawn-game';
import { realGame } from './support/real-game';

// Exercise actual drawnGame browser fixture setup/teardown without constructing
// the expensive world; the real game's existing fixture scope owns disposal.
vi.mock('./support/real-game',()=>({
 MemoryStore:class{},
 realGame:vi.fn(async (_store:unknown,files:unknown,cleanup?:()=>void)=>{
  vi.stubGlobal('fetch',files);
  return {game:{clock:{},dispose:async()=>{cleanup?.();}},errors:[]};
 }),
}));

const protoKeys=['getContext','getBoundingClientRect','toBlob','clientWidth','offsetWidth','clientHeight','offsetHeight'] as const;
const globals=['WebGL2RenderingContext','WebGLRenderingContext','ResizeObserver','Path2D','Image','fetch'] as const;
function descriptors(target:object,keys:readonly string[]){return keys.map(key=>[key,Object.getOwnPropertyDescriptor(target,key)] as const);}
function restore(target:object,items:ReturnType<typeof descriptors>){
 for(const [key,descriptor] of items){if(descriptor)Object.defineProperty(target,key,descriptor);else Reflect.deleteProperty(target,key);}
}

it('restores every browser fixture override when the drawn game is disposed',async()=>{
 const proto=HTMLCanvasElement.prototype, before=descriptors(proto,protoKeys),originalGlobal=descriptors(globalThis,globals);
 const preexistingFetch=vi.fn();vi.stubGlobal('fetch',preexistingFetch);
 const beforeGlobal=descriptors(globalThis,globals);
 try{
  const {game}=await drawnGame({quality:'Minimum'});
  expect(Object.getOwnPropertyDescriptor(proto,'getContext')).not.toEqual(before[0]![1]);
  expect(globalThis.Image).not.toBe(beforeGlobal.find(([key])=>key==='Image')?.[1]?.value);
  expect(globalThis.fetch).not.toBe(preexistingFetch);
  await game.dispose();await game.dispose();vi.restoreAllMocks();
  expect.soft(descriptors(proto,protoKeys)).toEqual(before);
  expect.soft(descriptors(globalThis,globals)).toEqual(beforeGlobal);
  expect(globalThis.fetch).toBe(preexistingFetch);
 }finally{vi.unstubAllGlobals();restore(proto,before);restore(globalThis,originalGlobal);}
});
it('restores browser fixture overrides when setup rejects before returning the game',async()=>{
 const proto=HTMLCanvasElement.prototype,before=descriptors(proto,protoKeys),beforeGlobal=descriptors(globalThis,globals);
 try{
  vi.mocked(realGame).mockRejectedValueOnce(new Error('fixture startup failed'));
  await expect(drawnGame()).rejects.toThrow('fixture startup failed');
  expect.soft(descriptors(proto,protoKeys)).toEqual(before);
  expect.soft(descriptors(globalThis,globals)).toEqual(beforeGlobal);
 }finally{vi.unstubAllGlobals();restore(proto,before);restore(globalThis,beforeGlobal);}
});
