import {expect,it} from 'vitest';
import {stitchPlan} from '../src/world/junction-plan';
/** A strip of pavement along x from station to station, `half` wide to each side of z=0, turned to run along z at `at`. */
function road(stations:readonly (readonly [number,number])[],half:number,at?:number){
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 stations.forEach(([s,y],i)=>{
  for(const o of [-half,half])positions.push(...(at===undefined?[s,y,o]:[at-o,y,s]));
  uvs.push(0,s,1,s);
  if(i){const k=2*i;indices.push(k-2,k-1,k,k,k-1,k+1);}
 });
 return {positions,indices,uvs};
}
const lease=(...parts:ReturnType<typeof road>[])=>{
 const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
 for(const p of parts){const base=positions.length/3;positions.push(...p.positions);indices.push(...p.indices.map(i=>i+base));uvs.push(...p.uvs);}
 return {mesh:{positions:Float32Array.from(positions),indices:Uint32Array.from(indices)},uvs:uvs as readonly number[]};
};
/** Heights of the drawn corners at a distance along the joining road. */
const heights=(p:ArrayLike<number>,z:number,near:number)=>{
 const out:number[]=[];
 for(let i=0;i<p.length;i+=3)if(Math.abs(p[i+2]!-z)<.01&&Math.abs(p[i]!-near)<3)out.push(p[i+1]!);
 return out;
};
// The through road's edge lies at z=4; the other one starts there, a quarter of a metre higher, and runs away from it.
const through=()=>road([[0,0],[30,0]],4),joining=()=>road([[4,.25],[8,.25],[12,.25],[20,.25]],2,15);
it.each([['the highway',()=>{const host=lease(through()),side=lease(joining());stitchPlan([host,side]);return side.mesh.positions;}],
 ['another side road',()=>{const host=lease(road([[0,0],[30,0]],4)),side=lease(through(),joining());
  host.mesh.positions.forEach((_,i,p)=>{if(i%3===2)p[i]!-=100;});stitchPlan([host,side]);return side.mesh.positions;}]] as const)('a road that starts too high beside %s comes down to it over some metres, without a step',(_,build)=>{
 const p=build();
 for(const y of heights(p,4,15))expect(y).toBeCloseTo(0,3);
 for(const y of heights(p,8,15)){expect(y).toBeGreaterThan(.05);expect(y).toBeLessThan(.2);}
 for(const y of heights(p,20,15))expect(y).toBeCloseTo(.25,5);
 expect(heights(p,8,15).length).toBeGreaterThan(0);
});
it('leaves a bridge over the road alone',()=>{
 const host=lease(through()),side=lease(road([[4,6],[8,6],[12,6]],2,15));stitchPlan([host,side]);
 for(let i=1;i<side.mesh.positions.length;i+=3)expect(side.mesh.positions[i]).toBe(6);
});
