import {it, expect} from 'vitest'
import {selectTrials} from '../src/trials/pack-1'
it('ignores unknown experiments and invalid choices',()=>{
 expect(selectTrials('?try=__proto__:a,garbage:d').garbage).toBe('now')
})
it('allows independent overrides and rollback',()=>{
 expect(selectTrials('?try=grass:b,garbage:a,garbage:now')).toMatchObject({grass:'b',garbage:'now'})
})
import {surfacePieces} from '../src/app/surface-pieces'
for(const size of [640,900]) it('keeps triangle counts in '+size+' chunks',()=>{
 const parts=Array.from(surfacePieces({positions:new Float32Array(9),indices:new Uint32Array(3003)},size))
 expect(parts.map(p=>p.indices.length)).toEqual([size*3,(1001-size)*3])
})
import {tileGroup} from '../src/render/static-groups'
it('separates negative cells',()=>expect(tileGroup(-1,0)).not.toBe(tileGroup(0,0)))
it('keeps nearby objects together',()=>expect(tileGroup(0,10)).toBe(tileGroup(511,511)))
import {VERGE_LEVELS,BLADE_LEVELS} from '../src/render/look/verge'
it('covers blades with taller cards',()=>VERGE_LEVELS.forEach((v,i)=>expect(v.reachM).toBeGreaterThanOrEqual(BLADE_LEVELS[i].reachM)))
it('can layer both shade paths with a speed lead',()=>expect(selectTrials('?try=grass:b,shadows:c')).toMatchObject({grass:'b',shadows:'c'}))
import {currentShare} from '../src/render/history-weight'
it('rejects origin jumps',()=>expect(currentShare(120,.01,false)).toBe(1))
it('weights fast motion more',()=>expect(currentShare(1,.01,false)).toBeGreaterThan(currentShare(0,.01,false)))
import {LevelPreparation} from '../src/render/level-preparation'
it('shares pending quality work',async()=>{
 const calls:number[]=[]
 const q=new LevelPreparation(async level=>{calls.push(level)})
 expect(q.request(3)).toBe(false);q.request(3)
 await Promise.resolve()
 expect(q.request(3)).toBe(true);expect(calls).toEqual([3])
})
it('cancels queued tiers on disposal',()=>{
 const calls:number[]=[]
 const q=new LevelPreparation(async level=>{calls.push(level)})
 q.stop();q.request(1);expect(calls).toEqual([])
})
import {bakeSky} from '../src/render/openness'
for(const grid of [true,false])it('leaves exposed high points brighter, grid '+grid,()=>{
 const c=bakeSky({positions:[0,0,0,1,8,0,1,0,1],indices:[0,1,2],normals:[],uvs:[],colors:[],key:''},grid)
 expect(c[0]).toBeLessThan(c[4]);expect(c[3]).toBe(1)
})
