import {TREE_COLLIDER_RADIUS_M,TREE_COLLIDER_REFRESH_M} from '../world/tree-fall';
/** Planted cards are opaque inside this share of their reach. */
export const PLANTED_WHOLE=.84;

/** The collision field can lag the car by its refresh distance. Keep its trees
 * opaque even while the selection lags too, or a chase camera trails the car.
 * Keep a further band of cards for the existing distance transition. */
export const VEGETATION_REFRESH_M=25,PLANTED_CAMERA_MARGIN_M=40,PLANTED_FADE_MARGIN_M=36;
export const PLANTED_MIN_REACH_M=Math.ceil((TREE_COLLIDER_RADIUS_M+TREE_COLLIDER_REFRESH_M+VEGETATION_REFRESH_M+PLANTED_CAMERA_MARGIN_M)/PLANTED_WHOLE);
export const PLANTED_RESERVE_M=PLANTED_MIN_REACH_M+PLANTED_FADE_MARGIN_M;
export const plantedReach=(farthestM:number):number=>Math.max(PLANTED_MIN_REACH_M,farthestM-PLANTED_FADE_MARGIN_M);

/** Select one rank without sorting every resident tree. Three-way
 * partitioning handles identical distances; a bounded sort fallback
 * avoids pathological pivot work on unusual spatial populations. */
function rankDistance(values:Float64Array,k:number):number {
 let lo=0,hi=values.length-1,remaining=2*Math.ceil(Math.log2(values.length+1));
 while(lo<hi){
  if(hi-lo<24||remaining--<=0){values.subarray(lo,hi+1).sort();return values[k]!;}
  const x=values[lo]!,y=values[(lo+hi)>>>1]!,z=values[hi]!;
  const pivot=x<y?(y<z?y:x<z?z:x):(x<z?x:y<z?z:y);
  let left=lo,right=hi,i=lo;
  while(i<=right){
   const value=values[i]!;
   if(value<pivot){values[i++]=values[left]!;values[left++]=value;}
   else if(value>pivot){values[i]=values[right]!;values[right--]=value;}
   else i++;
  }
  if(k<left)hi=left-1;else if(k>right)lo=right+1;else return pivot;
 }
 return values[k]!;
}

export interface VegetationPosition { readonly x:number; readonly z:number; /** Height in the route's frame, where it is known. */ readonly y?:number }

/** Select from one immutable population; a graphics budget never moves trees. */
export class VegetationSelection {
 private readonly coordinates:Float64Array;
 private distances?:Float64Array;
 private ranked?:Float64Array;
 private focus:VegetationPosition|null=null;
 private requested=-1;
 private selected:readonly number[]=[];
 constructor(population:readonly VegetationPosition[],private readonly movementMetres=VEGETATION_REFRESH_M,private readonly reserveMetres=0){
  if(!Number.isFinite(movementMetres)||movementMetres<=0||!Number.isFinite(reserveMetres)||reserveMetres<0)throw new Error('Invalid vegetation population or refresh distance');
  // Take a snapshot once per tile change without making another object per tree.
  this.coordinates=new Float64Array(population.length*2);
  for(let i=0;i<population.length;i++){
   const p=population[i]!;
   if(!Number.isFinite(p.x)||!Number.isFinite(p.z))throw new Error('Invalid vegetation population or refresh distance');
   this.coordinates[i*2]=p.x;this.coordinates[i*2+1]=p.z;
  }
 }
 /** Null means no GPU buffer change is necessary. Positions use the source world frame. */
 update(focus:VegetationPosition,count:number):readonly number[]|null {
  if(!Number.isFinite(focus.x)||!Number.isFinite(focus.z)||!Number.isSafeInteger(count)||count<0)throw new Error('Invalid vegetation selection');
  if(this.focus&&this.requested===count&&Math.hypot(focus.x-this.focus.x,focus.z-this.focus.z)<this.movementMetres)return null;
  this.focus={x:focus.x,z:focus.z};this.requested=count;
  const points=this.coordinates,size=points.length/2;let wanted=Math.min(count,size);
  // When every planted tree fits, moving the camera cannot change this set.
  if(wanted===size||wanted===0&&this.reserveMetres===0){
   if(wanted===this.selected.length)return null;
   const all:number[]=[];for(let i=0;i<wanted;i++)all.push(i);
   this.selected=Object.freeze(all);return this.selected;
  }
  const away=this.distances??=new Float64Array(size),ranked=this.ranked??=new Float64Array(size);
  let reserved=0;for(let i=0;i<size;i++){const d=away[i]=Math.hypot(points[2*i]!-focus.x,points[2*i+1]!-focus.z);if(d<=this.reserveMetres)reserved++;}
  if(this.reserveMetres>0)wanted=Math.max(wanted,reserved);
  if(wanted===0||wanted===size){
   if(wanted===this.selected.length)return null;
   this.selected=Object.freeze(Array.from({length:wanted},(_,i)=>i));return this.selected;
  }
  // Everything nearer than the last tree that fits, then as many at exactly its distance as still fit, first come first.
  // Source order keeps the same tree at the same instance slot while membership
  // remains unchanged, even when its distance ranking changes.
  ranked.set(away);const limit=rankDistance(ranked,wanted-1);
  let level=0;for(let i=0;i<size;i++)if(away[i]!<limit)level++;
  const next:number[]=[];for(let i=0;i<size;i++)if(away[i]!<limit)next.push(i);else if(away[i]===limit&&level<wanted){level++;next.push(i);}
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
