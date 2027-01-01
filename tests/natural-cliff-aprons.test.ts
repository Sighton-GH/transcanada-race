import {it,expect} from 'vitest';
import {edgeAprons} from '../src/world/edge-aprons';
// 50 faces from actual Three Valley Gap stage04, translated to local metres.
const src={positions:[16,50.64321899,-32,16,30.584198,-16,32,37.49688721,-16,32,57.79486084,-32,0,43.20806885,-32,0,23.27909851,-16,-16,35.28491211,-32,-16,15.84173584,-16,-32,26.93365479,-32,-32,7.85166931,-16,-48,18.94262695,-32,-48,-0.12095642,-16,16,-71.43800354,16,16,-84.24180603,32,32,-80.51812744,32,32,-4.06922913,16,0,-75.1932373,16,0,-87.95018005,32,-16,-78.71154785,16,-16,-91.55133057,32,-24,-86.79998779,24,-32,-82.15605164,16,-32,-95.08912659,32,-24,-93.25053406,32,16,10.15689087,0,32,16.88023376,0,0,2.94210815,0,-16,-4.48823547,0,-32,-69.45072937,0,-40,-90.52410889,24,-48,-86.12916565,16,-48,-73.4535675,0,48,44.11923218,-16,48,-76.7835083,32,48,2.05142212,16,48,23.16876221,0],indices:[0,1,2,0,2,3,4,5,1,4,1,0,6,7,5,6,5,4,8,9,7,8,7,6,10,11,9,10,9,8,12,13,14,12,14,15,16,17,13,16,13,12,18,19,17,18,17,16,20,21,22,20,22,23,20,23,19,20,19,18,20,18,21,24,12,15,24,15,25,26,16,12,26,12,24,1,24,25,1,25,2,5,26,24,5,24,1,27,18,16,27,16,26,28,21,18,28,18,27,7,27,26,7,26,5,9,28,27,9,27,7,29,22,21,29,21,30,31,30,21,31,21,28,11,31,28,11,28,9,3,2,32,15,14,33,15,33,34,25,15,34,25,34,35,2,25,35,2,35,32]};
it('does not duplicate the steep dry hillside at Three Valley Gap',()=>{
 const ground={positions:Float32Array.from(src.positions),indices:Uint32Array.from(src.indices)};
 const made=edgeAprons([],ground);
 let target=0;
 for(let i=0;i<made.indices.length;i+=3){
  const v=[made.indices[i]!,made.indices[i+1]!,made.indices[i+2]!],x=v.reduce((s,j)=>s+made.positions[3*j]!,0)/3,z=v.reduce((s,j)=>s+made.positions[3*j+2]!,0)/3;
  if(x>=-28&&x<=12&&z>=-.1&&z<=2)target++;
 }
 expect(target).toBe(0);
});
it('retains the same edge treatment for an eligible pavement source',()=>{
 const p=Float32Array.from(src.positions),road:number[]=[],land:number[]=[];
 for(let i=0;i<src.indices.length;i+=3){
  const [a,b,c]=src.indices.slice(i,i+3).map((j:number)=>j*3),u=[p[b]!-p[a]!,p[b+1]!-p[a+1]!,p[b+2]!-p[a+2]!],v=[p[c]!-p[a]!,p[c+1]!-p[a+1]!,p[c+2]!-p[a+2]!];
  const normal=[u[1]!*v[2]!-u[2]!*v[1]!,u[2]!*v[0]!-u[0]!*v[2]!,u[0]!*v[1]!-u[1]!*v[0]!];
  (Math.abs(normal[1]!)<.45*Math.hypot(...normal)?land:road).push(...src.indices.slice(i,i+3));
 }
 const made=edgeAprons([{positions:p,indices:Uint32Array.from(road)}],{positions:p,indices:Uint32Array.from(land)});
 let target=0;
 for(let i=0;i<made.indices.length;i+=3){
  const v=[made.indices[i]!,made.indices[i+1]!,made.indices[i+2]!],x=v.reduce((s,j)=>s+made.positions[3*j]!,0)/3,z=v.reduce((s,j)=>s+made.positions[3*j+2]!,0)/3;
  if(x>=-28&&x<=12&&z>=-.1&&z<=2)target++;
 }
 expect(target).toBeGreaterThan(0);
});
