/** A shore cut can create two water-side vertices almost at the same place.
 * Digging their common bed can turn the narrow triangle between those points
 * and a higher dry vertex into a long needle. Collapse only that tiny edge:
 * do not change surveyed corners, dry-bank geometry, or an open tile edge.
 */
export function collapseWetBankSlivers(p:Float32Array,indices:Uint32Array,compatible:(a:number,b:number)=>boolean):Uint32Array {
  const count=p.length/3,limit2=.05*.05,candidates=new Set<number>();
  const dist2=(a:number,b:number)=>(p[a*3]!-p[b*3]!)**2+(p[a*3+1]!-p[b*3+1]!)**2+(p[a*3+2]!-p[b*3+2]!)**2;
  const normal=(a:number,b:number,c:number)=>{
    const ux=p[b*3]!-p[a*3]!,uy=p[b*3+1]!-p[a*3+1]!,uz=p[b*3+2]!-p[a*3+2]!,vx=p[c*3]!-p[a*3]!,vy=p[c*3+1]!-p[a*3+1]!,vz=p[c*3+2]!-p[a*3+2]!;
    return [uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx] as const;
  };
  for(let i=0;i<indices.length;i+=3){
    for(let j=0;j<3;j++){
      const u=indices[i+j]!,v=indices[i+(j+1)%3]!,w=indices[i+(j+2)%3]!;
      if(u===v||dist2(u,v)>=limit2||!compatible(u,v))continue;
      const long2=Math.max(dist2(u,w),dist2(v,w));
      if(long2<=64||Math.hypot(...normal(u,v,w))>=.05*Math.sqrt(long2))continue;
      candidates.add(Math.min(u,v)*count+Math.max(u,v));
    }
  }
  if(!candidates.size)return indices;
  const f=indices.slice(),removed=new Uint8Array(f.length/3),retired=new Set<number>();
  for(const key of candidates){
    const a=Math.floor(key/count),b=key%count;
    if(retired.has(a)||retired.has(b))continue;
    const ringA=new Map<number,number>(),ringB=new Map<number,number>(),together:number[]=[],aroundB:number[]=[];
    for(let i=0;i<f.length;i+=3){
      if(removed[i/3])continue;
      const x=f[i]!,y=f[i+1]!,z=f[i+2]!,hasA=x===a||y===a||z===a,hasB=x===b||y===b||z===b;
      if(!hasA&&!hasB)continue;
      const tri=[x,y,z];
      if(hasA)for(const v of tri)if(v!==a)ringA.set(v,(ringA.get(v)??0)+1);
      if(hasB)for(const v of tri)if(v!==b)ringB.set(v,(ringB.get(v)??0)+1);
      if(hasA&&hasB)together.push(i);else if(hasB)aroundB.push(i);
    }
    // Both endpoint fans must be closed and manifold. The two common
    // neighbours are precisely the other corners of the deleted faces.
    if(together.length!==2||[...ringA.values(),...ringB.values()].some(n=>n!==2))continue;
    const common=[...ringA.keys()].filter(v=>ringB.has(v));
    const opposite=together.map(i=>[f[i]!,f[i+1]!,f[i+2]!].find(v=>v!==a&&v!==b)!);
    if(common.length!==2||!opposite.every(v=>common.includes(v)))continue;
    // Keep the winding and projected area of every surviving face, and
    // exclude a collapse that would introduce a reversed 3D face.
    const safe=aroundB.every(i=>{
      const old=[f[i]!,f[i+1]!,f[i+2]!] as const,next=old.map(v=>v===b?a:v) as [number,number,number];
      const n=normal(...old),m=normal(...next);
      const length2=Math.max(dist2(next[0],next[1]),dist2(next[1],next[2]),dist2(next[2],next[0]));
      if(length2>64&&Math.hypot(...m)<.05*Math.sqrt(length2))return false;
      return n[1]*m[1]>0&&Math.abs(m[1])>=Math.abs(n[1])*.25&&n[0]*m[0]+n[1]*m[1]+n[2]*m[2]>0;
    });
    if(!safe)continue;
    for(const i of together)removed[i/3]=1;
    for(const i of aroundB)for(let j=0;j<3;j++)if(f[i+j]===b)f[i+j]=a;
    retired.add(b);
  }
  if(!retired.size)return indices;
  const out:number[]=[];
  for(let i=0;i<f.length;i+=3)if(!removed[i/3])out.push(f[i]!,f[i+1]!,f[i+2]!);
  return Uint32Array.from(out);
}
