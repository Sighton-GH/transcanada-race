import {pack7} from '../trials/pack-7';
import {weldMouth} from './mouth-weld';
import {SurfaceSampler} from './surface-sampler';
import type {TileSurface} from './interchanges';
import {cutPavement} from './pavement-cut';
import type {IndexedSurface} from './surface-sampler';

export function junction(source:TileSurface,hosts:IndexedSurface[]){const mesh=cutPavement(source,hosts,.32,undefined,true);return pack7.mouth==="now"?mesh:weldMouth(mesh);}

import type {InterchangePaint,Vec} from './interchanges';
/** Clip painted ribbons to the same upper surface as their pavement.
 * Both edges must have support on the same deck before draping. */
export function junctionPaint(lines:InterchangePaint[],pavement:IndexedSurface){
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
  if((pack7.mouth==="b"||pack7.mouth==="c")){
    const drape=(p:Vec):Vec=>[p[0],(sheet.sampleHeight(p[0],p[2],p[1]-.46,p[1]+.35)??p[1]-.016)+.016,p[2]];
    return out.map(line=>({...line,rows:line.rows.map(r=>({...r,left:drape(r.left),right:drape(r.right)}))}));
  }
  return out;
}
