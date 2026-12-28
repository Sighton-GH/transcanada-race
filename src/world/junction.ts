import {refine} from './refine-ground';
import {SurfaceSampler} from './surface-sampler';
import {pack4} from '../trials/pack-4';
import type {TileSurface} from './interchanges';
import {cutPavement} from './pavement-cut';
import type {IndexedSurface} from './surface-sampler';

export function junction(source:TileSurface,hosts:IndexedSurface[],mode=pack4.junction){
  if(mode==='now')return cutPavement(source,hosts);
  if(mode==="c"){
    const host=new SurfaceSampler(hosts,12),tile={mesh:{...source},uvs:source.uvs,anchor:{x:0,y:0,z:0}};
    refine(tile,5,(x,z,len)=>len>.8&&(host.sampleHeight(x,z)!==undefined||host.sampleHeight(x+len*.5,z)!==undefined||host.sampleHeight(x-len*.5,z)!==undefined)?.5:0,16000);
    source={...tile.mesh,uvs:tile.uvs};
  }
  const result=cutPavement(source,hosts,.32,undefined,true);
  if(mode!=="a")weld(result,hosts);
  return result;
}

/** Keep distinct texture vertices at a welded corner. Highway ranks first. */
function weld(mesh:TileSurface,hosts:IndexedSurface[]){
  const {positions:p,indices:f}=mesh,top=new SurfaceSampler(hosts,12);
  const cells=new Map<number,number[]>(),key=(x:number,z:number)=>x*1048576+z;
  for(let i=0;i<p.length;i+=3){
    const x=p[i],z=p[i+2],y=p[i+1],u=Math.floor(x*20),v=Math.floor(z*20);
    p[i+1]=top.sample(x,z,y-.33,y+.33)?.height??y;
    let found=-1;
    for(let a=u-1;a<=u+1;a++)for(let b=v-1;b<=v+1;b++){
      const candidates=cells.get(key(a,b));
      if(candidates)for(const j of candidates)if(Math.abs(p[j+1]-y)<.33&&Math.hypot(p[j]-x,p[j+2]-z)<.05)found=j;
    }
    if(found>=0)p.copyWithin(i,found,found+3);
    else{
      const k=key(u,v),list=cells.get(k);
      if(list)list.push(i);else cells.set(k,[i]);
    }
  }
  let n=0;
  for(let i=0;i<f.length;i+=3){
    const a=f[i]*3,b=f[i+1]*3,c=f[i+2]*3;
    if(Math.abs((p[b]-p[a])*(p[c+2]-p[a+2])-(p[c]-p[a])*(p[b+2]-p[a+2]))<1e-7)continue;
    f[n++]=a/3;f[n++]=b/3;f[n++]=c/3;
  }
  mesh.indices=f.slice(0,n);
}

import type {InterchangePaint,Vec} from './interchanges';
/** Clip painted ribbons to the same upper surface as their pavement.
 * Both edges must have support on the same deck before draping. */
export function junctionPaint(lines:InterchangePaint[],pavement:IndexedSurface,mode=pack4.junction){
  if(mode==='now')return lines;
  const sheet=new SurfaceSampler([pavement],8),out:InterchangePaint[]=[];
  type Row=InterchangePaint['rows'][number];
  const supported=(p:Vec)=>sheet.sampleHeight(p[0],p[2],p[1]-.46,p[1]+.35)!==undefined;
  const inside=(r:Row)=>supported(r.left)&&supported(r.right);
  const mix=(a:Vec,b:Vec,t:number):Vec=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
  const row=(a:Row,b:Row,t:number):Row=>({left:mix(a.left,b.left,t),right:mix(a.right,b.right,t),v:a.v+(b.v-a.v)*t});
  function end(a:Row,b:Row){
    for(let k=0;k<9;k++){
      const m=row(a,b,.5);
      if(inside(m))a=m;else b=m;
    }
    return a;
  }
  for(const line of lines){
    let rows:Row[]=[];
    const flush=()=>{
      if(rows.length>1&&Math.abs(rows[0].v-rows[rows.length-1].v)>=.05)out.push({colour:line.colour,rows});
      rows=[];
    };
    if(!line.rows.length)continue;
    let before=line.rows[0],valid=inside(before);
    if(valid)rows.push(before);
    for(let j=1;j<line.rows.length;j++){
      const a=line.rows[j-1],b=line.rows[j];
      const count=Math.max(1,Math.ceil(Math.hypot(b.left[0]-a.left[0],b.left[2]-a.left[2])/.4));
      for(let k=1;k<=count;k++){
        const next=k===count?b:row(a,b,k/count),ok=inside(next);
        if(ok!==valid){
          rows.push(ok?end(next,before):end(before,next));
          if(!ok)flush();
        }
        if(ok&&k===count)rows.push(next);
        before=next;valid=ok;
      }
    }
    flush();
  }
  return out;
}
