import {lotPlanes} from './lot-planes';
import {pack4} from '../trials/pack-4';
// Project only edges entirely within a mapped lot. State 1 pins the boundary
// next to reserved roadwork, state 2 allows a cut or fill.
export function gradeLots(p:Float32Array,ix:Uint32Array,state:Uint8Array,adjust:boolean){
  const edges:number[]=[],seen=new Set<number>();
  const strict=pack4.review==='a';
  for(let k=0;k<ix.length;k+=3){
    for(let j=0;j<3;j++){
      const a=ix[k+j],b=ix[k+(j+1)%3];
      if(!state[a]||!state[b])continue;
      if(strict){
        const key=Math.min(a,b)*state.length+Math.max(a,b);
        if(seen.has(key))continue;
        seen.add(key);
      }
      const u=a*3,v=b*3,d=Math.hypot(p[u]-p[v],p[u+2]-p[v+2]);
      if(d>.01)edges.push(u,v,d);
    }
  }
  if(adjust)for(let pass=0;pass<(strict?160:48);pass++){
    let change=0;
    for(let k=0;k<edges.length;k+=3){
      const i=pass%2?edges.length-k-3:k,u=edges[i],v=edges[i+1];
      const a=state[u/3]===2,b=state[v/3]===2;
      if(!a&&!b)continue;
      const limit=(strict?.035:.04)*edges[i+2],dy=p[v+1]-p[u+1];
      const delta=(dy-Math.max(-limit,Math.min(limit,dy)))/(a&&b?2:1);
      if(a)p[u+1]+=delta;
      if(b)p[v+1]-=delta;
      change=Math.max(change,Math.abs(delta));
    }
    if(change<.001)break;
  }
  let {grade,x,z}=strict?lotPlanes(p,ix,state,adjust):{grade:0,x:0,z:0};
  for(let k=0;k<edges.length;k+=3){
    const u=edges[k],v=edges[k+1],s=Math.abs(p[u+1]-p[v+1])/edges[k+2];
    if(s>grade){grade=s;x=p[u];z=p[u+2];}
  }
  return {grade,x,z};
}
