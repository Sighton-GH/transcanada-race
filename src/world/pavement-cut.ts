import {pack7} from '../trials/pack-7';
import {laneTriangles} from './junction-plan';
import type {TileSurface} from './interchanges';

type Vertex=[number,number,number,number,number,number,number];
type Plane=(p:Vertex)=>number;
type Mesh={positions:ArrayLike<number>;indices:ArrayLike<number>};
const edge=(a:Vertex,b:Vertex)=>(p:Vertex)=>(b[0]-a[0])*(p[2]-a[2])-(b[2]-a[2])*(p[0]-a[0]);
function vertex(m:Mesh,i:number,uv?:number[]):Vertex{
  const p=m.positions;
  return [p[i*3],p[i*3+1],p[i*3+2],uv?.[2*i]??0,uv?.[2*i+1]??0,0,0];
}
function intersect(poly:Vertex[],plane:Plane,keep:boolean){
  const result:Vertex[]=[];
  for(let j=0;j<poly.length;j++){
    const a=poly[j],b=poly[(j+1)%poly.length],x=plane(a),y=plane(b);
    if((x>=0)===keep)result.push(a);
    if((x>=0)!==(y>=0))result.push(a.map((v,k)=>v+(b[k]-v)*x/(x-y)) as Vertex);
  }
  return result;
}
// Subtract convex prisms bounded by pavement triangles and a thin band
// around their actual sloping planes. Preserve UVs and grade on cut edges.
export function cutPavement(source:TileSurface,hosts:Mesh[],band=.035,water?:{input:Uint8Array;output:number[];depth?:Float32Array;depthOut?:number[]},union=false):TileSurface{
  if(!source.indices.length)return source;
  const grid=new Map<number,Plane[][]>();
  function cells(t:Vertex[],visit:(key:number)=>void){
    const xs=t.map(p=>Math.floor(p[0]/12)),zs=t.map(p=>Math.floor(p[2]/12));
    for(let x=Math.min(...xs);x<=Math.max(...xs);x++)
      for(let z=Math.min(...zs);z<=Math.max(...zs);z++)visit(x*65536+z);
  }
  const rank=new Map<Plane[],number>();
  for(const m of union?[...hosts,source]:hosts)for(let i=0;i<m.indices.length;i+=3){
    const t=[0,1,2].map(k=>vertex(m,m.indices[i+k])),[a,b,c]=t;
    const area=edge(a,b)(c);
    if(Math.abs(area)<1e-7)continue;
    const planes=t.map((v,k)=>edge(v,t[(k+1)%3]));
    const above=(p:Vertex)=>p[1]-(planes[0](p)*c[1]+planes[1](p)*a[1]+planes[2](p)*b[1])/area;
    const clip:Plane[]=planes.map(f=>p=>f(p)*Math.sign(area));
    clip.push(p=>(water?1000:band)-above(p),p=>band+above(p));
    if(m===source)rank.set(clip,i);
    cells(t,key=>{let entries=grid.get(key);if(!entries)grid.set(key,entries=[]);entries.push(clip);});
  }
  const positions:number[]=[],indices:number[]=[],uvs:number[]=[];
  const copy=new Map<Vertex,number>(),original=new Map<number,Vertex>();
  function emit(v:Vertex){
    let index=copy.get(v);
    if(index===undefined){index=positions.length/3;positions.push(v[0],v[1],v[2]);uvs.push(v[3],v[4]);water?.output.push(v[5]);water?.depthOut?.push(v[6]);copy.set(v,index);}
    indices.push(index);
  }
  for(let i=0;i<source.indices.length;i+=3){
    const tri=[0,1,2].map(k=>{
      const id=source.indices[i+k];
      if(!original.has(id)){const v=vertex(source,id,source.uvs);v[5]=water?.input[id]??0;v[6]=water?.depth?.[id]??0;original.set(id,v);}
      return original.get(id)!;
    });
    const candidates=new Set<Plane[]>();
    cells(tri,key=>grid.get(key)?.forEach(c=>candidates.add(c)));
    let pieces=[tri];
    for(const planes of candidates){
      if((rank.get(planes)??-1)>=i)continue;
      if(!pieces.length)break;
      const next:Vertex[][]=[];
      for(const poly of pieces){
        if(planes.some(f=>poly.every(v=>f(v)<=0))){next.push(poly);continue;}
        let rest=poly;
        const outside:Vertex[][]=[];
        for(const f of planes){
          if(rest.every(v=>f(v)>=0))continue;
          const part=intersect(rest,f,false);
          if(part.length>=3)outside.push(part);
          rest=intersect(rest,f,true);
          if(rest.length<3)break;
        }
        if(rest.length<3)next.push(poly);else next.push(...outside);
      }
      pieces=next;
    }
    for(const poly of pieces){
      // Centre fans keep every boundary segment, even collinear lane constraints.
      if(union&&pack7.mouth==="c"&&poly.length>3&&poly.length<=24){
        const plan=laneTriangles(poly.map((_,i)=>i),poly.flatMap(v=>v.slice(0,3)));
        if(plan.indices.length===(poly.length-2)*3&&plan.altitude>=.05){
          for(const index of plan.indices)emit(poly[index]);
          continue;
        }
      }
      if(union&&poly.length>3){
        const centre=poly[0].map((_,j)=>poly.reduce((a,b)=>a+b[j],0)/poly.length) as Vertex;
        poly.push(poly[0]);poly.unshift(centre);
      }
      for(let k=2;k<poly.length;k++){
      if(Math.abs(edge(poly[0],poly[k-1])(poly[k]))<1e-7)continue;
      emit(poly[0]);emit(poly[k-1]);emit(poly[k]);
      }
    }
  }
  return {positions:Float32Array.from(positions),indices:Uint32Array.from(indices),uvs};
}
