import {expect,it} from 'vitest';
import {weldMouth} from '../src/world/mouth-weld';
it.each([[.02,3],[5,6]])('respects deck separation %f',(h,n)=>{
 const mesh={positions:Float32Array.from([0,0,0,1,0,0,0,0,1,.02,h,0]),indices:Uint32Array.from([0,1,2,3,1,2]),uvs:[]};
 expect(weldMouth(mesh).indices.length).toBe(n);
});
