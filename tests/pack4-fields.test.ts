import {it,expect} from 'vitest';
import {longAxis,pivot,rowInside,forestGap} from '../src/world/field-layout';
it('stops at an internal ditch',()=>expect(rowInside(0,0,20,0,x=>x<6||x>9)).toBe(false));
it('chooses the long side',()=>expect(longAxis(new Float64Array([0,0,2,0,2,0,2,8]),0)).toBeCloseTo(Math.PI/2));
it('keeps field corners dry',()=>expect(pivot(1,1,0,0,200,200)).toBe(0));
it('opens steep alpine washes',()=>expect(forestGap('rockies',1,1,1200,.6,.9)).toBe(1));
import {cropSpans} from '../src/world/field-layout';
it('splits a row at a sub-texel hole and trims both field ends',()=>{
 const edges=new Float64Array([1,-1,1,1,5,-1,5,1,5.15,-1,5.15,1,9,-1,9,1]);
 const spans=cropSpans(0,0,10,0,edges,()=>true);
 expect(spans).toHaveLength(4);
 expect(spans[0]).toBeGreaterThan(.1);
 expect(spans[1]).toBeLessThan(.5);
 expect(spans[2]).toBeGreaterThan(.515);
 expect(spans[3]).toBeLessThan(.9);
});
import {disturbance} from '../src/world/land-map';
it('regrows harvested and burned stands but keeps slide paths clear',()=>{
 expect(disturbance('burn',3)).toBe(3);
 expect(disturbance('cut',18)).toBe(-1);
 expect(disturbance('slide',40)).toBe(1);
});
import {channelHeight} from '../src/world/forest-work';
it('buries both toes while keeping a wet invert between the banks',()=>{
 for(const sign of [-1,1]){
   expect(channelHeight(sign*.86,4,4.12)).toBeLessThan(4.12);
   expect(channelHeight(sign*.57,4,4)).toBeGreaterThan(channelHeight(sign*.32,4,4.12));
 }
});
import {fieldStage} from '../src/world/land-map';
it('follows crop-specific quarters across the same land cells',()=>{
 expect(fieldStage('orchard','spring',.1)).toBe('bloom');
 expect(fieldStage('hay','summer',.1)).toBe('windrow');
 expect(fieldStage('cranberry','autumn',.1)).toBe('flood');
 expect(fieldStage('alfalfa','winter',.1)).toBe('dormant');
});
