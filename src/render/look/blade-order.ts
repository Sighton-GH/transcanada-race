/** Reusable double precision staging. Do not round world positions before
 * subtracting the first clump's origin, or the grass moves at long chainage. */
export class BladeOrder {
  values=new Float64Array(0);
  /** Colour of each clump and how much of it is straw, four numbers each, in the order they were added. */
  tints=new Float32Array(0);
  private order=new Uint32Array(0);
  private scratch=new Uint32Array(0);
  private readonly buckets=new Uint32Array(4*256);
  length=0;
  add(own:number,cos:number,sin:number,tall:number,x:number,y:number,z:number,turn:number,shade:number,patch:number,red=0,green=0,blue=0,straw=0){
    if(this.length===this.order.length){
      const size=Math.max(256,this.length*2);
      const next=new Float64Array(size*10);
      next.set(this.values);this.values=next;
      const tints=new Float32Array(size*4);
      tints.set(this.tints);this.tints=tints;
      const order=new Uint32Array(size);
      order.set(this.order);this.order=order;
    }
    const tint=this.length*4,tints=this.tints;
    tints[tint]=red;tints[tint+1]=green;tints[tint+2]=blue;tints[tint+3]=straw;
    let i=this.length*10;
    this.order[this.length++]=i;
    const a=this.values;
    a[i++]=own;a[i++]=cos;a[i++]=sin;a[i++]=tall;a[i++]=x;
    a[i++]=y;a[i++]=z;a[i++]=turn;a[i++]=shade;a[i]=patch;
  }
  sorted(){
    if(this.scratch.length<this.length)this.scratch=new Uint32Array(this.order.length);
    return sortedOffsets(this.values,this.order.subarray(0,this.length),this.scratch,this.buckets);
  }
}

/** Return offsets into the source in ascending order of their random values.
 * Both hill and verge generators make unsigned words divided by 2^32. Stable
 * byte passes preserve the original order of equal values. */
export function sortedOffsets(a:ArrayLike<number>,order:Uint32Array,scratch:Uint32Array,b:Uint32Array):Uint32Array{
  const n=order.length;
  if(n<128)return order.sort((i,j)=>a[i]-a[j]);
  b.fill(0);
  for(let i=0;i<n;i++){
    const key=a[order[i]]*4294967296;
    // Also accept arbitrary density values without rounding them into the generator's range.
    if((key>>>0)!==key)return order.sort((i,j)=>a[i]-a[j]);
    b[key&255]++;b[256+((key>>>8)&255)]++;b[512+((key>>>16)&255)]++;b[768+(key>>>24)]++;
  }
  let from=order,to=scratch;
  for(let shift=0;shift<32;shift+=8){
    const base=shift*32;
    let next=0;
    for(let j=base;j<base+256;j++){
      const count=b[j];b[j]=next;next+=count;
    }
    for(let i=0;i<n;i++){
      const k=from[i],byte=(a[k]*4294967296>>>shift)&255;
      to[b[base+byte]++]=k;
    }
    const swap=from;from=to;to=swap;
  }
  return order;
}
