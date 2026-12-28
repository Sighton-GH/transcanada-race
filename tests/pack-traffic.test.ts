import {expect,it} from 'vitest';
import {defaults,selectTrials} from '../src/trials/pack-2';
it('isolates experiments',()=>expect(selectTrials('?try=damage:b,grass:a').damage).toBe('b'));
it('ignores unknown choices',()=>expect(selectTrials('?try=damage:z').damage).toBe(defaults.damage));
import {blendRoad} from '../src/ai/far-traffic';
it('glides through the heading wrap in both directions',()=>{
 const a={x:1,y:0,z:1,width:8,heading:3.13,bend:0,grade:0};
 const b={...a,x:7,heading:-3.13};
 for(const [start,end] of [[a,b],[b,a]]){
  const road=blendRoad({...a},start,end,.5);
  expect(Math.abs(road.heading)).toBeCloseTo(Math.PI);
  expect(road.x).toBe(4);
 }
});
import {carriagewayLayout} from '../src/world/carriageway';
it('keeps a shared lane layout during short tapers',()=>{
 const original=carriagewayLayout(11);
 for(let i=0;i<1200;i++)carriagewayLayout(10+i/1500);
 expect(carriagewayLayout(11)).toEqual(original);
});
