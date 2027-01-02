import { expect, it } from 'vitest';
import { firstBadFloat } from './support/float-upload-check';

function previous(what:string,data:Float32Array):number {
 for(let i=0;i<data.length;i++)if(Number.isNaN(data[i])||!Number.isFinite(data[i])&&what.startsWith('uniformMatrix'))return i;
 return -1;
}
it('reports the exact first invalid WebGL float with unchanged NaN/infinity rules',()=>{
 for(const length of [0,1,4,16,255,256,257,4096]){
  const data=Float32Array.from({length},(_,i)=>Math.sin(i)*100);
  for(const what of ['bufferData','bufferSubData','texImage2D','uniform1fv','uniformMatrix4fv']){
   expect(firstBadFloat(what,data)).toBe(previous(what,data));
   if(!length)continue;
   for(const value of [NaN,Infinity,-Infinity]){
    for(const at of [0,Math.floor(length/2),length-1]){
     const change=Float32Array.from(data);change[at]=value;
     if(at<length-1)change[length-1]=NaN;
     expect(firstBadFloat(what,change)).toBe(previous(what,change));
    }
   }
  }
 }
});
