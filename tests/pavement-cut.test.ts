import {it,expect} from 'vitest';
import {cutPavement} from '../src/world/pavement-cut';
const triangle=(y:number,x=0)=>({positions:Float32Array.of(x,y,0,x,y,4,x+4,y,0),indices:Uint32Array.of(0,1,2),uvs:[0,0,0,1,1,0]});
it('removes a repeated triangle',()=>expect(cutPavement(triangle(0),[triangle(0)]).indices).toHaveLength(0));
it('retains an elevated crossing',()=>expect(cutPavement(triangle(6),[triangle(0)]).indices).toHaveLength(3));
it('cuts a partial overlap and interpolates texture coordinates',()=>{
 const p=cutPavement(triangle(0),[triangle(0,2)]);
 expect(Math.max(...p.uvs.filter((_,i)=>i%2===0))).toBeCloseTo(.5);
});
