import type {RenderPartition} from '../render/mesh-geometry';

type Index=Uint16Array|Uint32Array;
/** Candidate lookup only. Verify all indices before sharing memory. */
export class SharedTopology{
 private readonly entries=new Map<string,WeakRef<Index>>();
 share(p:RenderPartition){
   const ix=p.indices;
   if(Array.isArray(ix)||ix.length<96||ix.byteLength>1024*1024)return;
   let key=ix.BYTES_PER_ELEMENT+'/'+ix.length;
   for(let i=0;i<12;i++)key+='/'+ix[Math.floor((ix.length-1)*i/11)];
   const other=this.entries.get(key)?.deref();
   if(other&&other.length===ix.length&&other.every((v,i)=>v===ix[i])){
     p.indices=other;return;
   }
   if(this.entries.size>=256)this.entries.delete(this.entries.keys().next().value!);
   this.entries.set(key,new WeakRef(ix));
 }
}
