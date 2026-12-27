import {expect,it} from 'vitest';
import {hillsideDistance} from '../src/render/hillside';
import type {WorldRoute} from '../src/world/route';

it('preserves the exhaustive nearest road sample on bends, at endpoints and across equal-distance ties',()=>{
 const sample=(s:number)=>({x:s<200?s:400-s,z:s<200?0:20,width:10+s/20});
 const route={length:400,sample} as Pick<WorldRoute,'length'|'sample'>;
 const distance=hillsideDistance(route,[120,300]);
 for(const z of [21,10,-8,0,200])for(let x=-25;x<250;x+=5){
  let best=Infinity,half=0;
  for(let s=0;s<=400;s+=10){
   const p=sample(s),d=(p.x-x)**2+(p.z-z)**2;
   if(d<best){best=d;half=p.width/2;}
  }
  expect(distance(x,z)).toBe(Math.sqrt(best)-half);
 }
});
