import {expect,it,vi} from 'vitest';
import type {Scene} from '@babylonjs/core/scene';
import type {Engine} from '@babylonjs/core/Engines/engine';
import {observeWebGLReadiness} from '../src/render/scene-readiness-observer';

type MarkDetail={
 pendingData:number;
 effectsReady:boolean;
 pendingEffects:Array<{
  name:string;
  compilationError:boolean;
  variant:string;
  owners:Array<{mesh:string;material:string|null;enabled:boolean}>;
 }>;
};

it('observes pending effect identities and owners only while engine readiness is already being checked',()=>{
 const marks:{name:string,startTime:number,detail?:unknown}[]=[];
 const originalMark=performance.mark;
 const first={name:'pbr',key:'pbr-key-a',isReady:vi.fn().mockReturnValue(true).mockReturnValueOnce(false),getCompilationError:()=>''};
 const second={name:'standard',key:'standard-key-b',isReady:vi.fn().mockReturnValue(true),getCompilationError:()=>''};
 const engine={
  _compiledEffects:{first,second},
  areAllEffectsReady(this:{_compiledEffects:Record<string,{isReady():boolean}>}){return Object.values(this._compiledEffects).every(e=>e.isReady());}
 } as unknown as Engine&{areAllEffectsReady():boolean};
 const scene={
  getWaitingItemsCount:()=>0,
  meshes:[
   {name:'car-body',material:{name:'paint-red'},isEnabled:()=>true,subMeshes:[{effect:first}]},
   {name:'ground',material:null,isEnabled:()=>false,subMeshes:[{effect:second},{effect:first}]}
  ]
 } as unknown as Scene;
 const firstIsReady=first.isReady,engineReady=engine.areAllEffectsReady;
 performance.mark=vi.fn((name:string,options?:PerformanceMarkOptions)=>{marks.push({name,startTime:0,detail:options?.detail});return {} as PerformanceMark;}) as typeof performance.mark;
 let stop=()=>{};
 try{
  stop=observeWebGLReadiness(scene,engine);
  expect(engine.areAllEffectsReady()).toBe(false);
  expect(first.isReady).toHaveBeenCalledTimes(1);
  expect(second.isReady).toHaveBeenCalledTimes(0);
  expect(marks).toHaveLength(1);
  expect(marks[0]).toMatchObject({name:'tcr-scene-readiness:effects',detail:{pendingData:0,effectsReady:false}});
  const firstDetail=marks[0]?.detail as MarkDetail;
  expect(firstDetail.pendingEffects).toHaveLength(1);
  expect(firstDetail.pendingEffects[0]).toMatchObject({name:'pbr',compilationError:false});
  expect(firstDetail.pendingEffects[0]?.variant).toMatch(/^[0-9a-f]{8}$/);
  expect(firstDetail.pendingEffects[0]?.owners).toEqual([{mesh:'car-body',material:'paint-red',enabled:true},{mesh:'ground',material:null,enabled:false}]);
  expect(engine.areAllEffectsReady()).toBe(true);
  expect(first.isReady).toHaveBeenCalledTimes(2);
  expect(second.isReady).toHaveBeenCalledTimes(1);
  expect(marks).toHaveLength(2);
  expect((marks[1]?.detail as {effectsReady:boolean}).effectsReady).toBe(true);
  stop();
  stop();
  expect(first.isReady).toBe(firstIsReady);
  expect(engine.areAllEffectsReady).toBe(engineReady);
  expect(engine.areAllEffectsReady()).toBe(true);
  expect(marks).toHaveLength(2);
 }finally{
  stop();
  performance.mark=originalMark;
 }
});

it('distinguishes same-name effects by variant without extra readiness calls',()=>{
 const marks:{name:string,startTime:number,detail?:unknown}[]=[];
 const originalMark=performance.mark;
 const first={name:'default',key:'default-key-a',isReady:vi.fn().mockReturnValue(true).mockReturnValueOnce(false),getCompilationError:()=>''};
 const second={name:'default',key:'default-key-b',isReady:vi.fn().mockReturnValue(false),getCompilationError:()=>''};
 const engine={
  _compiledEffects:{first,second},
  areAllEffectsReady(this:{_compiledEffects:Record<string,{isReady():boolean}>}){return Object.values(this._compiledEffects).every(e=>e.isReady());}
 } as unknown as Engine&{areAllEffectsReady():boolean};
 const scene={
  getWaitingItemsCount:()=>0,
  meshes:[{name:'shared-mesh',material:{name:'shared-material'},isEnabled:()=>true,subMeshes:[{effect:first},{effect:second}]}]
 } as unknown as Scene;
 performance.mark=vi.fn((name:string,options?:PerformanceMarkOptions)=>{marks.push({name,startTime:0,detail:options?.detail});return {} as PerformanceMark;}) as typeof performance.mark;
 let stop=()=>{};
 try{
  stop=observeWebGLReadiness(scene,engine);
  expect(engine.areAllEffectsReady()).toBe(false);
  expect(engine.areAllEffectsReady()).toBe(false);
  expect(first.isReady).toHaveBeenCalledTimes(2);
  expect(second.isReady).toHaveBeenCalledTimes(1);
  expect(marks).toHaveLength(2);
  const firstPending=(marks[0]?.detail as MarkDetail).pendingEffects[0];
  const secondPending=(marks[1]?.detail as MarkDetail).pendingEffects[0];
  expect(firstPending?.name).toBe('default');
  expect(secondPending?.name).toBe('default');
  expect(firstPending?.variant).toMatch(/^[0-9a-f]{8}$/);
  expect(secondPending?.variant).toMatch(/^[0-9a-f]{8}$/);
  expect(secondPending?.variant).not.toBe(firstPending?.variant);
  expect(secondPending?.owners).toEqual(firstPending?.owners);
 }finally{
  stop();
  performance.mark=originalMark;
 }
});
