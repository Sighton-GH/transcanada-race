import {it,expect} from 'vitest';
import {curbHeight,crossDistance} from '../src/world/street-detail';
it('lowers both ends of a zebra crossing',()=>expect(curbHeight(0)).toBeLessThan(curbHeight(4)));
it('limits ramp extent to the crossing segment',()=>{
 const p=new Float32Array([0,0,0,8,0,0]);
 expect(crossDistance(p,[0],4,0)).toBe(0);
 expect(crossDistance(p,[0],11,4)).toBe(5);
});
import {medianWidth} from '../src/world/street-detail';
import {LAND} from '../src/world/land-classes';
it('requires pavement beyond a grass island',()=>{
 expect(medianWidth(5,x=>x<5||x>=11?LAND.street:LAND.lawn)).toBe(6);
 expect(medianWidth(5,x=>x<5?LAND.street:LAND.lawn)).toBe(0);
});
import {signalOffset} from '../src/world/street-detail';
it('keeps opposing signals together and separates cross traffic',()=>{
 expect(signalOffset(1,.1)).toBe(signalOffset(-1,-.1));
 expect(signalOffset(1,.1)).not.toBe(signalOffset(-.1,1));
});
import {signalCycle} from '../src/world/street-detail';
it('uses surveyed periods and defaults when tags are missing',()=>{
 expect(signalCycle(95)).toBe(95);
 expect(signalCycle(0)).toBe(60);
});
import {intersectionPhase} from '../src/world/street-detail';
it('separates skewed arms even in the same compass sector',()=>{
 for(const a of [0,.3,1,2]){
   const x=Math.cos(a),z=Math.sin(a);
   expect(Math.abs(intersectionPhase(x,z,false)-intersectionPhase(x,z,true))).toBe(.5);
   expect(intersectionPhase(-x,-z,false)).toBe(intersectionPhase(x,z,false));
 }
});
import {signalWindow} from '../src/world/street-detail';
it('keeps two all-red intervals with unequal mapped greens',()=>{
 const a=signalWindow(90,false,49,4),b=signalWindow(90,true,49,4);
 expect(b.start-a.green-a.amber).toBe(2);
 expect(90-b.start-b.green-b.amber).toBe(2);
 expect(b.green).toBe(29);
});
