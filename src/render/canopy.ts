interface Tree {x:number;z:number;heightM:number}
const size=12
/** Ground occlusion in world coordinates so all partitions share the same tree footprints. */
export class Canopy {
 private cells=new Map<number,Tree[]>()
 private key(x:number,z:number){return Math.floor(x/size)*1_000_000+Math.floor(z/size)}
 constructor(trees:readonly Tree[]){
  for(const tree of trees){
   const id=this.key(tree.x,tree.z)
   let cell=this.cells.get(id)
   if(!cell)this.cells.set(id,cell=[])
   cell.push(tree)
  }
 }
 visibility(x:number,z:number){
  let shade=0
  const key=this.key(x,z)
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   const cell=this.cells.get(key+dx*1_000_000+dz)
   if(!cell)continue
   for(const tree of cell){
    const r=Math.min(size,Math.max(2,tree.heightM*.37))
    const d=((tree.x-x)**2+(tree.z-z)**2)/(r*r)
    if(d<1)shade=Math.max(shade,(1-d)**2)
   }
  }
  return 1-.32*shade
 }
}
export function casterCoverage(distance:number,reach:number){
 const t=Math.max(0,Math.min(1,(1-distance/reach)*4))
 return t*t*(3-2*t)
}
