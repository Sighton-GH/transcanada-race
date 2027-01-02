import {it,expect} from 'vitest';
import {junction} from '../src/world/junction';
const tri=(y=0)=>({positions:new Float32Array([0,y,0,4,y,0,0,y,4]),indices:new Uint32Array([0,1,2]),uvs:[0,0,1,0,0,1]});
{
  it('trims duplicate asphalt',()=>expect(junction(tri(),[tri()]).indices.length).toBe(0));
  it('retains grade separation',()=>expect(junction(tri(6),[tri()]).indices.length).toBeGreaterThan(0));
}
import {junctionPaint} from '../src/world/junction';
it('cuts a gore through the supported part of a long segment',()=>{
 const clipped=junctionPaint([{colour:'white',rows:[-1,5].map(v=>({left:[v,0,1],right:[v,0,1.1],v}))}],tri());
 expect(clipped[0].rows[0].v).toBeCloseTo(0,2);
 expect(clipped[0].rows.at(-1)?.v).toBeCloseTo(2.9,2);
});
import {stitchPlan} from '../src/world/junction-plan';
it('introduces a shared corner where a lane terminates midway along a host edge',()=>{
 const host={mesh:tri(),uvs:tri().uvs};
 const side={mesh:{...tri(),positions:Float32Array.of(0,0,0,2,0,0,0,0,-2)},uvs:tri().uvs};
 stitchPlan([host,side],undefined);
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
 stitchPlan([host,side],undefined);
 expect(side.mesh.positions[2]).toBeCloseTo(0);
 expect(side.mesh.positions[5]).toBeCloseTo(0);
 expect(host.mesh.indices.length).toBe(9);
});
it.each(['a mesh of its own','the mesh of the lanes'])('leaves a wider sheet under the lanes where it is when a side road joins: %s',where=>{
 // Three rows of road 8 m wide with a crown in the middle, and the sheet 10 cm under it, wider than the road and with nothing in between.
 const rows=[0,4,8],road:number[]=[],gravel:number[]=[],f:number[]=[],g:number[]=[];
 rows.forEach((z,i)=>{
  road.push(-4,0,z,0,.06,z,4,0,z);gravel.push(-5,-.1,z,5,-.1,z);
  if(i){for(const a of [3*i-3,3*i-2])f.push(a,a+3,a+1,a+1,a+3,a+4);g.push(2*i-2,2*i,2*i-1,2*i-1,2*i,2*i+1);}
 });
 const lease=(p:number[],ix:number[])=>({mesh:{positions:Float32Array.from(p),indices:Uint32Array.from(ix)},uvs:Array.from({length:p.length/3*2},()=>0)});
 const host=lease(road,f),sheet=lease(gravel,g),side=lease([4,0,2,4,0,6,9,0,6,9,0,2],[0,1,2,0,2,3]);
 const apart=where==='a mesh of its own',both=lease([...road,...gravel],[...f,...g.map(i=>i+road.length/3)]);
 stitchPlan(apart?[host,sheet,side]:[both,side],undefined);
 // Every triangle that reaches the sheet's outer edge belongs to the sheet: none of its corners comes up to the lanes.
 const {positions:p,indices:ix}=(apart?sheet:both).mesh;let seen=0;
 for(let i=0;i<ix.length;i+=3){
  const corners=[0,1,2].map(k=>3*ix[i+k]!);
  if(!corners.some(c=>Math.abs(p[c]!)>4.9&&p[c+1]!<-.09))continue;
  seen++;for(const c of corners)if(Math.abs(p[c]!)<3.9)expect(p[c+1]).toBeLessThan(-.09);
 }
 expect(seen).toBeGreaterThan(0);
 // The road itself still takes the corners of the side road.
 expect((apart?host:both).mesh.indices.length).toBeGreaterThan(apart?f.length:f.length+g.length);
});
it('does not drape a ribbon across an unsupported strip between its two edges',()=>{
 const xs=[0,4],corners=[0,1.4,1.6,3],positions:number[]=[],indices:number[]=[];
 for(const z of corners)for(const x of xs)positions.push(x,0,z);
 // Two independent paved strips leave a 20 cm opening all along the ribbon.
 for(const a of [0,4])indices.push(a,a+1,a+3,a,a+3,a+2);
 const pavement={positions:Float32Array.from(positions),indices:Uint32Array.from(indices)};
 const paint=junctionPaint([{colour:'white',rows:[0,4].map(v=>({left:[v,0,1.35],right:[v,0,1.65],v}))}],pavement);
 expect(paint).toEqual([]);
});

import c35Input from './fixtures/c35-stitch-input.json';
import {pavementGaps} from '../scripts/audit-pavement-edges';
it('stitches the mapped c35 junction without folding a shared corner into the adjacent road',()=>{
 // Clipped production junction input, 4m window at the c35 road mouth near
 // km428.035 (OSM-derived link c35, Cache Creek–Kamloops, tile029). The longer
 // edges extend outside the window; all source vertices and UVs are retained.
 const parts=c35Input.map(s=>({mesh:{positions:Float32Array.from(s.mesh.positions),indices:Uint32Array.from(s.mesh.indices)},uvs:s.uvs}));
 stitchPlan(parts);
 expect(pavementGaps(parts.map(({mesh})=>({mesh,offset:{x:0,y:0,z:0}}))).count).toBe(0);
 const {positions:p,indices}=parts[2].mesh;
 // Plan area, not an audit threshold: at Float32 tile coordinates a
 // collinear residual is <1e-6 m²; before the repair the flipped face was
 // 0.001326 m² and overlaid an adjacent face.
 for(let i=0;i<indices.length;i+=3){
  const [a,b,c]=Array.from(indices.subarray(i,i+3),v=>v*3);
  expect((p[b]-p[a])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c]-p[a])).toBeLessThan(2e-6);
 }
 // The former seam was covered by two different heights. Check six interior
 // probes spread over its length: one actual rendered triangle at each probe,
 // at the former upper pavement height, not merely a missing audit warning.
 const a=[-940.5475463867,130.5946350098],b=[-946.752685546875,132.9954223633],q=[-940.4288330078,130.5874938965];
 const oldTop=[218.9010954954,218.9225919490,218.9584193716,218.9942467943,219.0152999030,219.0208101740];
 for(const [i,t] of [.1,.25,.5,.75,.9,.99].entries()){
  const x=b[0]+t*((a[0]+q[0])/2-b[0]),z=b[1]+t*((a[1]+q[1])/2-b[1]),hits:number[]=[];
  for(const {mesh:{positions,indices}} of parts)for(let k=0;k<indices.length;k+=3){
   const [a,b,c]=Array.from(indices.subarray(k,k+3),v=>v*3);
   const ux=positions[b]-positions[a],uz=positions[b+2]-positions[a+2],vx=positions[c]-positions[a],vz=positions[c+2]-positions[a+2],dx=x-positions[a],dz=z-positions[a+2],area=ux*vz-uz*vx;
   if(Math.abs(area)<1e-8)continue;
   const u=(dx*vz-dz*vx)/area,v=(ux*dz-uz*dx)/area;
   if(Math.min(u,v,1-u-v)>=-1e-8)hits.push(positions[a+1]+u*(positions[b+1]-positions[a+1])+v*(positions[c+1]-positions[a+1]));
  }
  expect(hits).toHaveLength(1);expect(hits[0]).toBeCloseTo(oldTop[i],4);
 }
});
