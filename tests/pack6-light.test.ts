import {it,expect} from 'vitest'
import {ValleyProbes,dawnMist} from '../src/render/look/daylight'
it('leaves flat ground open',()=>expect(new ValleyProbes().sample(49,-121,()=>400)).toBe(1))
it('thins fog above valleys',()=>expect(dawnMist(.06,900)).toBeLessThan(dawnMist(.06,0)))
import {CanopyProbes} from '../src/render/look/daylight'
import {RACE_LEGS} from '../src/race/legs'
import {selectTrials} from '../src/trials/pack-6'
it('admits combined daylight only where offered',()=>{
 expect(selectTrials('?try=light:d,grass:e')).toMatchObject({light:'d',grass:'now'})
})
for(const leg of RACE_LEGS)it('undoes overlapping probe contributions at '+leg.id,()=>{
 const grid=new CanopyProbes(),x=Math.round(leg.nationalChainageOffsetM),z=-Math.round(leg.lengthM)
 const list=new Float32Array([x,0,z,20,1])
 grid.add('first',list);const single=grid.openness(x,z)
 grid.add('second',list);expect(grid.openness(x,z)).toBeLessThan(single)
 grid.remove('first');expect(grid.openness(x,z)).toBe(single)
 grid.remove('second');expect(grid.openness(x,z)).toBe(1)
})
import {filmTone} from '../src/render/look/film'
it('keeps highlights ordered and below white',()=>{
 let last=0
 for(const sample of [.01,.18,1,4,16,64]){
  const shown=filmTone(sample);expect(shown).toBeGreaterThan(last);expect(shown).toBeLessThan(1)
  last=shown
 }
})
import {TerrainIrradiance,slopeGain} from '../src/render/look/daylight'
it('favours slopes facing the sun',()=>expect(slopeGain(-8,0,.8,.6,0)).toBeGreaterThan(slopeGain(8,0,.8,.6,0)))
it('drops sampled ground on tile release',()=>{
 const map=new TerrainIrradiance(),out=new Float32Array(4)
 const release=map.install(Float32Array.of(0,0,0,16,0,0,0,0,16),Uint32Array.of(0,1,2),{x:0,y:0,z:0})
 const paint=()=>map.paint(out,0,4,4,{version:1,colourAt:()=>[.8,.2,.1]},{x:0,y:1,z:0})
 paint();expect(out[0]).toBeGreaterThan(out[1]);release();out.fill(0);paint();expect(out[0]).toBe(0)
})
import {GroundReturn} from '../src/render/look/daylight'
it('keeps the tangent while parked and follows changing sun direction',()=>{
 const ground=new GroundReturn()
 let count=0
 const at=(x:number)=>ground.update({x:0,y:0,z:0},50,-120,null,(_,lon)=>{count++;return lon*70000},
  {x,y:.6,z:0},[0,0,0],[1,1,1],[0,0,0],1)[0]
 expect(at(-.8)).toBeGreaterThan(at(.8))
 expect(count).toBe(4)
})
