import {look} from './styles/active'
import {trials} from '../trials/pack-3';

// Pin the texture centre to the lane centre. Cap stretch at a vanishing
// taper by reducing the sampled width in the last two metres.
export function laneTexture(strip:number,widthM:number,side:number){
  const t=Math.max(0,Math.min(1,widthM/2));
  const span=t*1.2;
  return .37*strip+side*span*.5;
}
import {carriagewayLayout,openingSection,twoWayLayout} from './carriageway';
import type {GradedSurface} from './corridor-grading';

export function pavingEdges(width:number,share:number){
  const section=openingSection(width,share);
  const lines=share<.5?twoWayLayout(width):carriagewayLayout(width);
  const middle='centreLineM' in lines?[lines.centreLineM]:[];
  const edges=[section.leftEdgeM,...lines.dividersM,...middle,section.rightEdgeM].sort((a,b)=>a-b);
  const span=section.pavedRightM-section.pavedLeftM;
  return [0,...edges.map(x=>Math.max(0,Math.min(1,(x-section.pavedLeftM)/span))),1];
}

// Rows are always ordered from the median to the outside. Duplicate the
// divider vertices so interpolation never crosses into the next asphalt run.
// A lane appearing at a taper grows from zero width at the outside line.
export function paveRows(source:GradedSurface,edges:number[][],reverse=false):GradedSurface{
  const {positions:p,uvs:uv,indices:ix}=source;
  const positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  const cache=new Map<string,number>();
  function vertex(row:number,t:number,strip:number,other:number,side:number){
    const key=row+'/'+t+'/'+strip;
    const old=cache.get(key);if(old!==undefined)return old;
    const id=positions.length/3;
    cache.set(key,id);
    for(let j=6*row;j<6*row+3;j++)positions.push(p[j]+(p[j+3]-p[j])*t);
    if(look){const j=6*row, width=Math.hypot(p[j+3]-p[j],p[j+5]-p[j+2]); positions[id*3+1]+=Math.max(0,(look.crown??0)*width-Math.abs(p[j+4]-p[j+1]))*Math.min(t,1-t);}
    const k=row*4;
    const across=trials.seams==='b'
      ?laneTexture(strip,3*Math.abs((other-t)*(uv[k+2]-uv[k])),side)
      :uv[k]+(uv[k+2]-uv[k])*t+.37*strip;
    uvs.push(across,uv[k+1]+(uv[k+3]-uv[k+1])*t);
    return id;
  }
  for(let k=0;k<ix.length;k+=6){
    const row=ix[k]>>1,next=row+1;
    const a=edges[row],b=edges[next];
    if(!a||!b)throw Error('Pavement station missing');
    const n=Math.max(a.length,b.length);
    function offset(q:number[],i:number){return i===n-1?1:q[Math.min(i,q.length-2)];}
    for(let i=1;i<n;i++){
      const strip=i===n-1?9:i-1;
      const l=offset(a,i-1),r=offset(a,i),L=offset(b,i-1),R=offset(b,i);
      if(l===r&&L===R)continue;
      const A=vertex(row,l,strip,r,-1),B=vertex(row,r,strip,l,1),C=vertex(next,L,strip,R,-1),D=vertex(next,R,strip,L,1);
      if(l<r){if(reverse)indices.push(A,B,C);else indices.push(A,C,B);}
      if(L<R){if(reverse)indices.push(B,D,C);else indices.push(B,C,D);}
    }
  }
  return {positions:Float32Array.from(positions),indices:Uint32Array.from(indices),uvs};
}
