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

/** Juvenile conifers. Each tier is a whorl of folded sprays with an
 * overhanging tip. Root and trunk use the adult bark path. */
export function sapling(seed:number,detail:number){
 const tiers=[0,0,3,4,5,6][detail]??0
 const position:number[]=[],normal:number[]=[],part:number[]=[],at:number[]=[],indices:number[]=[]
 const a=seed*2.39996,h=1.16+.42*Math.sin(seed*11)
 const x=Math.cos(a)*1.05,z=Math.sin(a)*1.05
 for(let j=0;j<4&&tiers;j++){
  const t=j*Math.PI/2,c=Math.cos(t),s=Math.sin(t)
  for(let k=0;k<2;k++){
   const r=k?.007:.032
   position.push(x+c*r,k?h:-.11,z+s*r)
   normal.push(c,0,s);part.push(0,.58,k*.32,0);at.push(j*.25,k)
  }
  const i=j*2,b=(i+2)%8
  indices.push(i,i+1,b,b,i+1,b+1)
 }
 for(let j=0;j<tiers;j++){
  const u=j/tiers,y=h*(.33+.67*u),r=h*(.32-.24*u)
  for(let k=0;k<5;k++){
   const t=a+j*2.4+k*2*Math.PI/5,c=Math.cos(t),s=Math.sin(t)
   const start=position.length/3
   for(let i=0;i<4;i++){
    const side=i===1?-.39:i===3?.39:0,reach=i===0?0:i===2?1:.54
    position.push(x+r*(c*reach-s*side),y+r*(i===0?.38:i===2?-.19:-.09),z+r*(s*reach+c*side))
    normal.push(.6*c,.8,.6*s);part.push(0,.5+.5*u,.12+.4*u,1);at.push(.15+.5*u,.5+side)
   }
   indices.push(start,start+1,start+2,start,start+2,start+3)
  }
 }
 return {position:Float32Array.from(position),normal:Float32Array.from(normal),part:Float32Array.from(part),
  at:Float32Array.from(at),indices:Uint16Array.from(indices)}
}
