/** Reusable double precision staging. Do not round world positions before
 * subtracting the first clump's origin, or the grass moves at long chainage. */
export class BladeOrder {
  values=new Float64Array(0);
  private order=new Uint32Array(0);
  length=0;
  add(own:number,cos:number,sin:number,tall:number,x:number,y:number,z:number,turn:number,shade:number,patch:number){
    if(this.length===this.order.length){
      const size=Math.max(256,this.length*2);
      const next=new Float64Array(size*10);
      next.set(this.values);this.values=next;
      const order=new Uint32Array(size);
      order.set(this.order);this.order=order;
    }
    let i=this.length*10;
    this.order[this.length++]=i;
    const a=this.values;
    a[i++]=own;a[i++]=cos;a[i++]=sin;a[i++]=tall;a[i++]=x;
    a[i++]=y;a[i++]=z;a[i++]=turn;a[i++]=shade;a[i]=patch;
  }
  sorted(){
    const a=this.values;
    return this.order.subarray(0,this.length).sort((i,j)=>a[i]-a[j]);
  }
}
