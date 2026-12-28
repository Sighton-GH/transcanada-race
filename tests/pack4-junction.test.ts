import {it,expect} from 'vitest';
import {junction} from '../src/world/junction';
const tri=(y=0)=>({positions:new Float32Array([0,y,0,4,y,0,0,y,4]),indices:new Uint32Array([0,1,2]),uvs:[0,0,1,0,0,1]});
for(const mode of ['a','b','c']){
  it(mode+' trims duplicate asphalt',()=>expect(junction(tri(),[tri()],mode).indices.length).toBe(0));
  it(mode+' retains grade separation',()=>expect(junction(tri(6),[tri()],mode).indices.length).toBeGreaterThan(0));
}
import {junctionPaint} from '../src/world/junction';
it('cuts a gore through the supported part of a long segment',()=>{
 const clipped=junctionPaint([{colour:'white',rows:[-1,5].map(v=>({left:[v,0,1],right:[v,0,1.1],v}))}],tri(),'a');
 expect(clipped[0].rows[0].v).toBeCloseTo(0,2);
 expect(clipped[0].rows.at(-1)?.v).toBeCloseTo(2.9,2);
});
import {stitchPlan} from '../src/world/junction-plan';
it('introduces a shared corner where a lane terminates midway along a host edge',()=>{
 const host={mesh:tri(),uvs:tri().uvs};
 const side={mesh:{...tri(),positions:Float32Array.of(0,0,0,2,0,0,0,0,-2)},uvs:tri().uvs};
 stitchPlan([host,side],undefined,'b');
 expect(host.mesh.indices.length).toBeGreaterThan(3);
 expect(host.uvs.length*3).toBe(host.mesh.positions.length*2);
});
import {laneTriangles} from '../src/world/junction-plan';
it('keeps collinear lane contacts without a centre fan',()=>{
 const {indices,altitude}=laneTriangles([0,1,2,3,4],[0,0,0,1,0,0,3,0,0,3,0,2,0,0,2]);
 expect(indices).toHaveLength(9);
 expect(new Set(indices).size).toBe(5);
 expect(altitude).toBeGreaterThan(.05);
});
import {repairFans} from '../src/world/junction-plan';
it('removes a redundant near-edge point but preserves a raised crown',()=>{
 const p=[0,0,0,4,0,0,4,0,4,0,0,4,2,0,.01],uv=[0,0,4,0,4,4,0,4,2,.01];
 for(const raised of [false,true]){
   p[13]=raised?.2:0;
   const f=[0,1,4,1,2,4,2,3,4,3,0,4,0,1,4];
   repairFans(f,p,uv);
   expect(f.length).toBe(raised?12:6);
 }
});
it('closes a three centimetre parallel gap without moving the road',()=>{
 const host={mesh:tri(),uvs:tri().uvs};
 const side={mesh:{...tri(),positions:Float32Array.of(1,0,-.03,3,0,-.03,2,0,-2)},uvs:tri().uvs};
 stitchPlan([host,side],undefined,'a');
 expect(side.mesh.positions[2]).toBeCloseTo(0);
 expect(side.mesh.positions[5]).toBeCloseTo(0);
 expect(host.mesh.indices.length).toBe(9);
});
