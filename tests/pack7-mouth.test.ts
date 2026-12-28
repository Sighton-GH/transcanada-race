import {expect,it} from 'vitest';
import {weldMouth} from '../src/world/mouth-weld';
it.each([[.02,3],[5,6]])('respects deck separation %f',(h,n)=>{
 const mesh={positions:Float32Array.from([0,0,0,1,0,0,0,0,1,.02,h,0]),indices:Uint32Array.from([0,1,2,3,1,2]),uvs:[]};
 expect(weldMouth(mesh).indices.length).toBe(n);
});
it('keeps stacked bridge decks',()=>{
 const mesh={positions:Float32Array.from([0,0,0,1,0,0,0,0,1,0,7,0,1,7,0,0,7,1]),indices:Uint32Array.from([0,1,2,3,4,5]),uvs:[]};
 expect(weldMouth(mesh).indices.length).toBe(6);
});
import {refineMouth} from '../src/world/curved-mouth';
import type {LinkRow} from '../src/world/road-links';
it('keeps the solved grade and avoids extending a bridge',()=>{
 const a={x:0,z:0,u:0,nx:1,nz:0,y:4,right:3,left:-3} as LinkRow;
 const b={...a,u:5,z:5,nx:.99,nz:.1,y:4.1};
 const rows=[a,b];expect(refineMouth(rows,1)).toBe(1);
 expect(rows[1].y).toBeCloseTo(4.05);
 expect(refineMouth([a,{...b,bridge:true}],1)).toBe(0);
});
