export interface VegetationPosition { readonly x:number; readonly z:number }

/** Select from one immutable population; a graphics budget never moves trees. */
export class VegetationSelection {
 private readonly population:readonly VegetationPosition[];
 private focus:VegetationPosition|null=null;
 private requested=-1;
 private selected:readonly number[]=[];
 private readonly distances:Float64Array;
 constructor(population:readonly VegetationPosition[],private readonly movementMetres=25){
  if(!Number.isFinite(movementMetres)||movementMetres<=0||population.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.z)))throw new Error('Invalid vegetation population or refresh distance');
  this.population=population.map(p=>Object.freeze({x:p.x,z:p.z}));
  this.distances=new Float64Array(population.length);
 }
 /** Null means no GPU buffer change is necessary. Positions use the source world frame. */
 update(focus:VegetationPosition,count:number):readonly number[]|null {
  if(!Number.isFinite(focus.x)||!Number.isFinite(focus.z)||!Number.isSafeInteger(count)||count<0)throw new Error('Invalid vegetation selection');
  if(this.focus&&this.requested===count&&Math.hypot(focus.x-this.focus.x,focus.z-this.focus.z)<this.movementMetres)return null;
  this.focus={x:focus.x,z:focus.z};this.requested=count;
  // The count-th smallest distance decides: a forest of 14,000 loaded trees is chosen from every 25 m,
  // so distances are sorted as plain numbers, not as objects with their indices.
  const n=this.population.length,distances=this.distances,wanted=Math.min(count,n),next:number[]=[];
  for(let i=0;i<n;i++){const p=this.population[i]!;distances[i]=Math.hypot(p.x-focus.x,p.z-focus.z);}
  if(wanted>0){
   const last=Float64Array.from(distances).sort()[wanted-1]!;
   let ties=wanted;for(let i=0;i<n;i++)if(distances[i]!<last)ties--;
   // Source order keeps the same tree at the same instance slot while membership
   // remains unchanged, even when its distance ranking changes.
   for(let i=0;i<n;i++)if(distances[i]!<last||(distances[i]===last&&ties-->0))next.push(i);
  }
  if(next.length===this.selected.length&&next.every((id,i)=>id===this.selected[i]))return null;
  this.selected=Object.freeze(next);return this.selected;
 }
 get count():number{return this.selected.length;}
}

/** Preserve every original transform bit when selecting grouped foliage cards. */
export function selectVegetationMatrices(source:Float32Array,selected:readonly number[],matricesPerTree:number):Float32Array {
 const stride=16*matricesPerTree;
 if(!Number.isSafeInteger(matricesPerTree)||matricesPerTree<1||source.length%stride!==0)throw new Error('Invalid vegetation matrix layout');
 const output=new Float32Array(selected.length*stride),seen=new Set<number>();
 selected.forEach((index,slot)=>{
  if(!Number.isSafeInteger(index)||index<0||(index+1)*stride>source.length||seen.has(index))throw new Error('Invalid or duplicate vegetation identity');
  seen.add(index);output.set(source.subarray(index*stride,(index+1)*stride),slot*stride);
 });
 return output;
}
