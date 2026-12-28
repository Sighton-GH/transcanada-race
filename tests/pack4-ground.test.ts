import {it,expect} from 'vitest';
import {ditch} from '../src/world/close-ground';
import {GROUND_BUDGET} from '../src/world/ground-budget';
it('grades both banks to a flat invert',()=>{
  expect(ditch(3)).toBe(ditch(3.6));
  expect(ditch(3)).toBeLessThan(ditch(1));
  expect(ditch(6)).toBe(0);
});
it('orders all six budgets, and Minimum gets none',()=>{expect(GROUND_BUDGET).toHaveLength(6);expect(GROUND_BUDGET[0]).toBe(0);expect(GROUND_BUDGET).toEqual([...GROUND_BUDGET].sort((x,y)=>x-y));});
import {rockShape,rockTriangles,type RockForm} from '../src/world/rock-shape';
import {setGroundTier,groundTier} from '../src/world/ground-tier';
const everyRock=(look:(rock:ReturnType<typeof rockShape>,lod:number,form:RockForm)=>void)=>{for(const form of ['ledge','block','boulder'] as const)for(const lod of [0,1,2])for(let seed=0;seed<100;seed++)look(rockShape(form,seed,lod),lod,form);};
it('keeps a buried ring below the crown of every rock, and none grows out of its measure',()=>everyRock(({points,sides})=>{
 for(let i=1;i<sides*3;i+=3)expect(points[i]).toBeLessThan(points[points.length-sides*3+i]!-1);
 for(let i=0;i<points.length;i++)expect(Math.abs(points[i]!)).toBeLessThan(i%3===1?1.5:1.7);
}));
it('makes no two rocks alike, for a known number of triangles',()=>{
 const seen=new Set<string>();everyRock((rock,lod,form)=>{expect(rock.faces.length/3).toBe(rockTriangles(lod));seen.add(form+lod+rock.points.map(v=>v.toFixed(3)));});
 expect(seen.size).toBe(900);expect([0,1,2].map(rockTriangles)).toEqual([13,28,54]);
});
it('follows the graphics level, within its six steps',()=>{
 const old=groundTier();
 try{setGroundTier(5);expect(groundTier()).toBe(5);setGroundTier(9);expect(groundTier()).toBe(5);setGroundTier(-1);expect(groundTier()).toBe(0);}
 finally{setGroundTier(old);}
});
import {segmentBudget} from '../src/world/ground-budget';
it('does not spend the next hundred metres on the first cut',()=>{
 const spend=segmentBudget(50,220,100);
 expect(spend(60,50)).toBe(true);
 expect(spend(99,2)).toBe(false);
 expect(spend(110,100)).toBe(true);
 expect(spend(200,21)).toBe(false);
});
import {allocation} from '../src/world/ground-budget';
it('bounds roots and terrain together on partial sections at all six levels',()=>{
 for(const rate of GROUND_BUDGET){
   const {roots,terrain}=allocation(rate);
   expect(roots+terrain).toBe(rate);
   expect(Math.floor(roots*.37)+Math.floor(terrain*.37)).toBeLessThanOrEqual(Math.floor(rate*.37));
 }
});
it('closes every rock but for its buried underside, all sides facing out',()=>everyRock(({points,faces,sides})=>{
 const directed=new Set<string>();
 for(let k=0;k<faces.length;k+=3)for(let c=0;c<3;c++)directed.add(faces[k+c]!+'>'+faces[k+(c+1)%3]!);
 expect(directed.size).toBe(faces.length);
 for(const edge of directed){const [a,b]=edge.split('>').map(Number) as [number,number];if(a>=sides||b>=sides)expect(directed.has(b+'>'+a),edge).toBe(true);}
 const at=(i:number)=>[points[i*3]!,points[i*3+1]!,points[i*3+2]!] as const;let volume=0;
 for(let k=0;k<faces.length;k+=3){const [a,b,c]=[at(faces[k]!),at(faces[k+1]!),at(faces[k+2]!)];volume+=a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]);}
 expect(volume/6).toBeGreaterThan(.5);
}));
import {closeGround} from '../src/world/close-ground';
import type {WorldRoute} from '../src/world/route';
import type {LandUse} from '../src/world/land-use';
it('leaves the seam between two tiles as it is, so that neighbours with other budgets still meet',()=>{
 // A 45 degree bank beside a straight road, 100 m long, in squares of 10 m.
 const positions:number[]=[],indices:number[]=[],n=11;
 for(let i=0;i<n;i++)for(let j=0;j<n;j++)positions.push(i*10,i*10,j*10);
 for(let i=0;i+1<n;i++)for(let j=0;j+1<n;j++){const a=i*n+j;indices.push(a,a+1,a+n,a+1,a+n+1,a+n);}
 const route={id:'none',length:100,sample:()=>({x:0,y:0,z:0,width:10,heading:0}),project:(x:number,z:number)=>({chainage:z,lateral:x,sample:{y:0,width:10,height:0}})} as unknown as WorldRoute;
 const use={at:()=>0,region:()=>'canyon',waterWithin:()=>false} as unknown as LandUse;
 const old=groundTier();
 const make=(tier:number)=>{
   setGroundTier(tier);
   const tile={mesh:{positions:Float32Array.from(positions),indices:Uint32Array.from(indices)},anchor:{x:0,y:0,z:0}} as unknown as Parameters<typeof closeGround>[0];
   closeGround(tile,route,use,0,100,(x,z)=>({chainage:z,beyond:x}),()=>true)?.();return tile.mesh;
 };
 try{
   const seam=(m:{positions:ArrayLike<number>})=>Array.from({length:m.positions.length/3},(_,i)=>i).filter(i=>m.positions[i*3+2]===0).map(i=>[m.positions[i*3],m.positions[i*3+1]]).sort((a,b)=>a[0]!-b[0]!);
   const high=make(3),top=make(5);
   expect(high.indices.length).toBeGreaterThan(indices.length);
   expect(seam(high)).toHaveLength(n);expect(seam(top)).toEqual(seam(high));
   expect(make(0).positions).toEqual(Float32Array.from(positions));
 }finally{setGroundTier(old);}
});
