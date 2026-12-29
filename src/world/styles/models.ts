import type {ThingBuilder,ThingsInput} from '../land-things'
import type {Model} from './route'
import {local} from './select'
import {look} from './active'

export function drawModel(out:ThingBuilder,model:Model,x:number,y:number,z:number,angle:number,u:number,v:number,seed:number){
 const c=Math.cos(angle),s=Math.sin(angle)
 let high=0
 for(const [color,a,b,d,w,h,l] of model){
  out.box(x+c*a*u-s*d*v,y+b-h/2,z+s*a*u+c*d*v,w*u,l*v,h,angle,color,color,0,seed,0,0)
  high=Math.max(high,b+h/2)
 }
 return high
}

export function drawFields(input:ThingsInput,out:ThingBuilder,ground:(x:number,z:number)=>number|undefined){
 if(!look)return
 const {bounds,anchor,use}=input
 let budget=12000
 for(let x=Math.ceil(bounds.x0/24)*24;x<bounds.x1;x+=24)for(let z=Math.ceil(bounds.z0/24)*24;z<bounds.z1;z+=24){
  const away=input.beyondVerge(x,z)
  if(away<20||away>130||!input.clearing(x,z,0,17))continue
  const f=use.field(x,z)
  if(!f||f.edgeM<17)continue
  const models=local(use.region(x,z)??input.region)?.models
  if(!models)continue
  const keys=Object.keys(models).filter(k=>k.endsWith('-field'))
  const model=models[f.crop+'-field']??models[keys[Math.abs(f.id)%keys.length]]
  const y=ground(x,z)
  if(!model||y===undefined||model.length*12>budget)continue
  if([ground(x-12,z),ground(x+12,z),ground(x,z-12),ground(x,z+12)].some(h=>h===undefined||Math.abs(y-h)>.35))continue
  out.begin(x-anchor.x,z-anchor.z,true)
  drawModel(out,model,x-anchor.x,y+.06,z-anchor.z,f.bearing,1,1,.5)
  budget-=model.length*12
 }
}
