import {expect,it} from 'vitest'
import {madeUp} from '../scripts/map-maker/made-up.ts'
import {design} from '../scripts/map-maker/design/now.ts'
import {plain} from '../scripts/map-maker/ground/now.ts'
import {legs} from '../scripts/map-maker/write-leg.ts'
import {writePackage} from '../scripts/map-maker/write-package.ts'
import {choices} from '../scripts/map-maker/trials.ts'
it.each(['short','long'])('shares endpoints and samples %s densely',name=>{
 const m=madeUp(name),g=plain(m),d=design(m,g,choices('now')),plan=legs(m,d,'test')
 plan.parts.forEach((a,i)=>{if(i)expect(a[0]).toBe(plan.parts[i-1].at(-1))
 expect(a.every((q,j)=>!j||q.s-a[j-1].s<=12)).toBe(true)})
 if(name==='short'){const files=new Map();writePackage(plan,g,(k,v)=>files.set(k,v));expect(files.has('test/part-1/world/route.json')).toBe(true)}
})
import {easeCentreline} from '../src/world/centreline-easing'
it('bounds the second easing on a bend',()=>{
 const m=madeUp('town'),g=plain(m),plan=legs(m,design(m,g,choices('now')),'test')
 writePackage(plan,g,(path,data)=>{
 if(path.endsWith('/route.json')){
 const {points,origin}=JSON.parse(data.toString())
 expect(easeCentreline(points,origin).report.maxShiftM).toBeLessThanOrEqual(5.1)
 }
 })
})
