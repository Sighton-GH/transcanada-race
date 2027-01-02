import {expect,it,vi} from 'vitest';
import type {Mesh} from '@babylonjs/core/Meshes/mesh';
import {HillForest} from '../src/render/hill-forest';

type Job={run:Generator<void,void,void>;held:()=>boolean};
type Stand={mesh:Mesh;full:number;key?:string};
function fixture(){
 const jobs:Job[]=[],stands=new Set<Stand>(),made:string[]=[],closed:string[]=[];
 const mesh={setEnabled:vi.fn(),dispose:vi.fn(),subMeshes:[{indexCount:0}]} as unknown as Mesh;
 const forest=Object.assign(Object.create(HillForest.prototype) as object,{
  jobs,stands,hidden:new Set<string>(),share:0,painted:99,on:true,revision:0,
  *plant(_grounds:readonly {mesh:Mesh}[],key:string,done:(s:Stand)=>void){
   try{yield;made.push(key);done({mesh,full:10});}finally{closed.push(key);}
  },
 }) as unknown as HillForest;
 return {forest,jobs,stands,made,closed,mesh};
}
it('releases canceled tile jobs while the hill forest is disabled at Minimum',()=>{
 const h=fixture(),keep=h.forest.add([],'retained');
 for(let i=0;i<200;i++){const release=h.forest.add([],String(i));release();release();h.forest.update();}
 expect(h.jobs).toHaveLength(1);
 expect(h.forest.idle).toBe(true);
 expect(h.made).toEqual([]);
 h.forest.setShare(1);h.forest.update(100);
 expect(h.made).toEqual(['retained']);expect(h.jobs).toHaveLength(0);
 keep();keep();expect(h.mesh.dispose).toHaveBeenCalledTimes(1);
});
it('closes a partly planted job and preserves an independently hidden tile on replacement',()=>{
 const h=fixture(),release=h.forest.add([],'hidden');
 h.forest.show('hidden',false);h.jobs[0]!.run.next();
 release();expect(h.closed).toEqual(['hidden']);expect(h.jobs).toHaveLength(0);
 const replacement=h.forest.add([],'hidden');h.forest.setShare(1);h.forest.update(100);
 expect(h.made).toEqual(['hidden']);expect(h.mesh.setEnabled).toHaveBeenLastCalledWith(false);
 h.forest.show('hidden',true);expect(h.mesh.setEnabled).toHaveBeenLastCalledWith(true);
 replacement();expect(h.mesh.dispose).toHaveBeenCalledTimes(1);
});
