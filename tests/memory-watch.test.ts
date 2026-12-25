import {describe,expect,it} from 'vitest';
import type {AbstractEngine} from '@babylonjs/core/Engines/abstractEngine';
import {MemoryWatch,freeDecodedPictures,memoryAllowance,watchGraphicsMemory} from '../src/render/memory-watch';
import {AUTO_TIERS,AdaptiveQuality} from '../src/render/quality';

const GB=1024**3;
describe('running short of memory',()=>{
 it('allows scripts a share of what the browser gives them and of what the computer has',()=>{
  expect(memoryAllowance(4*GB,8)).toBeCloseTo(1.6*GB,-6);expect(memoryAllowance(4*GB,4)).toBeCloseTo(.8*GB,-6);
  expect(memoryAllowance(1*GB,8)).toBeCloseTo(.7*GB,-6);expect(memoryAllowance(4*GB)).toBeCloseTo(2.8*GB,-6);
 });
 it('speaks up only when the scripts stay above it, and then gives the browser time to clear away',()=>{
  let used=.6*GB;const watch=new MemoryWatch(8,()=>({usedBytes:used,limitBytes:4*GB})),heard:number[]=[];
  const drive=(from:number,to:number)=>{for(let s=from;s<to;s++)if(watch.short(s))heard.push(s);};
  drive(0,60);expect(heard).toEqual([]);
  used=2*GB;drive(60,72);used=.6*GB;drive(72,120);expect(heard).toEqual([]);
  used=2*GB;drive(120,180);expect(heard).toHaveLength(1);drive(180,260);expect(heard.length).toBeGreaterThanOrEqual(2);expect(heard[1]!-heard[0]!).toBeGreaterThanOrEqual(40);
 });
 it('says nothing where the browser does not tell, unless the graphics card ran out',()=>{
  const watch=new MemoryWatch(undefined,()=>null);for(let s=0;s<100;s++)expect(watch.short(s)).toBe(false);
  let lost=()=>{},error:(e:{error?:unknown})=>void=()=>{};class GPUOutOfMemoryError{}class GPUValidationError{}
  watchGraphicsMemory({onContextLostObservable:{add:(f:()=>void)=>{lost=f;}},_device:{addEventListener:(_:string,f:typeof error)=>{error=f;}}} as unknown as AbstractEngine,watch);
  error({error:new GPUValidationError()});expect(watch.short(100)).toBe(false);
  error({error:new GPUOutOfMemoryError()});expect(watch.short(101)).toBe(true);expect(watch.short(102)).toBe(false);
  lost();expect(watch.short(103)).toBe(false);lost();expect(watch.short(200)).toBe(true);
 });
 it('takes Auto one step lighter at once and does not let it climb back, down to the lightest',()=>{
  const auto=new AdaptiveQuality();auto.startAt({startTier:0,bestTier:0});
  expect(auto.relieve(10)).toBe(true);expect(auto.tier).toBe(1);
  for(let i=0;i<4000;i++)auto.sample(10,10+i*.1,60,2);
  expect(auto.tier).toBe(1);
  for(let i=0;i<20;i++)auto.relieve(1000+i);expect(auto.tier).toBe(AUTO_TIERS.length-1);expect(auto.relieve(2000)).toBe(false);
 });
 it('lets go of a decoded picture once it has been handed over',async()=>{
  const closed:string[]=[],tasks:(()=>void)[]=[];const engine={createImageBitmap:async(name:string)=>({name,close:()=>{closed.push(name);}})};
  freeDecodedPictures(engine as unknown as AbstractEngine,task=>{tasks.push(task);});
  const picture=await engine.createImageBitmap('trees');expect(picture.name).toBe('trees');expect(closed).toEqual([]);
  tasks.forEach(t=>t());expect(closed).toEqual(['trees']);freeDecodedPictures({} as unknown as AbstractEngine);
 });
});
