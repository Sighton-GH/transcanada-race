/** Paired pinnae on a curved stem. Appended to the tree prototype so a
 * stand needs no more material slots, instance data or draw calls. */
export function fernFan(seed:number,detail:number){
 const count=[0,0,3,5,7,9][detail]??0
 const position:number[]=[],normal:number[]=[],part:number[]=[],at:number[]=[],indices:number[]=[]
 const root=seed*2.39996
 const cx=.67*Math.sin(root),cz=.67*Math.cos(root)
 for(let i=0;i<count;i++){
  const a=i*2.39996+root,dx=Math.cos(a),dz=Math.sin(a)
  const length=.56+.19*Math.sin(i*17.3+seed)
  const add=(u:number,side:number,fold:number)=>{
   const x=u*length,y=.06+length*(1.76*u-1.36*u*u)+fold
   const slope=1.76-2.72*u,n=1/Math.hypot(1,slope)
   position.push(cx+dx*x-dz*side,y,cz+dz*x+dx*side)
   normal.push(-slope*dx*n,n,-slope*dz*n)
   part.push(0,.68+.24*u,u*.14,1)
   at.push(u,side+.5)
   return position.length/3-1
  }
  let left=add(0,-.009,-.105),right=add(0,.009,-.105)
  const pairs=detail>=4?7:4
  for(let j=1;j<=pairs;j++){
   const u=j/pairs,w=.013+.103*Math.sin(Math.PI*u)
   const l=add(u,-.008,0),r=add(u,.008,0)
   indices.push(left,l,right,right,l,r)
   for(const side of [-1,1]){
    const base=side<0?left:right,tip=side<0?l:r
    const mid=add(u-.03,side*w*.73,.025),end=add(u+.08,side*w,-.009)
    indices.push(base,mid,tip,mid,end,tip)
   }
   left=l;right=r
  }
 }
 return {position:Float32Array.from(position),normal:Float32Array.from(normal),
  part:Float32Array.from(part),at:Float32Array.from(at),indices:Uint16Array.from(indices)}
}
