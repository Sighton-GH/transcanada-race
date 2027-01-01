import {it,expect} from 'vitest';
import {collapseWetBankSlivers} from '../src/world/wet-bank-slivers';

// Exact post-cut incident faces from the Three Valley Gap source tile,
// translated into a small local frame. Both short-edge endpoints are wet.
const p=Float32Array.of(2,10.364395142,-2,0.444335938,0.020553589,0.317382812,3.69921875,0.010002136,0.37890625,3.5,0.011657715,2.5,0,9.016410828,0,-0.30859375,0.023002625,0.30859375,1.518554688,0.017616272,1.481445312,0.398620605,0.020706177,0.316238403,3.345703125,0.012237549,2.654296875);
const f=Uint32Array.of(0,1,2,1,3,2,0,4,1,5,6,7,1,6,8,5,7,4,3,1,8,1,4,7,1,7,6);
const compatible=(a:number,b:number)=>[1,7].includes(a)&&[1,7].includes(b);
const boundary=(faces:Uint32Array)=>{
 const count=new Map<string,number>();
 for(let i=0;i<faces.length;i+=3)for(let j=0;j<3;j++){
  const a=faces[i+j]!,b=faces[i+(j+1)%3]!,key=Math.min(a,b)+':'+Math.max(a,b);
  count.set(key,(count.get(key)??0)+1);
 }
 return [...count].filter(([,n])=>n===1).map(([k])=>k).sort();
};
const area=(faces:Uint32Array)=>{
 let sum=0;
 for(let i=0;i<faces.length;i+=3){
  const a=faces[i]!*3,b=faces[i+1]!*3,c=faces[i+2]!*3;
  sum+=((p[b]!-p[a]!)*(p[c+2]!-p[a+2]!)-(p[b+2]!-p[a+2]!)*(p[c]!-p[a]!))/2;
 }
 return sum;
};
it('collapses precisely the 4.6 cm wet edge supporting the captured 9 m needle',()=>{
 const out=collapseWetBankSlivers(p,f,compatible);
 expect(out).toHaveLength(f.length-6);
 expect(out.includes(7)).toBe(false);
 expect(out.includes(1)).toBe(true);
 expect(boundary(out)).toEqual(boundary(f));
 expect(area(out)).toBeCloseTo(area(f),5);
});
it('does not collapse an open boundary, a nonmanifold fan, or incompatible water',()=>{
 expect(collapseWetBankSlivers(p,f,()=>false)).toBe(f);
 const open=f.slice(3);
 expect(collapseWetBankSlivers(p,open,compatible)).toBe(open);
 const pinched=Uint32Array.of(...f,1,3,8);
 expect(collapseWetBankSlivers(p,pinched,compatible)).toBe(pinched);
});
