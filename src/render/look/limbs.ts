export const limbBudget=[0,0,6,12,18,24]
export function limbs(count:number,height:number,radius:number,cluster:boolean){
 const position=new Float32Array(count*18),normal=new Float32Array(count*18)
 const at=new Float32Array(count*12),part=new Float32Array(count*24),indices=new Uint16Array(count*18)
 for(let i=0;i<count;i++){
  // Reserve the lowest tier for a fallen limb with a broken spur.
  const fallen=cluster&&count>=12&&i<2
  const tier=cluster?Math.floor(i/3):Math.floor(i/2)
  const a=cluster?tier*2.4+(i%3-1)*.48:tier*1.57+i%2*Math.PI
  const x=Math.cos(a),z=Math.sin(a),h=.12+.69*i/count,length=radius*(.88-.64*h)
  for(let j=0;j<6;j++){
   const v=i*6+j,tip=j%2,t=Math.floor(j/2)*2*Math.PI/3
   const u=Math.cos(t),b=Math.sin(t),r=height*(tip?.001:.006)
   position.set([x*length*tip-z*r*u,height*h+r*b+tip*(h-.36)*length,z*length*tip+x*r*u],v*3)
   if(fallen){
    const run=height*(i===0?.135:.055),thickness=height*(i===0?.007:.003)*(1-tip*.36)
    position.set([height*.018+run*tip,height*.004+thickness*b+tip*i*height*.024,height*.025+thickness*u+i*tip*height*.021],v*3)
    normal.set([0,b,u],v*3)
   }else normal.set([-z*u,b,x*u],v*3);
   at.set([j/6,tip],v*2);part.set([0,.68,0,0],v*4)
   if(!tip){const w=i*6+(j+2)%6;indices.set([v,w,w+1,v,w+1,v+1],i*18+j*3)}
  }
 }
 return {position,normal,at,part,indices}
}
