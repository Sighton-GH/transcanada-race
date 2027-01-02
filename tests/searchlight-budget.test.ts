import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { LAMP_LEVELS,NightLights,type LitCar,type NightState } from '../src/render/look/night-lights';

it('keeps the active helicopter searchlight illuminating the road even in dense traffic at every graphics level',()=>{
 const engine=new NullEngine(),scene=new Scene(engine),lights=new NightLights(scene);
 const car=(z:number,more:Partial<LitCar>={}):LitCar=>({x:0,y:0,z,forward:[0,0,1],right:[1,0,0],up:[0,1,0],halfLengthM:2.3,halfWidthM:1,braking:false,...more});
 const cars=[car(0,{player:true}),...Array.from({length:90},(_,i)=>car(i*2+10,{x:i%2?5:-5,braking:i%3===0}))];
 const beam={x:12,y:55,z:11,dx:0,dy:-1,dz:0,angle:.135,power:1000},available=LAMP_LEVELS.map((_,detail)=>[0,1].map(street=>({eye:{x:0,y:3,z:-6},origin:{x:0,y:0,z:0},headlights:1,street,cars,beam:null,detail,fromInside:false} satisfies NightState))).flat();
 lights.addStreetLamps('road',{heads:Float32Array.of(5,9,20,1,5,9,80,0),anchor:{x:0,y:0,z:0}});
 try{
  const baselines=available.map(s=>lights.update(s));
  // Exact previous allocator output with the aircraft beam off, including
  // player lamps, ordinary traffic and mapped street-light pools.
  expect(createHash('sha256').update(JSON.stringify(baselines)).digest('hex')).toBe('81d783775c8ffc5f5e99aed6113ef197e142ecadece132df3d3d839d74194317');
  for(const [i,state] of available.entries()){
   const before=baselines[i]!,glows=(()=>{lights.update(state);return lights.glows;})();
   const lamps=lights.update({...state,beam});
   expect.soft(lamps.filter(l=>l.kind==='spot'&&l.x===beam.x&&l.y===beam.y&&l.z===beam.z)).toHaveLength(1);
   expect.soft(lamps.filter(l=>l.kind==='head'&&l.range===240)).toEqual(before.filter(l=>l.kind==='head'&&l.range===240));
   expect.soft(lamps.length).toBeLessThanOrEqual(LAMP_LEVELS[state.detail]!.lamps);
   expect.soft(lights.glows).toBe(glows);
   expect.soft(lights.update(state)).toEqual(before);
  }
 }finally{lights.dispose();scene.dispose();engine.dispose();}
});
