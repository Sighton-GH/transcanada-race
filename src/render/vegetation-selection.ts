export interface VegetationPosition { readonly x:number; readonly z:number; /** Height in the route's frame, where it is known. */ readonly y?:number }

/** Select from one immutable population; a graphics budget never moves trees. */
export class VegetationSelection {
 private readonly population:readonly VegetationPosition[];
 private focus:VegetationPosition|null=null;
 private requested=-1;
 private selected:readonly number[]=[];
 constructor(population:readonly VegetationPosition[],private readonly movementMetres=25){
  if(!Number.isFinite(movementMetres)||movementMetres<=0||population.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.z)))throw new Error('Invalid vegetation population or refresh distance');
  this.population=population.map(p=>Object.freeze({x:p.x,z:p.z}));
 }
 /** Null means no GPU buffer change is necessary. Positions use the source world frame. */
 update(focus:VegetationPosition,count:number):readonly number[]|null {
  if(!Number.isFinite(focus.x)||!Number.isFinite(focus.z)||!Number.isSafeInteger(count)||count<0)throw new Error('Invalid vegetation selection');
  if(this.focus&&this.requested===count&&Math.hypot(focus.x-this.focus.x,focus.z-this.focus.z)<this.movementMetres)return null;
  this.focus={x:focus.x,z:focus.z};this.requested=count;
  const size=this.population.length,wanted=Math.min(count,size),away=new Float64Array(size);
  this.population.forEach((p,index)=>{away[index]=Math.hypot(p.x-focus.x,p.z-focus.z);});
  // Everything nearer than the last tree that fits, then as many at exactly its distance as still fit, first come first.
  // Source order keeps the same tree at the same instance slot while membership
  // remains unchanged, even when its distance ranking changes.
  const limit=wanted&&wanted<size?away.slice().sort()[wanted-1]!:Infinity;
  let level=0;if(wanted)for(let i=0;i<size;i++)if(away[i]!<limit)level++;
  const next:number[]=[];if(wanted)for(let i=0;i<size;i++)if(away[i]!<limit)next.push(i);else if(away[i]===limit&&level<wanted){level++;next.push(i);}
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
