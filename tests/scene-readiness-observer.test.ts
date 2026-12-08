import {expect,it,vi} from 'vitest';
import type {Scene} from '@babylonjs/core/scene';
import type {Engine} from '@babylonjs/core/Engines/engine';
import {observeWebGLReadiness} from '../src/render/scene-readiness-observer';

it('observes pending effect names only while engine readiness is already being checked',()=>{
 const marks:{name:string,startTime:number,detail?:unknown}[]=[];
 const originalMark=performance.mark;
 const first={name:'pbr',isReady:vi.fn().mockReturnValue(true).mockReturnValueOnce(false),getCompilationError:()=>''};
 const second={name:'standard',isReady:vi.fn().mockReturnValue(true),getCompilationError:()=>''};
 const engine={
  _compiledEffects:{first,second},
  areAllEffectsReady(this:{_compiledEffects:Record<string,{isReady():boolean}>}){return Object.values(this._compiledEffects).every(e=>e.isReady());}
 } as unknown as Engine&{areAllEffectsReady():boolean};
 const scene={getWaitingItemsCount:()=>0} as unknown as Scene;
 const firstIsReady=first.isReady,engineReady=engine.areAllEffectsReady;
 performance.mark=vi.fn((name:string,options?:PerformanceMarkOptions)=>{marks.push({name,startTime:0,detail:options?.detail});return {} as PerformanceMark;}) as typeof performance.mark;
 let stop=()=>{};
 try{
  stop=observeWebGLReadiness(scene,engine);
  expect(engine.areAllEffectsReady()).toBe(false);
  expect(first.isReady).toHaveBeenCalledTimes(1);
  expect(second.isReady).toHaveBeenCalledTimes(0);
  expect(marks).toHaveLength(1);
  expect(marks[0]).toMatchObject({name:'tcr-scene-readiness:effects',detail:{pendingData:0,effectsReady:false,pendingEffects:[{name:'pbr',compilationError:false}]}});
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
