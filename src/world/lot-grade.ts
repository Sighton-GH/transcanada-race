// Project only edges entirely within a mapped lot. State 1 pins the boundary
// next to reserved roadwork, state 2 allows a cut or fill.
export function gradeLots(p:Float32Array,ix:Uint32Array,state:Uint8Array,adjust:boolean){
  const edges:number[]=[];
  for(let k=0;k<ix.length;k+=3){
    for(let j=0;j<3;j++){
      const a=ix[k+j],b=ix[k+(j+1)%3];
      if(!state[a]||!state[b])continue;
      const u=a*3,v=b*3,d=Math.hypot(p[u]-p[v],p[u+2]-p[v+2]);
      if(d>.01)edges.push(u,v,d);
    }
  }
  if(adjust)for(let pass=0;pass<48;pass++){
    let change=0;
    for(let k=0;k<edges.length;k+=3){
      const i=pass%2?edges.length-k-3:k,u=edges[i],v=edges[i+1];
      const a=state[u/3]===2,b=state[v/3]===2;
      if(!a&&!b)continue;
      const limit=.04*edges[i+2],dy=p[v+1]-p[u+1];
      const delta=(dy-Math.max(-limit,Math.min(limit,dy)))/(a&&b?2:1);
      if(a)p[u+1]+=delta;
      if(b)p[v+1]-=delta;
      change=Math.max(change,Math.abs(delta));
    }
    for(let i=0;i<ix.length;i+=3)change=Math.max(change,projectLot(p,state,ix[i],ix[i+1],ix[i+2]));
    if(change<.001)break;
  }
  let grade=0,x=0,z=0;
  for(let k=0;k<edges.length;k+=3){
    const u=edges[k],v=edges[k+1],s=Math.abs(p[u+1]-p[v+1])/edges[k+2];
    // Between two pinned corners lies the bank of a road, not the lot.
    if(state[u/3]===1&&state[v/3]===1)continue;
    if(s>grade){grade=s;x=p[u];z=p[u+2];}
  }
  // An oblique triangle may exceed the limit between its edges even
  // if every measured edge is gentle. Report the same full gradient
  // that the grading pass constrains, but not the fixed road bank.
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i]!,b=ix[i+1]!,c=ix[i+2]!;
    if(!state[a]||!state[b]||!state[c]||state[a]!==2&&state[b]!==2&&state[c]!==2)continue;
    const u=3*a,v=3*b,w=3*c,dx=p[v]!-p[u]!,dz=p[v+2]!-p[u+2]!,ex=p[w]!-p[u]!,ez=p[w+2]!-p[u+2]!,det=dx*ez-dz*ex;
    if(Math.abs(det)<.005)continue;
    const dy=p[v+1]!-p[u+1]!,ey=p[w+1]!-p[u+1]!,s=Math.hypot((dy*ez-ey*dz)/det,(dx*ey-ex*dy)/det);
    if(s>grade){grade=s;x=(p[u]!+p[v]!+p[w]!)/3;z=(p[u+2]!+p[v+2]!+p[w+2]!)/3;}
  }
  return {grade,x,z};
}

// Project the full gradient onto the 4% disk. An edge-only limit misses
// the steepest direction in long oblique parking triangles.
export function projectLot(p:Float32Array,state:Uint8Array,a:number,b:number,c:number){
 if(!state[a]||!state[b]||!state[c])return 0;
 const i=3*a,j=3*b,k=3*c;
 const x=p[j]-p[i],z=p[j+2]-p[i+2],u=p[k]-p[i],v=p[k+2]-p[i+2];
 const det=x*v-z*u;if(Math.abs(det)<.005)return 0;
 const dy=p[j+1]-p[i+1],dh=p[k+1]-p[i+1],gx=(dy*v-dh*z)/det,gz=(x*dh-u*dy)/det;
 const length=Math.hypot(gx,gz);if(length<=.04)return 0;
 const db=state[b]===2?(gx*v-gz*u)/(length*det):0,dc=state[c]===2?(gz*x-gx*z)/(length*det):0;
 const da=state[a]===2?(gx*(z-v)+gz*(u-x))/(length*det):0;
 const norm=da*da+db*db+dc*dc;
 if(norm<1e-10)return 0;
 const f=Math.min((length-.04)/norm,.15/Math.max(Math.abs(da),Math.abs(db),Math.abs(dc)));
 p[i+1]-=f*da;p[j+1]-=f*db;p[k+1]-=f*dc;
 return f*Math.max(Math.abs(da),Math.abs(db),Math.abs(dc));
}
