import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { FAR_TREES, HILL_TREES, HillForest } from '../src/render/hill-forest';
import { LAND_COVER, LAND_PLACE, LandState } from '../src/render/land-shader';

it('keeps draw-only hillside populations and density while varying mountain row pictures', () => {
 const engine=new NullEngine(), context={drawImage(){},clearRect(){},save(){},restore(){},scale(){},canvas:{},createImageData:()=>({data:[]}),putImageData(){}};
 engine.createCanvas=(width,height)=>({width,height,getContext:()=>context,remove(){}}) as unknown as ReturnType<NullEngine['createCanvas']>;
 const scene=new Scene(engine),n=41,step=35,positions:number[]=[],normals:number[]=[],indices:number[]=[],place:number[]=[],cover:number[]=[];
 for(let r=0;r<n;r++)for(let c=0;c<n;c++){
  positions.push(c*step,c*step*.12,r*step);normals.push(-.12,.992,0);
  place.push(400+c*step*.12,r<n/2?0.2:0,r<n/2?0:0.65,0);
  cover.push(0,1,1,900+c*step);
 }
 for(let r=0;r<n-1;r++)for(let c=0;c<n-1;c++){const a=r*n+c;indices.push(a,a+n,a+1,a+1,a+n,a+n+1);}
 const ground=new Mesh('slope',scene),data=new VertexData();Object.assign(data,{positions,normals,indices});data.applyToMesh(ground);ground.setVerticesData(LAND_PLACE,place,false,4);ground.setVerticesData(LAND_COVER,cover,false,4);
 const plant=(kind:typeof FAR_TREES)=>{
  const forest=new HillForest(scene,new LandState(),kind);(forest as unknown as {painted:number}).painted=99;forest.setShare(1);forest.add([{mesh:ground}],'woods');
  for(let i=0;i<200&&!forest.meshes.length;i++)forest.update(30);
  const mesh=forest.meshes[0]!,hash=createHash('sha256');
  for(const key of ['position','normal',LAND_PLACE,'hillCard'])hash.update(Buffer.from(Float32Array.from(mesh.getVerticesData(key)!).buffer));
  hash.update(Buffer.from(Uint32Array.from(mesh.getIndices()!).buffer));
  const uv=Float32Array.from(mesh.getVerticesData('uv')!),columns=new Set<number>();
  for(let i=0;i<uv.length;i+=8)columns.add(Math.floor(uv[i]!*8));
  return {forest,mesh,digest:hash.digest('hex'),uv,columns,count:mesh.getTotalIndices()/6};
 };
 try{
  const a=plant(FAR_TREES),b=plant(FAR_TREES),hill=plant(HILL_TREES);
  // Baseline from the old two-row atlas: every bit other than UV selection
  // must remain the same, including blade order, height, climate and geometry.
  expect(a.count).toBe(1010);expect(a.digest).toBe('a71520f69e2351a36098e17843f35b2560bf9269c5dd610e0206e879283856ea');
  expect(hill.count).toBe(16353);expect(hill.digest).toBe('4ae300da647024205609d57ddf28c777341c15787dd598e271a120dec240641c');
  expect(a.digest).toBe(b.digest);expect(a.uv).toEqual(b.uv);expect(a.count).toBeGreaterThan(250);
  expect(a.columns.size).toBe(8);
  a.forest.setShare(.6);expect(a.mesh.subMeshes[0]!.indexCount/6).toBe(Math.floor(a.count*.6));
  expect(a.mesh.isPickable).toBe(false);expect(a.mesh.getIndices()).toBeInstanceOf(Uint32Array);
  a.forest.dispose();b.forest.dispose();hill.forest.dispose();
 }finally{scene.dispose();engine.dispose();}
});
