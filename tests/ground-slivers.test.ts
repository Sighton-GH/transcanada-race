import {expect,it} from 'vitest';
import {edgeAprons} from '../src/world/edge-aprons';
import {stitchPlan} from '../src/world/junction-plan';
import {refine,takeIn} from '../src/world/refine-ground';
import {cutStructureBed} from '../src/world/structure-bed';

/** Twice the area over the longest side, as the ground's own check measures how thin a triangle is. */
function thinnest(p:ArrayLike<number>,f:ArrayLike<number>){
  let least=Infinity;
  for(let i=0;i<f.length;i+=3){
    const at=(k:number)=>[0,1,2].map(c=>p[f[i+k]!*3+c]!),[a,b,c]=[at(0),at(1),at(2)],u=b!.map((v,k)=>v-a![k]!),w=c!.map((v,k)=>v-a![k]!);
    const twice=Math.hypot(u[1]!*w[2]!-u[2]!*w[1]!,u[2]!*w[0]!-u[0]!*w[2]!,u[0]!*w[1]!-u[1]!*w[0]!);
    if(twice<1e-6)continue;
    least=Math.min(least,twice/Math.max(Math.hypot(...u),Math.hypot(...w),Math.hypot(...u.map((v,k)=>v-w[k]!))));
  }
  return least;
}
const area=(p:ArrayLike<number>,f:ArrayLike<number>)=>{
  let sum=0;
  for(let i=0;i<f.length;i+=3){const [a,b,c]=[f[i]!*3,f[i+1]!*3,f[i+2]!*3];sum+=((p[b+2]!-p[a+2]!)*(p[c]!-p[a]!)-(p[b]!-p[a]!)*(p[c+2]!-p[a+2]!))/2;}
  return sum;
};

it('takes a corner that lies on the side of the next triangle into it, and leaves no sliver',()=>{
  // The new corner 4 lies 1 cm beside the line from 0 to 1.
  const p=[0,0,0,10,0,0,5,0,8,5,0,-8,4,0,.01],f=[0,2,1,0,1,3],cut=[0,4,1,0,2,4,2,1,4,0,1,3],before=area(p,cut);
  expect(area(p,f)).toBeCloseTo(before,6);
  expect(takeIn(cut,p,4)).toEqual([[0,3]]);
  expect(area(p,cut)).toBeCloseTo(before,6);
  expect(thinnest(p,cut)).toBeGreaterThan(1);
});
it('leaves the old corners and a real bend alone',()=>{
  const p=[0,0,0,10,0,0,5,0,8,5,0,-8,4,0,.01],old=[0,4,1,0,2,4,2,1,4,0,1,3];
  expect(takeIn([...old],p,5)).toEqual([]);
  p[14]=.3;
  expect(takeIn([...old],p,4)).toEqual([]);
});
it('keeps the kinds of ground with their triangles where a sliver goes',()=>{
  // A long thin triangle whose far side is cut close to its corner.
  const mesh={positions:Float32Array.of(0,0,0,12,0,0,6,0,.08,6,0,-8),indices:Uint32Array.of(0,2,1,0,1,3),groundCover:{rock:[0,1,3]}};
  const bed={mesh:mesh as never as Parameters<typeof refine>[0]['mesh'],anchor:{x:0,y:0,z:0}},before=area(mesh.positions,mesh.indices);
  refine(bed,1,(_x,_z,len)=>len>11?.5:0);
  const f=bed.mesh.indices,cover=bed.mesh.groundCover!.rock!;
  expect(area(bed.mesh.positions,f)).toBeCloseTo(before,4);
  // The list is still a part of the triangles, in their order.
  let j=0;for(let i=0;i<f.length;i+=3)if(j<cover.length&&[0,1,2].every(k=>f[i+k]===cover[j+k]))j+=3;
  expect(j).toBe(cover.length);
});
it('makes one line of a low step in the ground under concrete',()=>{
  const slab={positions:[-5,1,-5,20,1,-5,-5,1,20],indices:[0,2,1]};
  const p=Float32Array.of(0,1.02,0,0,1.15,.04,10,1.15,.04,10,1.02,0,0,1.02,3);
  cutStructureBed(p,slab);
  expect([...p.slice(3,6)]).toEqual([...p.slice(0,3)]);
  expect([...p.slice(6,9)]).toEqual([...p.slice(9,12)]);
  // A place three metres off stays where it is.
  expect(p[14]).toBe(3);
  expect(thinnest(p,[0,1,2,0,2,3])).toBe(Infinity);
});
it('sends no slope out along a narrow notch, whose two sides face each other',()=>{
  // Earth a metre up with a notch 40 cm wide and 10 m long, over lower ground; the notch ends in the first corner.
  const top=[0,1,0,10,1,.2,10,1,20,-20,1,20,-20,1,-20,10,1,-20,10,1,-.2],faces=[0,1,2,0,2,3,0,3,4,0,4,5,0,5,6].flatMap((v,i,all)=>i%3?[]:[v,all[i+2]!,all[i+1]!]);
  const ground={positions:Float32Array.from([...top,-40,0,-40,40,0,-40,40,0,40,-40,0,40]),indices:Uint32Array.from([...faces,7,9,8,7,10,9])};
  const made=edgeAprons([{positions:new Float32Array(),indices:new Uint32Array()}],ground);
  const p=made.positions,at=[...Array(p.length/3).keys()].find(v=>Math.hypot(p[v*3]!,p[v*3+2]!)<.01&&p[v*3+1]!>.9)!;
  expect(Math.hypot(p[at*3+3]!,p[at*3+5]!)).toBeLessThan(.05);
});
it('takes the earth along, up and sideways, where the edge of a side road moves onto the road it meets',()=>{
  const road={mesh:{positions:Float32Array.of(0,0,0,0,0,20,-6,0,20,-6,0,0),indices:Uint32Array.of(0,2,1,0,3,2)},uvs:[0,0,0,0,0,0,0,0]};
  // Its end stands 4 cm off the road's edge and 10 cm too low.
  const side={mesh:{positions:Float32Array.of(.04,-.1,8,.04,-.1,12,9,-.1,12,9,-.1,8),indices:Uint32Array.of(0,1,2,0,2,3)},uvs:[0,0,0,0,0,0,0,0]};
  const earth={positions:Float32Array.of(.04,-.1,8,.04,-.2,7.2,.04,-.3,4)};
  stitchPlan([road,side] as never,undefined,earth);
  const [x,y,,,near,,,far]=earth.positions;
  expect(x).toBeCloseTo(0,3);expect(y).toBeCloseTo(0,3);
  // A little way out it goes along in part, and farther off not at all.
  expect(near!).toBeGreaterThan(-.18);expect(near!).toBeLessThan(-.1);
  expect(far!).toBeCloseTo(-.3,5);
});
